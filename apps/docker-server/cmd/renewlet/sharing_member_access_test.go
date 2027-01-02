package main

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

func TestMemberPortalAccessAndReturn(t *testing.T) {
	f := newLedgerFixture(t)
	app := f.app
	sub, err := app.FindRecordById("subscriptions", f.account.GetString("subscription"))
	if err != nil {
		t.Fatal(err)
	}
	cipher, err := encryptSharingCredential(app, "portal-test-password")
	if err != nil {
		t.Fatal(err)
	}
	sub.Set("sharingEncryptedCredentials", cipher)
	sub.Set("familySharingEnabled", true)
	sub.Set("sharingCapacity", 1)
	sub.Set("sharingLoginAccount", "test@example.com")
	sub.Set("extra", map[string]any{"familyVerification": map[string]any{"mode": "email", "mailboxId": "box", "folderIds": []string{"Netflix"}}})
	if err := app.Save(sub); err != nil {
		t.Fatal(err)
	}
	body := membershipBody("First")
	body.StartDate = "2020-01-01"
	save := func(b sharingSeatUpdateRequest) {
		t.Helper()
		if err := saveSharingSeatAndReceivable(app, f.user.Id, f.seat, b); err != nil {
			t.Fatal(err)
		}
	}
	save(body)
	profiles, err := app.FindAllRecords("sharing_profiles")
	if err != nil || len(profiles) != 1 {
		t.Fatal(err, len(profiles))
	}
	key, err := decryptSharingCredential(app, profiles[0].GetString("cipher"))
	if err != nil {
		t.Fatal(err)
	}
	rows, err := profileBindings(app, key)
	if err != nil || len(rows) != 1 {
		t.Fatal(err, len(rows))
	}
	id := rows[0].Id
	calls := 0
	request := func(_ core.App, owner, method, path string, data any) ([]byte, error) {
		calls++
		if owner != f.user.Id {
			t.Fatal("wrong owner")
		}
		switch path {
		case "/api/open/v1/subnest/mailboxes":
			return []byte(`{"items":[{"id":"box","address":"shared@example.com"}]}`), nil
		case "/api/open/v1/subnest/mailboxes/box/folders":
			return []byte(`{"items":[{"id":"Netflix","name":"Netflix verification"},{"id":"other","name":"Private"}]}`), nil
		case "/api/open/v1/subnest/grants":
			if data.(map[string]any)["folderIds"].([]string)[0] != "Netflix" {
				t.Fatal("wrong folder")
			}
			return []byte(`{"id":"seat-grant"}`), nil
		case "/api/open/v1/subnest/grants/seat-grant/messages":
			return []byte(`{"items":[{"id":"m","subject":"test-mail"}]}`), nil
		case "/api/open/v1/subnest/grants/seat-grant/messages?cursor=a%2Bb%26x%3D1":
			return []byte(`{"items":[{"id":"older"}]}`), nil
		case "/api/open/v1/subnest/grants/seat-grant/messages/m":
			return []byte(`{"bodyText":"test-content"}`), nil
		}
		t.Fatal(path)
		return nil, nil
	}
	cursor := ""
	check := func(action, message, want string) {
		t.Helper()
		raw, _ := json.Marshal(map[string]string{"key": key, "binding": id, "action": action, "message": message, "cursor": cursor})
		res := httptest.NewRecorder()
		e := &core.RequestEvent{App: app, Event: router.Event{Request: httptest.NewRequest("POST", "/api/member-page", strings.NewReader(string(raw))), Response: res}}
		err := memberPageWithRequest(app, e, request)
		if want == "" {
			if err == nil || res.Body.Len() != 0 {
				t.Fatal("access not denied", action)
			}
			return
		}
		if action == "mailbox" && strings.Contains(res.Body.String(), "shared@example.com") {
			t.Fatal("mailbox address exposed")
		}
		if err != nil || !strings.Contains(res.Body.String(), want) {
			t.Fatalf("%s %v %s", action, err, res.Body.String())
		}
	}
	leaving := true
	body.LeaveAtExpiry = &leaving
	save(body)
	sub.Set("status", "expired")
	if err := app.Save(sub); err != nil {
		t.Fatal(err)
	}
	check("", "", `"status":"active"`)
	check("", "", `"leaveAtExpiry":true`)
	check("", "", "test@example.com")
	check("account", "", "test@example.com")
	stale, _ := json.Marshal(map[string]string{"key": key, "binding": id, "action": "password", "version": "prior-account"})
	if r := serveTestRequest(t, app, "POST", "/api/member-page", string(stale), ""); r.Code != 409 || strings.Contains(r.Body.String(), "portal-test-password") {
		t.Fatal("stale credentials returned", r.Code)
	}
	check("password", "", "portal-test-password")
	check("mailbox", "", `"folderNames":["Netflix verification"]`)
	check("email", "", "test-mail")
	check("", "", `"windowMinutes":30`)
	cursor = "a+b&x=1"
	check("email", "", "older")
	check("email", "m", "")
	cursor = ""
	check("email", "m", "test-content")
	check("email", "../", "")
	// A legacy mailbox date cannot shorten the member's seat period.
	sub.Set("extra", map[string]any{"familyVerification": map[string]any{"mode": "email", "mailboxId": "box", "folderIds": []string{"Netflix"}, "mailboxUntil": "2020-01-01"}})
	if err := app.Save(sub); err != nil {
		t.Fatal(err)
	}
	check("", "", `"method":"email"`)
	check("mailbox", "", `"folderNames":["Netflix verification"]`)
	seat, _ := app.FindRecordById("sharing_seats", f.seat.Id)
	seat.Set("expiresAt", todayDateOnly(time.Now(), schedulerSettingsForUser(app, f.user.Id).Timezone))
	if err := app.Save(seat); err != nil {
		t.Fatal(err)
	}
	check("password", "", "portal-test-password")
	check("email", "", "test-mail")
	count := calls
	seat.Set("expiresAt", "2021-01-01")
	if err := app.Save(seat); err != nil {
		t.Fatal(err)
	}
	check("", "", "*****@example.com")
	check("account", "", "")
	check("mailbox", "", "")
	check("", "", `"status":"expired"`)
	check("email", "", "")
	check("password", "", "")
	if calls != count {
		t.Fatal("expired mailbox read")
	}
	seat.Set("expiresAt", body.ExpiresAt)
	if err := app.Save(seat); err != nil {
		t.Fatal(err)
	}
	check("password", "", "portal-test-password")
	check("email", "", "test-mail")
	r := serveTestRequest(t, app, "POST", "/api/app/online-totp/accounts", `{"platformName":"Ledger","serviceName":"Ledger","accountNumber":1,"account":"test@example.com","logo":"","secret":"`+rfcOnlineTotpSecret+`","enabled":true,"sharingEnabled":false}`, f.token)
	if r.Code != 201 {
		t.Fatal(r.Code)
	}
	otp := decodeAPISuccessDataForTest[onlineTotpAccountPayload](t, r.Body.Bytes()).Account
	sub.Set("extra", map[string]any{"familyVerification": map[string]any{"mode": "totp", "totpAccountId": otp.ID}})
	if err := app.Save(sub); err != nil {
		t.Fatal(err)
	}
	check("totp", "", `"code":"`)
	sub.Set("status", "paused")
	if err := app.Save(sub); err != nil {
		t.Fatal(err)
	}
	check("password", "", "")
	check("totp", "", "")
	sub.Set("status", "active")
	if err := app.Save(sub); err != nil {
		t.Fatal(err)
	}
	check("email", "", "")
	body.LeaveAtExpiry = nil
	firstID := rows[0].GetString("profile")
	remove := func(status int) {
		t.Helper()
		r := serveTestRequest(t, app, "POST", "/api/app/sharing/members", `{"action":"delete","id":"`+firstID+`"}`, f.token)
		if r.Code != status {
			t.Fatal("delete", r.Code)
		}
	}
	remove(400)
	save(membershipBody("Second"))
	check("", "", `"items":[]`)
	check("totp", "", "")
	check("password", "", "")
	profiles, err = app.FindAllRecords("sharing_profiles")
	if err != nil || len(profiles) != 2 {
		t.Fatal("replacement must have its own profile")
	}
	for _, p := range profiles {
		second, err := decryptSharingCredential(app, p.GetString("cipher"))
		if err != nil || len(second) != 12 || (p.Id != firstID && second == key) {
			t.Fatal("invalid member short code")
		}
	}
	save(sharingSeatUpdateRequest{Status: "vacant"})
	save(body)
	check("", "", `"leaveAtExpiry":false`)
	check("", "", "test@example.com")
	profiles, err = app.FindAllRecords("sharing_profiles")
	if err != nil || len(profiles) != 2 {
		t.Fatal("duplicate profile")
	}
	save(sharingSeatUpdateRequest{Status: "vacant"})
	check("", "", `"items":[]`)
	remove(200)
	check("", "", "")
	save(body)
	check("", "", "")
}
