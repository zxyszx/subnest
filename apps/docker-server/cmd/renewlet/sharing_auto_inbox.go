package main

import (
	"encoding/json"
	"fmt"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"net/http"
	"net/url"
	"slices"
)

// Internal grants are created only from an explicit family mailbox scope.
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
	configuredMailbox, configuredFolders := familyMailbox(sub)
	var source *core.Record
	if mailbox, folders := configuredMailbox, configuredFolders; mailbox != "" && len(folders) > 0 {
		boxes, err := fetchNewSzxcnPages[newszxcnMailbox]("/api/open/v1/subnest/mailboxes", func(path string) ([]byte, error) { return request(app, userID, http.MethodGet, path, nil) })
		if err != nil {
			return err
		}
		collection, err := app.FindCollectionByNameOrId("shared_inbox_links")
		if err != nil {
			return err
		}
		source = core.NewRecord(collection)
		for _, box := range boxes {
			if box.ID == mailbox {
				source.Set("mailboxAddress", box.Address)
				break
			}
		}
		if source.GetString("mailboxAddress") == "" {
			return fmt.Errorf("configured mailbox unavailable")
		}
		source.Set("mailboxId", mailbox)
		source.Set("folderIds", folders)
		source.Set("windowMinutes", familyMailboxWindow(sub))
	} else {
		return nil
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
			latest, err := tx.FindRecordById("subscriptions", sub.Id)
			if err != nil {
				return err
			}
			mailbox, folders := familyMailbox(latest)
			if familyMailboxWindow(latest) != familyMailboxWindow(sub) || mailbox != configuredMailbox || !slices.Equal(folders, configuredFolders) || familyVerificationMode(latest) != "email" || !latest.GetBool("familySharingEnabled") {
				return fmt.Errorf("mailbox scope changed")
			}
			links, err := tx.FindAllRecords("shared_inbox_links", dbx.HashExp{"user": userID, "seatId": seatID, "status": "active"})
			if err != nil {
				return err
			}
			if len(links) > 0 {
				return fmt.Errorf("member link already exists")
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

// Provision only eligible seats after the subscription transaction has committed.
func syncScopedInboxSeats(app core.App, sub *core.Record, ensure func(core.App, string, string) error) {
	owner := sub.GetString("user")
	seats, err := app.FindAllRecords("sharing_seats", dbx.NewExp("user={:owner} AND status='active' AND sharingAccount IN (SELECT id FROM sharing_accounts WHERE user={:owner} AND subscription={:sub})", dbx.Params{"owner": owner, "sub": sub.Id}))
	if err != nil {
		app.Logger().Warn("cannot list subscription seats", "subscription", sub.Id)
		return
	}
	for _, seat := range seats {
		if err := ensure(app, owner, seat.Id); err != nil {
			app.Logger().Warn("member verification link setup failed", "seatId", seat.Id)
		}
	}
}
