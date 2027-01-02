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

func TestMemberReturnAndCycleCorrectionPreserveLink(t *testing.T) {
	f := newLedgerFixture(t)
	body := membershipBody("Returning")
	body.BillingMonths = 3
	body.ExpiresAt = "2099-04-01"
	body.MonthlyPrice = "33.333333"
	save := func(b sharingSeatUpdateRequest) {
		t.Helper()
		if err := saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, b); err != nil {
			t.Fatal(err)
		}
	}
	save(body)
	p, err := f.app.FindFirstRecordByData("sharing_profiles", "contact", body.Contact)
	if err != nil {
		t.Fatal(err)
	}
	key, err := decryptSharingCredential(f.app, p.GetString("cipher"))
	if err != nil {
		t.Fatal(err)
	}
	seat, _ := findOwnedSharingSeat(f.app, f.user.Id, f.seat.Id)
	original := membershipBill(t, f, seat)
	edit := membershipBody("Returning")
	edit.ExpectedVersion = sharingSeatVersion(seat)
	edit.CorrectBill = original.Id
	save(edit)
	current, _ := findOwnedSharingSeat(f.app, f.user.Id, f.seat.Id)
	bill := membershipBill(t, f, current)
	if current.GetInt("billingMonths") != 1 || bill.Id != original.Id || bill.GetString("periodEnd") != edit.ExpiresAt || bill.GetString("paidAmount") != "100" {
		t.Fatal("lost cycle correction or payment")
	}
	save(sharingSeatUpdateRequest{Status: "vacant"})
	if rows, err := profileBindings(f.app, key); err != nil || len(rows) != 0 {
		t.Fatal("released seat still visible", err)
	}
	body.MemberName = "New nickname"
	body.PaymentStatus = "pending"
	save(body)
	rows, err := profileBindings(f.app, key)
	if err != nil || len(rows) != 1 || boundSeat(f.app, rows[0]) == nil || rows[0].GetString("membership") == seat.GetString("membershipId") {
		t.Fatal("original link did not follow new occupancy", err)
	}
	profiles, err := f.app.FindAllRecords("sharing_profiles", dbx.HashExp{"user": f.user.Id})
	if err != nil || len(profiles) != 1 || profiles[0].Id != p.Id {
		t.Fatal("duplicate profile", err)
	}
}

func TestMemberConfirmWechatKeepsSelectedLegacyLink(t *testing.T) {
	f := newLedgerFixture(t)
	body := membershipBody("Legacy")
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, body); err != nil {
		t.Fatal(err)
	}
	active, _ := f.app.FindFirstRecordByData("sharing_profiles", "contact", body.Contact)
	oldKey, _ := decryptSharingCredential(f.app, active.GetString("cipher"))
	target, _ := memberRecord(f.app, "sharing_profiles", f.user.Id, "")
	target.Set("contact", body.Contact)
	target.Set("label", "Original")
	key, err := issueMemberKey(f.app, target)
	if err != nil {
		t.Fatal(err)
	}
	_, other := createRouteTestUser(t, f.app, "other-operator")
	post := func(token string, ids []string, want int) {
		t.Helper()
		raw, _ := json.Marshal(memberCommand{Action: "confirmWechat", ID: target.Id, Contact: body.Contact, Duplicates: ids})
		res := serveTestRequest(t, f.app, "POST", "/api/app/sharing/members", string(raw), token)
		if res.Code != want {
			t.Fatal("unexpected status", res.Code)
		}
	}
	post(other, []string{active.Id}, 400)
	post(f.token, nil, 400)
	post(f.token, []string{active.Id}, 200)
	if _, err := profileBindings(f.app, oldKey); err == nil {
		t.Fatal("duplicate still active")
	}
	if rows, err := profileBindings(f.app, key); err != nil || len(rows) != 1 || boundSeat(f.app, rows[0]) == nil {
		t.Fatal("selected link lost binding", err)
	}
}

func TestMemberLegacyReturnRequiresConfirmation(t *testing.T) {
	f := newLedgerFixture(t)
	body := membershipBody("Legacy")
	body.ContactType = ""
	save := func(b sharingSeatUpdateRequest) error {
		return saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, b)
	}
	if err := save(body); err != nil {
		t.Fatal(err)
	}
	p, err := f.app.FindFirstRecordByData("sharing_profiles", "contact", body.Contact)
	if err != nil {
		t.Fatal(err)
	}
	key, err := decryptSharingCredential(f.app, p.GetString("cipher"))
	if err != nil {
		t.Fatal(err)
	}
	if err := save(sharingSeatUpdateRequest{Status: "vacant"}); err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"", "wechat"} {
		body.ContactType = kind
		if err := save(body); err != errMemberConflict {
			t.Fatal("unconfirmed contact reused or duplicated", err)
		}
	}
	raw, _ := json.Marshal(memberCommand{Action: "confirmWechat", ID: p.Id, Contact: body.Contact})
	res := serveTestRequest(t, f.app, "POST", "/api/app/sharing/members", string(raw), f.token)
	if res.Code != 200 {
		t.Fatal(res.Code)
	}
	if err := save(body); err != nil {
		t.Fatal(err)
	}
	if rows, err := profileBindings(f.app, key); err != nil || len(rows) != 1 {
		t.Fatal("lost legacy link", err)
	}
	disabled, _ := memberRecord(f.app, "sharing_profiles", f.user.Id, "")
	disabled.Set("contact", body.Contact)
	disabled.Set("revoked", true)
	if err := f.app.Save(disabled); err != nil {
		t.Fatal(err)
	}
	raw, _ = json.Marshal(memberCommand{Action: "confirmWechat", ID: p.Id, Contact: body.Contact, Duplicates: []string{disabled.Id}})
	res = serveTestRequest(t, f.app, "POST", "/api/app/sharing/members", string(raw), f.token)
	if res.Code != 400 {
		t.Fatal("merged disabled link", res.Code)
	}
}

func TestMemberEarlyRenewalContinuesOnlySameOccupancy(t *testing.T) {
	f := newLedgerFixture(t)
	app := f.app
	sub, err := app.FindRecordById("subscriptions", f.account.GetString("subscription"))
	if err != nil {
		t.Fatal(err)
	}
	sub.Set("familySharingEnabled", true)
	sub.Set("sharingCapacity", 1)
	sub.Set("sharingLoginAccount", "early@example.test")
	if err := app.Save(sub); err != nil {
		t.Fatal(err)
	}
	body := membershipBody("Early")
	body.StartDate = "2020-01-01"
	body.ExpiresAt = "2099-01-10"
	save := func() {
		t.Helper()
		if err := saveSharingSeatAndReceivable(app, f.user.Id, f.seat, body); err != nil {
			t.Fatal(err)
		}
	}
	save()
	first, _ := findOwnedSharingSeat(app, f.user.Id, f.seat.Id)
	bill := membershipBill(t, f, first)
	profile, _ := app.FindFirstRecordByData("sharing_profiles", "contact", body.Contact)
	key, err := decryptSharingCredential(app, profile.GetString("cipher"))
	if err != nil {
		t.Fatal(err)
	}
	body.StartDate = body.ExpiresAt
	body.ExpiresAt = "2099-04-10"
	body.Renewal = true
	save()
	check := func(status, start string) {
		t.Helper()
		res := serveTestRequest(t, app, "POST", "/api/member-page", `{"key":"`+key+`"}`, "")
		data := decodeAPISuccessDataForTest[struct {
			Items []struct{ Status, Start, End, LoginAccount string }
		}](t, res.Body.Bytes())
		if len(data.Items) != 1 {
			t.Fatal("missing item")
		}
		item := data.Items[0]
		if item.Status != status || item.Start != start || item.End != body.ExpiresAt || (item.LoginAccount != "") != (status == "active") {
			t.Fatal("incorrect renewal access", item.Status, item.Start)
		}
		res = serveTestRequest(t, app, "GET", "/api/app/sharing/members", "", f.token)
		directory := decodeAPISuccessDataForTest[struct {
			Items []struct{ Seat sharingSeatResponse }
		}](t, res.Body.Bytes())
		if len(directory.Items) != 1 || directory.Items[0].Seat.AccessStart != start || *directory.Items[0].Seat.StartDate != body.StartDate {
			t.Fatal("directory and editable bill dates disagree")
		}
	}
	check("active", "2020-01-01")
	bill.Set("periodEnd", "2099-01-09")
	if err := app.Save(bill); err != nil {
		t.Fatal(err)
	}
	check("future", body.StartDate)
	bill.Set("periodEnd", body.StartDate)
	bill.Set("memberContact", "different")
	if err := app.Save(bill); err != nil {
		t.Fatal(err)
	}
	check("future", body.StartDate)
	bill.Set("memberContact", body.Contact)
	bill.Set("status", "void")
	if err := app.Save(bill); err != nil {
		t.Fatal(err)
	}
	check("future", body.StartDate)
}
