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

func TestConsolidateLegacyWeChatProfiles(t *testing.T) {
	f := newLedgerFixture(t)
	app := f.app
	const contact = "wxid_test_123"
	var keys []string
	for i, kind := range []string{"wechat", "", ""} {
		p, err := memberRecord(app, "sharing_profiles", f.user.Id, "")
		if err != nil {
			t.Fatal(err)
		}
		p.Set("label", "Test")
		p.Set("contactType", kind)
		p.Set("contact", contact)
		key, err := issueMemberKey(app, p)
		if err != nil {
			t.Fatal(err)
		}
		keys = append(keys, key)
		numbers := [][]int{{2, 3}, {4}, {5}}
		for _, n := range numbers[i] {
			seat := saveInboxTestRecord(t, app, "sharing_seats", map[string]any{"user": f.user.Id, "sharingAccount": f.account.Id, "seatNumber": n, "memberName": "Test", "status": "active", "contactType": kind, "contact": contact})
			if err := ensureSharingSeatMembership(app, seat); err != nil {
				t.Fatal(err)
			}
			if err := bindMemberSeat(app, f.user.Id, p.Id, seat); err != nil {
				t.Fatal(err)
			}
			if kind == "" {
				row, err := app.FindFirstRecordByData("sharing_bindings", "membership", seat.GetString("membershipId"))
				if err != nil {
					t.Fatal(err)
				}
				row.Set("contactKey", "")
				if err := app.Save(row); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
	if _, err := app.DB().NewQuery("DELETE FROM " + schemaDataMigrationsTable + " WHERE name={:name}").Bind(dbx.Params{"name": memberContactsMigration}).Execute(); err != nil {
		t.Fatal(err)
	}
	var key string
	for i := 0; i < 2; i++ {
		if err := runSchemaDataMigrations(app); err != nil {
			t.Fatal(err)
		}
		profiles, err := app.FindAllRecords("sharing_profiles", dbx.HashExp{"contact": contact})
		if err != nil || len(profiles) != 1 || profiles[0].GetString("contactType") != "wechat" {
			t.Fatal("failed to merge", len(profiles), err)
		}
		next, err := decryptSharingCredential(app, profiles[0].GetString("cipher"))
		if err != nil || len(next) != 12 || i == 1 && next != key {
			t.Fatal("unstable key", err)
		}
		key = next
		for _, old := range keys {
			if _, err := profileBindings(app, old); err == nil {
				t.Fatal("old link still valid")
			}
		}
		rows, err := profileBindings(app, key)
		if err != nil || len(rows) != 4 {
			t.Fatal("lost bindings", len(rows), err)
		}
		for _, row := range rows {
			if boundSeat(app, row) == nil {
				t.Fatal("lost seat")
			}
		}
	}
	seat := saveInboxTestRecord(t, app, "sharing_seats", map[string]any{"user": f.user.Id, "sharingAccount": f.account.Id, "seatNumber": 6, "status": "vacant"})
	body := membershipBody("Another service")
	body.Contact = contact
	body.ContactType = ""
	if err := saveSharingSeatAndReceivable(app, f.user.Id, seat, body); err != nil {
		t.Fatal(err)
	}
	if rows, err := profileBindings(app, key); err != nil || len(rows) != 5 {
		t.Fatal("new seat was not added", len(rows), err)
	}
}

func TestConsolidateKeepsRevokedContactDisabled(t *testing.T) {
	f := newLedgerFixture(t)
	app := f.app
	const contact = "wxid_disabled_test"
	var old string
	for _, kind := range []string{"wechat", "", "telegram"} {
		p, err := memberRecord(app, "sharing_profiles", f.user.Id, "")
		if err != nil {
			t.Fatal(err)
		}
		p.Set("contact", contact)
		p.Set("contactType", kind)
		if kind == "" {
			p.Set("revoked", true)
			if err := app.Save(p); err != nil {
				t.Fatal(err)
			}
		} else {
			key, err := issueMemberKey(app, p)
			if err != nil {
				t.Fatal(err)
			}
			if kind == "wechat" {
				old = key
			}
		}
	}
	if err := app.RunInTransaction(consolidateMemberContacts); err != nil {
		t.Fatal(err)
	}
	if _, err := profileBindings(app, old); err == nil {
		t.Fatal("old link still active")
	}
	profiles, err := app.FindAllRecords("sharing_profiles", dbx.HashExp{"contact": contact})
	if err != nil || len(profiles) != 2 {
		t.Fatal("unrelated contact merged", err)
	}
	for _, p := range profiles {
		switch p.GetString("contactType") {
		case "wechat":
			if !p.GetBool("revoked") || p.GetString("keyHash") != "" || p.GetString("cipher") != "" {
				t.Fatal("disabled link reactivated")
			}
		case "telegram":
			if p.GetBool("revoked") || p.GetString("keyHash") == "" {
				t.Fatal("unrelated link disabled")
			}
		default:
			t.Fatal("unexpected type")
		}
	}
}
