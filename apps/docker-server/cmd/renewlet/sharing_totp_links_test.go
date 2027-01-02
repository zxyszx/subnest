package main

import (
	"fmt"
	"net/http"
	"testing"
)

func TestFamilyTotpLinksIsolateSeatsAndProtectOwnership(t *testing.T) {
	app := newSchemaTestApp(t)
	if err := ensureSchema(app); err != nil {
		t.Fatal(err)
	}
	owner, token := createRouteTestUser(t, app, "totp-family-owner")
	_, foreignToken := createRouteTestUser(t, app, "totp-family-other")
	response := serveTestRequest(t, app, http.MethodPost, "/api/app/online-totp/accounts", `{"platformName":"PrimeVideo","serviceName":"PrimeVideo","accountNumber":3,"account":"prime@example.com","logo":"","secret":"`+rfcOnlineTotpSecret+`","enabled":true,"sharingEnabled":false}`, token)
	if response.Code != http.StatusCreated {
		t.Fatal(response.Body.String())
	}
	otp := decodeAPISuccessDataForTest[onlineTotpAccountPayload](t, response.Body.Bytes()).Account
	sub := createSchemaTestSubscriptionNoValidate(t, app, owner.Id, map[string]interface{}{"platformName": "PrimeVideo", "accountNumber": 3, "familySharingEnabled": true, "sharingLoginAccount": " PRIME@example.com ", "sharingCapacity": 5, "extra": map[string]any{"familyVerification": map[string]any{"mode": "totp", "totpAccountId": otp.ID}}})
	if err := syncSubscriptionSharingAccount(app, sub); err != nil {
		t.Fatal(err)
	}
	account, err := app.FindFirstRecordByFilter("sharing_accounts", "subscription={:sub}", map[string]any{"sub": sub.Id})
	if err != nil {
		t.Fatal(err)
	}
	seats, err := app.FindRecordsByFilter("sharing_seats", "sharingAccount={:account}", "seatNumber", 5, 0, map[string]any{"account": account.Id})
	if err != nil {
		t.Fatal(err)
	}
	for i, seat := range seats[:2] {
		seat.Set("memberName", fmt.Sprintf("Member %d", i))
		if i == 1 {
			seat.Set("status", "active")
		} else {
			seat.Set("status", "active")
		}
		seat.Set("expiresAt", "2099-01-01")
		if err := app.Save(seat); err != nil {
			t.Fatal(err)
		}
	}
	if err := syncFamilyTotpLinks(app, sub); err != nil {
		t.Fatal(err)
	}
	route := "/api/app/sharing/accounts/" + account.Id + "/totp-links"
	for _, auth := range []string{token, foreignToken} {
		for _, method := range []string{"GET", "POST", "DELETE"} {
			if res := serveTestRequest(t, app, method, route, "{}", auth); res.Code != 404 {
				t.Fatalf("legacy link route %s: %d", method, res.Code)
			}
		}
	}
	if err := migrateMemberLinks(app); err != nil {
		t.Fatal(err)
	}
	links, err := app.FindAllRecords("sharing_totp_links")
	if err != nil || len(links) != 0 {
		t.Fatal("old family 2FA links retained")
	}
	if _, _, err := familyTotpBinding(app, owner.Id, account.Id, seats[0].Id); err != nil {
		t.Fatal("2FA configuration lost", err)
	}
}

func TestFamilyTotpBindingRejectsForeignKeyAndMailboxMode(t *testing.T) {
	app := newSchemaTestApp(t)
	if err := ensureSchema(app); err != nil {
		t.Fatal(err)
	}
	user := createSchemaTestUser(t, app, "family-key-owner@example.test")
	sub := createSchemaTestSubscriptionNoValidate(t, app, user.Id, map[string]interface{}{"platformName": "PrimeVideo", "accountNumber": 3, "familySharingEnabled": true, "sharingLoginAccount": "shared@example.com", "sharingCapacity": 5})
	if err := syncSubscriptionSharingAccount(app, sub); err != nil {
		t.Fatal(err)
	}
	account, err := app.FindFirstRecordByFilter("sharing_accounts", "subscription={:sub}", map[string]any{"sub": sub.Id})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := familyTotpBinding(app, user.Id, account.Id, ""); err == nil {
		t.Fatal("mailbox mode accepted")
	}
	sub.Set("extra", map[string]any{"familyVerification": map[string]any{"mode": "totp", "totpAccountId": "foreign-id"}})
	if err := app.SaveNoValidate(sub); err != nil {
		t.Fatal(err)
	}
	if _, _, err := familyTotpBinding(app, user.Id, account.Id, ""); err == nil {
		t.Fatal("unknown key accepted")
	}
}
