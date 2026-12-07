package main

import (
	"encoding/json"
	"fmt"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Each member gets an independent upstream grant, using the configured public
// link's scope. Never share a grant whose revocation would affect other members.
func ensureMemberInboxLink(app core.App, userID, seatID string) error {
	return ensureMemberInboxLinkWithRequest(app, userID, seatID, requestNewSzxcn)
}
func ensureMemberInboxLinkWithRequest(app core.App, userID, seatID string, request func(core.App, string, string, string, any) ([]byte, error)) error {
	seat, err := findOwnedSharingSeat(app, userID, seatID)
	if err != nil {
		return err
	}
	if sharingSeatAccessCode(app, userID, seatID) != "" {
		return nil
	}
	account, err := findOwnedSharingAccount(app, userID, seat.GetString("sharingAccount"))
	if err != nil {
		return err
	}
	sub, err := app.FindRecordById("subscriptions", account.GetString("subscription"))
	if err != nil {
		return err
	}
	if !sub.GetBool("familySharingEnabled") || familyVerificationMode(sub) != "email" {
		return nil
	}
	if existing, _ := app.FindFirstRecordByFilter("shared_inbox_links", "user={:user} && seatId={:seat} && status='active'", dbx.Params{"user": userID, "seat": seatID}); existing != nil {
		return nil
	}
	configured, err := url.Parse(sub.GetString("sharingVerificationLink"))
	if err != nil {
		return err
	}
	key := strings.TrimPrefix(configured.Path, "/s/")
	if key == "" {
		return nil
	}
	source, err := app.FindFirstRecordByFilter("shared_inbox_links", "user={:user} && shortKeyHash={:hash} && status='active' && (seatId='' || seatId=null)", dbx.Params{"user": userID, "hash": tokenHash(key)})
	if err != nil {
		return nil
	}
	if expiry := source.GetString("expiresAt"); expiry != "" {
		parsed, parseErr := time.Parse(time.RFC3339, expiry)
		if parseErr != nil || !parsed.After(time.Now()) {
			return nil
		}
	}
	version, err := inboxSeatVersion(app, userID, seatID, source.GetString("mailboxId"), source.GetString("mailboxAddress"))
	if err != nil {
		return err
	}
	raw, err := request(app, userID, http.MethodPost, "/api/open/v1/subnest/grants", map[string]any{"externalGrantId": "subnest_" + randomURLToken(18), "mailboxId": source.GetString("mailboxId"), "folderIds": source.GetStringSlice("folderIds"), "windowMinutes": source.GetInt("windowMinutes")})
	if err != nil {
		return err
	}
	var grant newszxcnGrantResponse
	if err = json.Unmarshal(raw, &grant); err != nil || grant.ID == "" {
		return fmt.Errorf("invalid member grant response")
	}
	token := randomURLToken(24)
	encrypted, err := encryptSharingCredential(app, token)
	if err == nil {
		err = app.RunInTransaction(func(tx core.App) error {
			current, checkErr := inboxSeatVersion(tx, userID, seatID, source.GetString("mailboxId"), source.GetString("mailboxAddress"))
			if checkErr != nil || current != version {
				return fmt.Errorf("member changed during link creation")
			}
			collection, findErr := tx.FindCollectionByNameOrId("shared_inbox_links")
			if findErr != nil {
				return findErr
			}
			record := core.NewRecord(collection)
			for field, value := range map[string]any{"user": userID, "seatId": seatID, "shortKeyHash": tokenHash(token), "shortKeyCiphertext": encrypted, "grantId": grant.ID, "mailboxId": source.GetString("mailboxId"), "mailboxAddress": source.GetString("mailboxAddress"), "folderIds": source.GetStringSlice("folderIds"), "windowMinutes": source.GetInt("windowMinutes"), "status": "active"} {
				record.Set(field, value)
			}
			return tx.Save(record)
		})
	}
	if err != nil {
		_, _ = request(app, userID, http.MethodDelete, "/api/open/v1/subnest/grants/"+url.PathEscape(grant.ID), nil)
	}
	return err
}
