package main

import (
	"github.com/pocketbase/pocketbase/core"
	"strings"
	"testing"
)

func TestMemberInboxAutoLinkUsesIndependentGrantAndIsIdempotent(t *testing.T) {
	t.Setenv("PB_ENCRYPTION_KEY", strings.Repeat("a", 32))
	f := newLedgerFixture(t)
	sub, err := f.app.FindRecordById("subscriptions", f.account.GetString("subscription"))
	if err != nil {
		t.Fatal(err)
	}
	sub.Set("familySharingEnabled", true)
	sub.Set("sharingLoginAccount", "shared@example.com")
	sub.Set("sharingVerificationLink", "https://example.test/s/generic-key")
	if err = f.app.Save(sub); err != nil {
		t.Fatal(err)
	}
	source := saveInboxTestLink(t, f.app, f.user.Id, "", "generic-key")
	source.Set("folderIds", []string{"inbox"})
	source.Set("windowMinutes", 30)
	if err = f.app.Save(source); err != nil {
		t.Fatal(err)
	}
	calls := 0
	request := func(_ core.App, _ string, method, path string, payload any) ([]byte, error) {
		if method == "GET" {
			return []byte(`{"items":[{"id":"mailbox","address":"shared@example.com"}]}`), nil
		}
		calls++
		if method != "POST" || path != "/api/open/v1/subnest/grants" {
			t.Fatalf("unexpected request %s %s", method, path)
		}
		body := payload.(map[string]any)
		if body["mailboxId"] != "mailbox" || body["windowMinutes"] != 60 {
			t.Fatal("wrong mailbox")
		}
		return []byte(`{"id":"independent-member-grant"}`), nil
	}
	if err := ensureMemberInboxLinkWithRequest(f.app, f.user.Id, f.seat.Id, request); err != nil || calls != 0 {
		t.Fatal("legacy URL must not grant access")
	}
	sub.Set("extra", map[string]any{"familyVerification": map[string]any{"mode": "email", "mailboxId": "mailbox", "folderIds": []string{"inbox"}, "windowMinutes": 60}})
	if err := f.app.Save(sub); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err = ensureMemberInboxLinkWithRequest(f.app, f.user.Id, f.seat.Id, request); err != nil {
			t.Fatal(err)
		}
	}
	if calls != 1 {
		t.Fatalf("grant requests=%d", calls)
	}
	link, err := f.app.FindFirstRecordByFilter("shared_inbox_links", "seatId={:seat}", map[string]any{"seat": f.seat.Id})
	if err != nil {
		t.Fatal(err)
	}
	if link.GetString("grantId") == source.GetString("grantId") || link.GetString("status") != "active" {
		t.Fatal("member grant is not independent and active")
	}
}

func TestFolderScopeWithoutGenericLink(t *testing.T) {
	t.Setenv("PB_ENCRYPTION_KEY", strings.Repeat("a", 32))
	f := newLedgerFixture(t)
	sub, err := f.app.FindRecordById("subscriptions", f.account.GetString("subscription"))
	if err != nil {
		t.Fatal(err)
	}
	sub.Set("familySharingEnabled", true)
	sub.Set("sharingLoginAccount", "login@example.com")
	setFolders := func(folder string) {
		sub.Set("extra", map[string]any{"familyVerification": map[string]any{"mode": "email", "mailboxId": "mailbox", "folderIds": []string{folder}}})
	}
	setFolders("inbox")
	if err = f.app.Save(sub); err != nil {
		t.Fatal(err)
	}
	request := func(_ core.App, _ string, method, path string, payload any) ([]byte, error) {
		if method == "GET" {
			return []byte(`{"items":[{"id":"mailbox","address":"shared@example.com"}]}`), nil
		}
		if payload.(map[string]any)["folderIds"].([]string)[0] != "inbox" {
			t.Fatal("folder mismatch")
		}
		return []byte(`{"id":"original"}`), nil
	}
	syncScopedInboxSeats(f.app, sub, func(app core.App, owner, id string) error {
		return ensureMemberInboxLinkWithRequest(app, owner, id, request)
	})
	links, err := activeScopeLinks(f.app, sub)
	if err != nil || len(links) != 1 {
		t.Fatalf("links %d %v", len(links), err)
	}
	old := links[0]
	sub.Set("extra", map[string]any{"familyVerification": map[string]any{"mode": "email", "mailboxId": "mailbox", "folderIds": []string{"Netflix"}, "windowMinutes": 360}})
	change := []scopeChange{{old.Id, "original", "new", "external"}}
	if err = applyScope(f.app, sub, change); err != nil {
		t.Fatal(err)
	}
	if err = applyScope(f.app, sub, change); err == nil {
		t.Fatal("stale update accepted")
	}
	link, err := f.app.FindRecordById("shared_inbox_links", old.Id)
	if err != nil || link.GetString("shortKeyHash") != old.GetString("shortKeyHash") || link.GetStringSlice("folderIds")[0] != "Netflix" || link.GetString("grantId") != "new" || link.GetInt("windowMinutes") != 360 {
		t.Fatal("scope replacement failed")
	}
}
