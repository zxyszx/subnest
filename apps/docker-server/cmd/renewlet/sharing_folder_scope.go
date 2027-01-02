package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

func familyMailboxWindow(sub *core.Record) int {
	config, _ := subscriptionRecordJSONMap(sub, "extra")["familyVerification"].(map[string]any)
	if n, ok := config["windowMinutes"].(float64); ok && slices.Contains([]float64{60, 360, 1440, 10080}, n) {
		return int(n)
	}
	return 30
}

func familyMailbox(sub *core.Record) (string, []string) {
	config, _ := subscriptionRecordJSONMap(sub, "extra")["familyVerification"].(map[string]interface{})
	id, _ := config["mailboxId"].(string)
	raw, _ := json.Marshal(config["folderIds"])
	var folders []string
	if json.Unmarshal(raw, &folders) != nil {
		return id, nil
	}
	slices.Sort(folders)
	return id, slices.Compact(folders)
}

type scopeChange struct{ link, oldGrant, newGrant, external string }

func cleanupScope(app core.App, user string, changes []scopeChange, committed bool) {
	for _, change := range changes {
		id := change.newGrant
		if committed {
			id = change.oldGrant
		}
		if id != "" {
			if _, err := requestNewSzxcn(app, user, http.MethodDelete, "/api/open/v1/subnest/grants/"+url.PathEscape(id), nil); err != nil {
				app.Logger().Warn("Mailbox grant cleanup failed", "linkId", change.link)
			}
		}
	}
}

func activeScopeLinks(app core.App, sub *core.Record) ([]*core.Record, error) {
	mailbox, _ := familyMailbox(sub)
	params := dbx.Params{"owner": sub.GetString("user"), "mailbox": mailbox, "sub": sub.Id}
	return app.FindAllRecords("shared_inbox_links", dbx.NewExp("user={:owner} AND mailboxId={:mailbox} AND status='active' AND seatId IN (SELECT s.id FROM sharing_seats s JOIN sharing_accounts a ON s.sharingAccount=a.id WHERE a.user={:owner} AND s.user={:owner} AND a.subscription={:sub})", params))
}

func prepareScope(app core.App, sub *core.Record) ([]scopeChange, error) {
	links, err := activeScopeLinks(app, sub)
	if err != nil {
		return nil, err
	}
	mailbox, folders := familyMailbox(sub)
	var changes []scopeChange
	for _, link := range links {
		external := "subnest_" + randomURLToken(18)
		payload := map[string]any{"externalGrantId": external, "mailboxId": mailbox, "folderIds": folders, "windowMinutes": familyMailboxWindow(sub)}
		if expiry := link.GetString("expiresAt"); expiry != "" {
			parsed, err := time.Parse(time.RFC3339, expiry)
			if err != nil || !parsed.After(time.Now()) {
				continue
			}
			payload["expiresAt"] = expiry
		}
		raw, err := requestNewSzxcn(app, sub.GetString("user"), http.MethodPost, "/api/open/v1/subnest/grants", payload)
		var grant newszxcnGrantResponse
		if err != nil || json.Unmarshal(raw, &grant) != nil || grant.ID == "" {
			return changes, errors.New("cannot update mailbox grant")
		}
		changes = append(changes, scopeChange{link.Id, link.GetString("grantId"), grant.ID, external})
	}
	return changes, nil
}

func applyScope(app core.App, sub *core.Record, changes []scopeChange) error {
	links, err := activeScopeLinks(app, sub)
	if err != nil {
		return err
	}
	_, folders := familyMailbox(sub)
	changed := 0
	for _, link := range links {
		if expiry := link.GetString("expiresAt"); expiry != "" {
			parsed, err := time.Parse(time.RFC3339, expiry)
			if err != nil || !parsed.After(time.Now()) {
				continue
			}
		}
		i := slices.IndexFunc(changes, func(c scopeChange) bool { return c.link == link.Id && c.oldGrant == link.GetString("grantId") })
		if i < 0 {
			return errors.New("mailbox scope changed")
		}
		link.Set("folderIds", folders)
		link.Set("windowMinutes", familyMailboxWindow(sub))
		link.Set("grantId", changes[i].newGrant)
		link.Set("externalGrantId", changes[i].external)
		if err := app.Save(link); err != nil {
			return err
		}
		changed++
	}
	if changed != len(changes) {
		return errors.New("mailbox links changed")
	}
	return nil
}
