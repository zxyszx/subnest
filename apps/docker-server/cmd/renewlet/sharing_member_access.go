package main

import (
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

// Called only after resolving the token, binding and current active occupancy.
// Never hand a second, independently usable verification link to a visitor.
func memberAccess(app core.App, e *core.RequestEvent, key string, b, s, a, sub *core.Record, action, message, cursor string, request memberInboxRequest) error {
	unavailable := func() error { return e.NotFoundError("ACCESS_UNAVAILABLE", nil) }
	owner := b.GetString("user")
	switch action {
	case "account":
		return apiSuccessJSON(e, 200, map[string]string{"loginAccount": sub.GetString("sharingLoginAccount")})
	case "password":
		plain, err := decryptSharingCredential(app, sub.GetString("sharingEncryptedCredentials"))
		if err != nil {
			return unavailable()
		}
		bundle, err := decodeSharingCredentialBundle(plain)
		if err != nil || bundle.Password == "" {
			return unavailable()
		}
		return apiSuccessJSON(e, 200, map[string]string{"password": bundle.Password})
	case "totp":
		otp, _, err := familyTotpBinding(app, owner, a.Id, s.Id)
		if err != nil {
			return unavailable()
		}
		code, until, err := currentOnlineTotp(app, otp)
		if err != nil {
			return unavailable()
		}
		return apiSuccessJSON(e, 200, map[string]string{"code": code, "validUntil": until})
	case "mailbox", "email":
		mailbox, folders := familyMailbox(sub)
		if familyVerificationMode(sub) != "email" || mailbox == "" || len(folders) == 0 {
			return unavailable()
		}
		if action == "mailbox" {
			// Resolve display names without creating a grant or fetching any messages.
			get := func(path string) ([]byte, error) { return request(app, owner, http.MethodGet, path, nil) }
			const base = "/api/open/v1/subnest/mailboxes"
			boxes, err := fetchNewSzxcnPages[newszxcnMailbox](base, get)
			if err != nil {
				return unavailable()
			}
			var address string
			for _, box := range boxes {
				if box.ID == mailbox {
					address = box.Address
					break
				}
			}
			if address == "" {
				return unavailable()
			}
			list, err := fetchNewSzxcnPages[newszxcnFolder](base+"/"+url.PathEscape(mailbox)+"/folders", get)
			if err != nil {
				return unavailable()
			}
			names := []string{}
			for _, folder := range list {
				if slices.Contains(folders, folder.ID) && strings.TrimSpace(folder.Name) != "" {
					names = append(names, folder.Name)
				}
			}
			if len(names) != len(folders) {
				return unavailable()
			}
			rows, err := profileBindings(app, key)
			live := boundSeat(app, b)
			fresh, subErr := app.FindRecordById("subscriptions", sub.Id)
			if err != nil || !slices.ContainsFunc(rows, func(r *core.Record) bool {
				return r.Id == b.Id && r.GetString("membership") == b.GetString("membership")
			}) || live == nil || live.Id != s.Id || sharingSeatVersion(live) != sharingSeatVersion(s) || subErr != nil || fresh.GetString("updated") != sub.GetString("updated") || validateInboxSeat(app, owner, s.Id, mailbox, address) != nil {
				return unavailable()
			}
			return apiSuccessJSON(e, 200, map[string]any{"folderNames": names})
		}
		if len(cursor) > 4096 || (cursor != "" && message != "") {
			return unavailable()
		}
		if message == "." || message == ".." || strings.ContainsAny(message, "/\\%?#") || len(message) > 512 {
			return unavailable()
		}
		if ensureMemberInboxLinkWithRequest(app, owner, s.Id, request) != nil {
			return unavailable()
		}
		grant, err := app.FindFirstRecordByFilter("shared_inbox_links", "user={:u} && seatId={:s} && mailboxId={:m} && status='active'", dbx.Params{"u": owner, "s": s.Id, "m": mailbox})
		if err != nil || grant.GetString("grantId") == "" {
			return unavailable()
		}
		scope := grant.GetStringSlice("folderIds")
		slices.Sort(scope)
		if grant.GetInt("windowMinutes") != familyMailboxWindow(sub) || !slices.Equal(scope, folders) || validateInboxSeat(app, owner, s.Id, mailbox, grant.GetString("mailboxAddress")) != nil {
			return unavailable()
		}
		if expiry := grant.GetString("expiresAt"); expiry != "" {
			until, err := time.Parse(time.RFC3339, expiry)
			if err != nil || !until.After(time.Now()) {
				return unavailable()
			}
		}
		path := "/api/open/v1/subnest/grants/" + url.PathEscape(grant.GetString("grantId")) + "/messages"
		if message != "" {
			path += "/" + url.PathEscape(message)
		} else if cursor != "" {
			path += "?cursor=" + url.QueryEscape(cursor)
		}
		raw, err := request(app, owner, http.MethodGet, path, nil)
		if err != nil {
			return unavailable()
		}
		// The owner may have reassigned this seat or reset access during upstream I/O.
		rows, err := profileBindings(app, key)
		if err != nil || !slices.ContainsFunc(rows, func(r *core.Record) bool {
			return r.Id == b.Id && r.GetString("membership") == b.GetString("membership")
		}) {
			return unavailable()
		}
		live := boundSeat(app, b)
		latest, err := app.FindRecordById("shared_inbox_links", grant.Id)
		if err != nil || live == nil || live.Id != s.Id || sharingSeatVersion(live) != sharingSeatVersion(s) || latest.GetString("status") != "active" || latest.GetString("grantId") != grant.GetString("grantId") || sharingSeatAccessCode(app, owner, s.Id) != "" {
			return unavailable()
		}
		fresh, err := app.FindRecordById("subscriptions", sub.Id)
		if err != nil || fresh.GetString("updated") != sub.GetString("updated") || validateInboxSeat(app, owner, s.Id, mailbox, grant.GetString("mailboxAddress")) != nil {
			return unavailable()
		}
		var payload map[string]any
		if json.Unmarshal(raw, &payload) != nil {
			return unavailable()
		}
		return apiSuccessJSON(e, 200, payload)
	}
	return unavailable()
}
