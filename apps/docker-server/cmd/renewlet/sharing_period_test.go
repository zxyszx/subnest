package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestSharingPeriodOverlapExplainsConflictAndKeepsReceipts(t *testing.T) {
	f := newLedgerFixture(t)
	body := membershipBody("Period")
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, body); err != nil {
		t.Fatal(err)
	}
	submit := func(want int) {
		t.Helper()
		seat, err := findOwnedSharingSeat(f.app, f.user.Id, f.seat.Id)
		if err != nil {
			t.Fatal(err)
		}
		body.ExpectedVersion = sharingSeatVersion(seat)
		raw, _ := json.Marshal(body)
		r := serveTestRequest(t, f.app, "PUT", "/api/app/sharing/seats/"+seat.Id, string(raw), f.token)
		if r.Code != want {
			t.Fatal("unexpected status", r.Code)
		}
		if want == 409 && (!strings.Contains(r.Body.String(), "SHARING_PERIOD_OVERLAP") || !strings.Contains(r.Body.String(), "2099-01-01")) {
			t.Fatal("missing period details")
		}
	}
	body.Renewal = true
	body.StartDate = "2099-01-15"
	body.ExpiresAt = "2099-03-01"
	submit(409)
	body.StartDate = "2099-02-01"
	submit(200)
	seat, _ := findOwnedSharingSeat(f.app, f.user.Id, f.seat.Id)
	rows, err := findSharingPeriodBills(f.app, seat, body.StartDate, body.ExpiresAt)
	if err != nil || len(rows) != 1 {
		t.Fatal("missing renewal")
	}
	body.Renewal = false
	body.CorrectBill = rows[0].Id
	body.StartDate = "2099-01-02"
	submit(409)
	saved, _ := f.app.FindRecordById("sharing_receivables", body.CorrectBill)
	if saved.GetString("periodStart") != "2099-02-01" || saved.GetString("paidAmount") != "100" {
		t.Fatal("conflict changed paid period")
	}
}
