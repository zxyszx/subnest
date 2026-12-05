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
		calls++
		if method != "POST" || path != "/api/open/v1/subnest/grants" {
			t.Fatalf("unexpected request %s %s", method, path)
		}
		body := payload.(map[string]any)
		if body["mailboxId"] != "mailbox" {
			t.Fatal("wrong mailbox")
		}
		return []byte(`{"id":"independent-member-grant"}`), nil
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
