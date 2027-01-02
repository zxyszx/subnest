package main

import (
	"github.com/pocketbase/dbx"
	"testing"
)

func TestMemberLinksUpgradeOnce(t *testing.T) {
	f := newLedgerFixture(t)
	app := f.app
	sub, err := app.FindRecordById("subscriptions", f.account.GetString("subscription"))
	if err != nil {
		t.Fatal(err)
	}
	sub.Set("familySharingEnabled", true)
	sub.Set("sharingVerificationLink", "https://example.test/s/old")
	sub.Set("extra", map[string]any{"familyVerification": map[string]any{"mode": "email", "mailboxId": "mailbox"}})
	if err = app.Save(sub); err != nil {
		t.Fatal(err)
	}
	saveInboxTestLink(t, app, f.user.Id, "", "old")
	old := saveInboxTestLink(t, app, f.user.Id, f.seat.Id, "seat")
	old.Set("folderIds", []string{"private"})
	if err = app.Save(old); err != nil {
		t.Fatal(err)
	}
	f.seat.Set("contactType", "wechat")
	f.seat.Set("contact", "member")
	if err = app.Save(f.seat); err != nil {
		t.Fatal(err)
	}
	saveInboxTestRecord(t, app, "sharing_seats", map[string]any{"user": f.user.Id, "sharingAccount": f.account.Id, "seatNumber": 2, "memberName": "Member", "contactType": "wechat", "contact": "member", "status": "active"})
	p, err := memberRecord(app, "sharing_profiles", f.user.Id, "")
	if err != nil {
		t.Fatal(err)
	}
	setMemberContact(p, f.seat)
	oldKey, err := issueMemberKey(app, p)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := app.DB().NewQuery("DELETE FROM " + schemaDataMigrationsTable + " WHERE name={:name}").Bind(dbx.Params{"name": memberLinksMigration}).Execute(); err != nil {
		t.Fatal(err)
	}
	var key string
	for i := 0; i < 2; i++ {
		if err := runSchemaDataMigrations(app); err != nil {
			t.Fatal(err)
		}
		profiles, err := app.FindAllRecords("sharing_profiles")
		if err != nil || len(profiles) != 1 {
			t.Fatal(err, len(profiles))
		}
		next, err := decryptSharingCredential(app, profiles[0].GetString("cipher"))
		if err != nil || len(next) != 12 || next == oldKey || i == 1 && next != key {
			t.Fatal("link rotation failed", err)
		}
		key = next
		if _, err := profileBindings(app, oldKey); err == nil {
			t.Fatal("old key still valid")
		}
		if rows, err := profileBindings(app, key); err != nil || len(rows) != 2 {
			t.Fatal("seat binding failed", err)
		}
	}
	if links, err := app.FindAllRecords("shared_inbox_links"); err != nil || len(links) > 0 {
		t.Fatal("legacy inbox links retained")
	}
	fresh, err := app.FindRecordById("subscriptions", sub.Id)
	if err != nil {
		t.Fatal(err)
	}
	if box, folders := familyMailbox(fresh); box != "mailbox" || len(folders) > 0 || fresh.GetString("sharingVerificationLink") != "" {
		t.Fatal("legacy folders must not be auto-authorized")
	}
}
