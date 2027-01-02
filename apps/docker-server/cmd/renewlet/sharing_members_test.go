package main

import (
	"encoding/json"
	"github.com/pocketbase/dbx"
	"strings"
	"testing"
)

func TestMemberProfileLifecycle(t *testing.T) {
	f := newLedgerFixture(t)
	bill := f.bill(t, "100", "100", "CNY", "paid")
	_, other := createRouteTestUser(t, f.app, "different-owner")
	path := "/api/app/sharing/members"
	post := func(b memberCommand, token string, status int) map[string]string {
		t.Helper()
		raw, _ := json.Marshal(b)
		res := serveTestRequest(t, f.app, "POST", path, string(raw), token)
		if res.Code != status {
			t.Fatalf("%s %d %s", b.Action, res.Code, res.Body.String())
		}
		var out struct{ Data map[string]string }
		if err := json.Unmarshal(res.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out.Data
	}
	seat, _ := findOwnedSharingSeat(f.app, f.user.Id, f.seat.Id)
	bind := memberCommand{Action: "bind", Label: "private-label", Seats: map[string]string{seat.Id: sharingSeatVersion(seat)}}
	post(bind, other, 400)
	bind.ID = post(bind, f.token, 200)["id"]
	if bind.ID == "" {
		t.Fatal("missing profile")
	}
	link := func(action string) string {
		return post(memberCommand{Action: action, ID: bind.ID}, f.token, 200)["key"]
	}
	post(memberCommand{Action: "copy", ID: bind.ID}, other, 400)
	key := link("copy")
	check := func(key string, status int) string {
		t.Helper()
		r := serveTestRequest(t, f.app, "POST", "/api/member-page", `{"key":"`+key+`"}`, "")
		if r.Code != status {
			t.Fatalf("status %d %s", r.Code, r.Body.String())
		}
		for _, str := range []string{"private-label", "@", "contact", "password", "verificationLink", "membershipId", "loginAccount", key} {
			if strings.Contains(r.Body.String(), str) {
				t.Fatal("private field")
			}
		}
		return r.Body.String()
	}
	if !strings.Contains(check(key, 200), "2099-02-01") {
		t.Fatal("seat absent")
	}
	seat, _ = findOwnedSharingSeat(f.app, f.user.Id, f.seat.Id)
	b := sharingSeatUpdateRequest{ExpectedVersion: sharingSeatVersion(seat), CorrectBill: bill.Id, MemberName: "Renamed", StartDate: "2099-01-05", ExpiresAt: "2099-02-05", Status: "active", MonthlyPrice: "100", BillingAmount: "100", Currency: "CNY", BillingMonths: 1, PaymentStatus: "paid"}
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, seat, b); err != nil {
		t.Fatal(err)
	}
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, seat, b); err == nil {
		t.Fatal("stale save")
	}
	bills, _ := f.app.FindAllRecords("sharing_receivables", dbx.HashExp{"user": f.user.Id})
	if len(bills) != 1 || bills[0].Id != bill.Id || bills[0].GetString("paidAmount") != "100" || bills[0].GetString("dueDate") != b.StartDate {
		t.Fatal("incorrect billing")
	}
	if !strings.Contains(check(key, 200), b.ExpiresAt) {
		t.Fatal("date correction lost")
	}
	seat, _ = findOwnedSharingSeat(f.app, f.user.Id, f.seat.Id)
	second := saveInboxTestRecord(t, f.app, "sharing_seats", map[string]any{"user": f.user.Id, "sharingAccount": f.account.Id, "seatNumber": 2, "memberName": "Member", "status": "paused"})
	bind.Seats = map[string]string{seat.Id: sharingSeatVersion(seat), second.Id: sharingSeatVersion(second)}
	post(bind, f.token, 200)
	if key != link("copy") || !strings.Contains(check(key, 200), "paused") {
		t.Fatal("binding invalidated link")
	}
	next := link("reset")
	check(key, 404)
	check(next, 200)
	link("revoke")
	check(next, 404)
	for _, token := range []string{"", other, f.token} {
		res := serveTestRequest(t, f.app, "GET", path, "", token)
		if token == "" && res.Code != 401 || token != "" && res.Code != 200 || strings.Contains(res.Body.String(), "private-label") != (token == f.token) {
			t.Fatalf("directory %d", res.Code)
		}
	}
}

func TestNewMemberAutoEnrollment(t *testing.T) {
	f := newLedgerFixture(t)
	add := func(n int, name, kind, contact string) {
		seat := saveInboxTestRecord(t, f.app, "sharing_seats", map[string]interface{}{"user": f.user.Id, "sharingAccount": f.account.Id, "seatNumber": n, "status": "vacant"})
		body := membershipBody(name)
		body.Contact = contact
		body.ContactType = kind
		if err := saveSharingSeatAndReceivable(f.app, f.user.Id, seat, body); err != nil {
			t.Fatal(err)
		}
	}
	add(2, "Alice", "wechat", "shared")
	profiles, err := f.app.FindAllRecords("sharing_profiles")
	if err != nil || len(profiles) != 1 || profiles[0].GetString("cipher") == "" {
		t.Fatal("missing automatic profile", err)
	}
	key, err := decryptSharingCredential(f.app, profiles[0].GetString("cipher"))
	if err != nil {
		t.Fatal(err)
	}
	add(3, "Bob", "wechat", "shared")
	add(4, "Alice", "telegram", "shared")
	add(5, "Alice", "", "")
	add(6, "Alice", "", "")
	rows, err := profileBindings(f.app, key)
	if err != nil || len(rows) != 2 {
		t.Fatal("wrong link scope", len(rows), err)
	}
	profiles, err = f.app.FindAllRecords("sharing_profiles")
	if err != nil || len(profiles) != 4 {
		t.Fatal("wrong profile count", len(profiles), err)
	}
}
