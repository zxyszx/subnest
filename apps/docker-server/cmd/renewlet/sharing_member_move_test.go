package main

import (
	"encoding/json"
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

func TestMemberLinkFollowsMoveAndAdditionalService(t *testing.T) {
	f := newLedgerFixture(t)
	app := f.app
	source, err := app.FindRecordById("subscriptions", f.account.GetString("subscription"))
	if err != nil {
		t.Fatal(err)
	}
	source.Set("familySharingEnabled", true)
	source.Set("sharingCapacity", 1)
	source.Set("sharingLoginAccount", "original@example.test")
	if err := app.Save(source); err != nil {
		t.Fatal(err)
	}
	addTarget := func(platform, login string, number int) *core.Record {
		sub := createRouteTestSubscription(t, app, f.user.Id, map[string]any{
			"name": platform, "accountNumber": number, "familySharingEnabled": true, "sharingCapacity": 3, "sharingLoginAccount": login,
		})
		account := saveInboxTestRecord(t, app, "sharing_accounts", map[string]any{
			"user": f.user.Id, "subscription": sub.Id, "name": platform, "accountNumber": number, "loginAccount": login,
			"monthlyCost": "1", "currency": "CNY", "nextBillingDate": "2099-01-01", "capacity": 3, "status": "active",
		})
		return saveInboxTestRecord(t, app, "sharing_seats", map[string]any{"user": f.user.Id, "sharingAccount": account.Id, "seatNumber": 3, "status": "vacant"})
	}
	body := membershipBody("Moving")
	body.StartDate = "2020-01-01"
	body.Contact = "wxid_move_test"
	if err := saveSharingSeatAndReceivable(app, f.user.Id, f.seat, body); err != nil {
		t.Fatal(err)
	}
	profile, err := app.FindFirstRecordByData("sharing_profiles", "contact", body.Contact)
	if err != nil {
		t.Fatal(err)
	}
	key, err := decryptSharingCredential(app, profile.GetString("cipher"))
	if err != nil {
		t.Fatal(err)
	}
	type item struct {
		ID, LoginAccount, Version string
		Number, AccountNumber     int
	}
	read := func(n int) map[string]item {
		t.Helper()
		res := serveTestRequest(t, app, "POST", "/api/member-page", `{"key":"`+key+`"}`, "")
		data := decodeAPISuccessDataForTest[struct{ Items []item }](t, res.Body.Bytes())
		if len(data.Items) != n {
			t.Fatalf("got %d seats, want %d", len(data.Items), n)
		}
		out := map[string]item{}
		for _, v := range data.Items {
			out[v.LoginAccount] = v
		}
		return out
	}
	before := read(1)["original@example.test"]
	if before.Number != 1 || before.Version == "" {
		t.Fatal("original seat missing")
	}
	target := addTarget("Ledger", "moved@example.test", 17)
	if err := moveSharingSeat(app, f.user.Id, f.seat.Id, target.Id); err != nil {
		t.Fatal(err)
	}
	after := read(1)["moved@example.test"]
	if after.Number != 3 || after.AccountNumber != 17 || after.ID != before.ID || after.Version == before.Version {
		t.Fatalf("unexpected move: %+v", after)
	}
	stale, _ := json.Marshal(map[string]string{"key": key, "action": "account", "binding": before.ID, "version": before.Version})
	if res := serveTestRequest(t, app, "POST", "/api/member-page", string(stale), ""); res.Code != 409 {
		t.Fatal("stale action accepted", res.Code)
	}
	body.MemberName = "Another name"
	body.ContactType = ""
	if err := saveSharingSeatAndReceivable(app, f.user.Id, addTarget("Additional", "additional@example.test", 18), body); err != nil {
		t.Fatal(err)
	}
	all := read(2)
	if all["moved@example.test"].Number != 3 || all["additional@example.test"].AccountNumber != 18 {
		t.Fatal("missing subscription")
	}
}
