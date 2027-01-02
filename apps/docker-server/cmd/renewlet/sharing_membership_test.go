package main

import (
	"net/http"
	"testing"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

func membershipBody(name string) sharingSeatUpdateRequest {
	return sharingSeatUpdateRequest{MemberName: name, Contact: name + "-contact", ContactType: "wechat", MonthlyPrice: "100", BillingAmount: "100", Currency: "CNY", BillingMonths: 1, StartDate: "2099-01-01", ExpiresAt: "2099-02-01", Status: "active", PaymentStatus: "paid"}
}
func membershipBill(t *testing.T, f ledgerFixture, seat *core.Record) *core.Record {
	t.Helper()
	bills, err := f.app.FindAllRecords("sharing_receivables", dbx.HashExp{"user": f.user.Id, "membershipId": seat.GetString("membershipId")})
	if err != nil || len(bills) != 1 {
		t.Fatalf("membership bills %d %v", len(bills), err)
	}
	return bills[0]
}
func TestMembershipVacatingAndReassigningSamePeriodDoesNotInheritOldMoney(t *testing.T) {
	f := newLedgerFixture(t)
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, membershipBody("First")); err != nil {
		t.Fatal(err)
	}
	first, _ := f.app.FindRecordById("sharing_seats", f.seat.Id)
	old := membershipBill(t, f, first)
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, first, sharingSeatUpdateRequest{Status: "vacant"}); err != nil {
		t.Fatal(err)
	}
	body := membershipBody("Second")
	body.PaymentStatus = "pending"
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, first, body); err != nil {
		t.Fatal(err)
	}
	second, _ := f.app.FindRecordById("sharing_seats", f.seat.Id)
	if second.GetString("membershipId") == first.GetString("membershipId") {
		t.Fatal("physical seat reused member identity")
	}
	current, err := sharingSeatAPIFromRecord(f.app, second)
	if err != nil || current.CurrentReceivable == nil || current.CurrentReceivable.Status != "pending" || current.CurrentReceivable.ID == old.Id {
		t.Fatal("new member inherited old paid bill")
	}
	previous, _ := f.app.FindRecordById("sharing_receivables", old.Id)
	if previous.GetString("memberName") != "First" || previous.GetString("paidAmount") != "100" {
		t.Fatal("previous member history overwritten")
	}
	// Renaming a member edits contact metadata, not the immutable bill snapshot.
	body.MemberName = "Second renamed"
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, second, body); err != nil {
		t.Fatal(err)
	}
	saved := membershipBill(t, f, second)
	if saved.GetString("memberName") != "Second" {
		t.Fatal("bill member snapshot changed on metadata edit")
	}
}
func TestMembershipMoveKeepsPaidAndRefundedHistoryAndOriginalAccountTotals(t *testing.T) {
	f := newLedgerFixture(t)
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, membershipBody("Moving")); err != nil {
		t.Fatal(err)
	}
	source, _ := f.app.FindRecordById("sharing_seats", f.seat.Id)
	bill := membershipBill(t, f, source)
	if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, ledgerCommand(t, f, bill, "refund", "20", "member-refund")); err != nil {
		t.Fatal(err)
	}
	account := saveInboxTestRecord(t, f.app, "sharing_accounts", map[string]interface{}{"user": f.user.Id, "subscription": f.account.GetString("subscription"), "name": "Target", "accountNumber": 2, "loginAccount": "target@example.test", "monthlyCost": "1", "currency": "CNY", "nextBillingDate": "2099-01-01", "capacity": 1, "status": "active"})
	target := saveInboxTestRecord(t, f.app, "sharing_seats", map[string]interface{}{"user": f.user.Id, "sharingAccount": account.Id, "seatNumber": 1, "status": "vacant"})
	if err := moveSharingSeat(f.app, f.user.Id, source.Id, target.Id); err != nil {
		t.Fatal(err)
	}
	moved, _ := f.app.FindRecordById("sharing_seats", target.Id)
	if moved.GetString("joinedAt") != "2099-01-01" {
		t.Fatal("move lost the original boarding date")
	}
	current, err := sharingSeatAPIFromRecord(f.app, moved)
	if err != nil || current.CurrentReceivable == nil || current.CurrentReceivable.ID != bill.Id || current.CurrentReceivable.Status != "partial" {
		t.Fatal("current member lost paid/refunded bill after move")
	}
	saved, _ := f.app.FindRecordById("sharing_receivables", bill.Id)
	if saved.GetString("sharingAccount") != f.account.Id || saved.GetString("seat") != source.Id || saved.GetString("memberName") != "Moving" || saved.GetString("refundAmount") != "20" {
		t.Fatal("move rewrote original financial history")
	}
	response := serveTestRequest(t, f.app, http.MethodGet, "/api/app/sharing/accounts/"+account.Id+"/ledger", "", f.token)
	if response.Code != http.StatusOK {
		t.Fatal(response.Body.String())
	}
	var data struct {
		Bills []sharingLedgerBill `json:"bills"`
		Total int                 `json:"total"`
	}
	data = decodeAPISuccessDataForTest[struct {
		Bills []sharingLedgerBill `json:"bills"`
		Total int                 `json:"total"`
	}](t, response.Body.Bytes())
	if data.Total != 1 || data.Bills[0].AccountID != f.account.Id {
		t.Fatal("moved member cannot reach original account history")
	}
	originalAccount, err := sharingAccountAPIFromRecord(f.app, f.account)
	if err != nil || originalAccount.OutstandingAmount != "20" {
		t.Fatalf("original debt changed: %s %v", originalAccount.OutstandingAmount, err)
	}
	targetAccount, err := sharingAccountAPIFromRecord(f.app, account)
	if err != nil || targetAccount.OutstandingAmount != "0" {
		t.Fatal("debt duplicated into target account")
	}
}
func TestMembershipLegacyHistoryDoesNotInventPreviousMembers(t *testing.T) {
	f := newLedgerFixture(t)
	old := f.bill(t, "100", "0", "CNY", "pending")
	older := f.bill(t, "50", "50", "CNY", "paid")
	older.Set("periodStart", "2098-01-01")
	older.Set("periodEnd", "2098-02-01")
	if err := f.app.Save(older); err != nil {
		t.Fatal(err)
	}
	if err := ensureSharingSeatMembership(f.app, f.seat); err != nil {
		t.Fatal(err)
	}
	old, _ = f.app.FindRecordById("sharing_receivables", old.Id)
	older, _ = f.app.FindRecordById("sharing_receivables", older.Id)
	if old.GetString("membershipId") == "" || old.GetString("memberName") != "" {
		t.Fatal("legacy current period was not linked conservatively")
	}
	if older.GetString("membershipId") != "" || older.GetString("memberName") != "" {
		t.Fatal("legacy history assigned to current member without evidence")
	}
}

func TestMembershipVoidCannotUseNewOccupantsBillAsReplacement(t *testing.T) {
	f := newLedgerFixture(t)
	body := membershipBody("Old member")
	body.PaymentStatus = "pending"
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, body); err != nil {
		t.Fatal(err)
	}
	first, _ := f.app.FindRecordById("sharing_seats", f.seat.Id)
	old := membershipBill(t, f, first)
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, first, sharingSeatUpdateRequest{Status: "vacant"}); err != nil {
		t.Fatal(err)
	}
	body.MemberName = "New member"
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, first, body); err != nil {
		t.Fatal(err)
	}
	current, _ := f.app.FindRecordById("sharing_seats", first.Id)
	replacement := membershipBill(t, f, current)
	command := ledgerCommand(t, f, old, "void", "0", "wrong-member-replacement")
	command.ReplacementID = replacement.Id
	if err := applySharingLedgerCommand(f.app, f.user.Id, old.Id, command); err == nil {
		t.Fatal("new member's bill was used to cancel old member's debt")
	}
	saved, _ := f.app.FindRecordById("sharing_receivables", old.Id)
	if saved.GetString("status") != "pending" {
		t.Fatal("old member debt was changed")
	}
}

func TestMembershipFirstBoardingSurvivesQuarterlyRenewal(t *testing.T) {
	f := newLedgerFixture(t)
	save := func(body sharingSeatUpdateRequest, want string) *core.Record {
		t.Helper()
		if err := saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, body); err != nil {
			t.Fatal(err)
		}
		seat, err := f.app.FindRecordById("sharing_seats", f.seat.Id)
		if err != nil {
			t.Fatal(err)
		}
		if seat.GetString("joinedAt") != want || seat.GetString("startDate") != body.StartDate {
			t.Fatalf("joined %s, period %s", seat.GetString("joinedAt"), seat.GetString("startDate"))
		}
		return seat
	}
	vacant := sharingSeatUpdateRequest{Status: "vacant"}
	save(vacant, "")
	body := membershipBody("First")
	body.BillingMonths, body.BillingAmount, body.MonthlyPrice = 3, "45", "15"
	body.StartDate, body.ExpiresAt = "2026-06-10", "2026-09-10"
	save(body, "2026-06-10")
	body.Renewal, body.StartDate, body.ExpiresAt = true, body.ExpiresAt, "2026-12-10"
	seat := save(body, "2026-06-10")
	anonymous := f.bill(t, "45", "45", "CNY", "paid")
	anonymous.Set("membershipId", seat.GetString("membershipId"))
	anonymous.Set("periodStart", "2026-04-10")
	anonymous.Set("periodEnd", "2026-07-10")
	if err := f.app.Save(anonymous); err != nil {
		t.Fatal(err)
	}
	seat.Set("joinedAt", "")
	if err := f.app.Save(seat); err != nil {
		t.Fatal(err)
	}
	api, err := sharingSeatAPIFromRecord(f.app, seat)
	if err != nil || api.JoinedAt != "2026-06-10" {
		t.Fatalf("legacy joined %s: %v", api.JoinedAt, err)
	}
	body.Renewal, body.ExpectedVersion, body.CorrectBill = false, api.Version, api.CurrentReceivable.ID
	body.BillingMonths, body.MonthlyPrice, body.ExpiresAt = 1, "45", "2026-10-10"
	save(body, "2026-06-10")
	save(vacant, "")
	save(membershipBody("Second"), "2099-01-01")
}

func TestMembershipJoinDateCorrectionDoesNotChangeBilling(t *testing.T) {
	f := newLedgerFixture(t)
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, membershipBody("First")); err != nil {
		t.Fatal(err)
	}
	seat, _ := f.app.FindRecordById("sharing_seats", f.seat.Id)
	bill := membershipBill(t, f, seat)
	if !sharingJoinDatePending(seat) {
		t.Fatal("legacy date not flagged")
	}
	body := sharingSeatUpdateRequest{ExpectedVersion: sharingSeatVersion(seat), CorrectJoinedAt: "2099-01-02"}
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, seat, body); err == nil {
		t.Fatal("accepted date after current period start")
	}
	body.CorrectJoinedAt = "2098-10-01"
	if err := normalizeSharingSeatUpdateRequest(&body); err != nil {
		t.Fatal(err)
	}
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, seat, body); err != nil {
		t.Fatal(err)
	}
	updated, _ := f.app.FindRecordById("sharing_seats", seat.Id)
	if sharingJoinDatePending(updated) || updated.GetString("joinedAt") != body.CorrectJoinedAt || updated.GetString("startDate") != "2099-01-01" || sharingBillVersion(membershipBill(t, f, updated)) != sharingBillVersion(bill) {
		t.Fatal("incorrect correction or changed bill")
	}
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, seat, body); err == nil {
		t.Fatal("stale correction accepted")
	}
	body.ReceivedAmount = "100"
	if normalizeSharingSeatUpdateRequest(&body) == nil {
		t.Fatal("mixed correction and payment accepted")
	}
}

func TestMembershipRejectsRewindingDates(t *testing.T) {
	f := newLedgerFixture(t)
	save := func(b sharingSeatUpdateRequest) error {
		return saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, b)
	}
	if err := save(sharingSeatUpdateRequest{Status: "vacant"}); err != nil {
		t.Fatal(err)
	}
	first := membershipBody("Quarter")
	if err := save(first); err != nil {
		t.Fatal(err)
	}
	seat, _ := findOwnedSharingSeat(f.app, f.user.Id, f.seat.Id)
	bill := membershipBill(t, f, seat)
	t.Run("correction before joining", func(t *testing.T) {
		edit := first
		edit.ExpectedVersion, edit.CorrectBill, edit.StartDate = sharingSeatVersion(seat), bill.Id, "2098-12-01"
		if err := save(edit); err == nil {
			t.Fatal("accepted period before boarding")
		}
	})
	next := first
	next.Renewal, next.StartDate, next.ExpiresAt = true, first.ExpiresAt, "2099-03-01"
	if err := save(next); err != nil {
		t.Fatal(err)
	}
	if err := save(next); err != nil {
		t.Fatal("same-period retry failed", err)
	}
	first.Renewal = true
	if err := save(first); err == nil {
		t.Fatal("replaying old paid bill shortened membership")
	}
	updated, _ := findOwnedSharingSeat(f.app, f.user.Id, f.seat.Id)
	if updated.GetString("expiresAt") != next.ExpiresAt {
		t.Fatal("lost renewal")
	}
}
