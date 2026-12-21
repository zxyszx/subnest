package main

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

type ledgerFixture struct {
	app                 core.App
	user, account, seat *core.Record
	token               string
}

func newLedgerFixture(t *testing.T) ledgerFixture {
	t.Helper()
	app := newSchemaTestApp(t)
	if err := ensureSchema(app); err != nil {
		t.Fatal(err)
	}
	user, token := createRouteTestUser(t, app, "ledger-owner")
	sub := createRouteTestSubscription(t, app, user.Id, map[string]interface{}{"name": "Ledger", "currency": "CNY"})
	account := saveInboxTestRecord(t, app, "sharing_accounts", map[string]interface{}{"user": user.Id, "subscription": sub.Id, "name": "Ledger", "accountNumber": 1, "loginAccount": "ledger@example.test", "monthlyCost": "1", "currency": "CNY", "nextBillingDate": "2099-01-01", "capacity": 1, "status": "active"})
	seat := saveInboxTestRecord(t, app, "sharing_seats", map[string]interface{}{"user": user.Id, "sharingAccount": account.Id, "seatNumber": 1, "memberName": "Member", "monthlyPrice": "100", "currency": "CNY", "billingMonths": 1, "startDate": "2099-01-01", "expiresAt": "2099-02-01", "status": "active"})
	return ledgerFixture{app, user, account, seat, token}
}
func (f ledgerFixture) bill(t *testing.T, amount, paid, currency, status string) *core.Record {
	t.Helper()
	return saveInboxTestRecord(t, f.app, "sharing_receivables", map[string]interface{}{"user": f.user.Id, "sharingAccount": f.account.Id, "seat": f.seat.Id, "periodStart": "2099-01-01", "periodEnd": "2099-02-01", "dueDate": "2099-01-01", "amount": amount, "paidAmount": paid, "feeAmount": "0", "refundAmount": "0", "currency": currency, "status": status})
}
func ledgerCommand(t *testing.T, f ledgerFixture, bill *core.Record, action, amount, id string) sharingLedgerCommand {
	t.Helper()
	saved, err := f.app.FindRecordById("sharing_receivables", bill.Id)
	if err != nil {
		t.Fatal(err)
	}
	return sharingLedgerCommand{RequestID: fmt.Sprintf("ledger-request-%s", id), ExpectedVersion: sharingBillVersion(saved), Action: action, Amount: amount, Reason: "人工核对凭据"}
}

func TestSharingSeatRenewalCollectsExistingBillOnce(t *testing.T) {
	f := newLedgerFixture(t)
	if err := ensureSharingSeatMembership(f.app, f.seat); err != nil {
		t.Fatal(err)
	}
	bill := saveInboxTestRecord(t, f.app, "sharing_receivables", map[string]interface{}{
		"user": f.user.Id, "sharingAccount": f.account.Id, "seat": f.seat.Id,
		"membershipId": f.seat.GetString("membershipId"), "memberName": "Member",
		"periodStart": "2099-02-01", "periodEnd": "2099-03-01", "dueDate": "2099-02-01",
		"amount": "50", "paidAmount": "0", "feeAmount": "0", "refundAmount": "0",
		"currency": "CNY", "status": "pending",
	})
	path := "/api/app/sharing/seats/" + f.seat.Id
	payload := `{"memberName":"Member","monthlyPrice":"50","billingAmount":"50","currency":"CNY","billingMonths":1,"startDate":"2099-02-01","expiresAt":"2099-03-01","status":"active","paymentStatus":"paid","renewal":true}`
	result := serveTestRequest(t, f.app, http.MethodPut, path, strings.ReplaceAll(payload, `"50"`, `"60"`), f.token)
	if result.Code != http.StatusConflict || !strings.Contains(result.Body.String(), "SHARING_SEAT_BILL_CONFLICT") {
		t.Fatalf("expected bill conflict, got %d: %s", result.Code, result.Body.String())
	}
	if !strings.Contains(result.Body.String(), `"details":[{"id":"`+bill.Id+`"`) {
		t.Fatalf("expected the conflicting bill in the response: %s", result.Body.String())
	}
	result = serveTestRequest(t, f.app, http.MethodPut, path, strings.Replace(payload, `"renewal":true`, `"renewal":false`, 1), f.token)
	if result.Code != http.StatusBadRequest {
		t.Fatalf("expected ordinary edit to reject the payment change, got %d: %s", result.Code, result.Body.String())
	}
	seat, err := f.app.FindRecordById("sharing_seats", f.seat.Id)
	if err != nil || seat.GetString("expiresAt") != "2099-02-01" {
		t.Fatalf("conflicting update changed the seat: %v", err)
	}
	for range 2 {
		result := serveTestRequest(t, f.app, http.MethodPut, path, payload, f.token)
		if result.Code != http.StatusOK {
			t.Fatalf("renewal failed with %d: %s", result.Code, result.Body.String())
		}
	}
	saved, err := f.app.FindRecordById("sharing_receivables", bill.Id)
	if err != nil || saved.GetString("status") != "paid" || saved.GetString("paidAmount") != "50" {
		t.Fatalf("original bill was not paid: %v", err)
	}
	seat, err = f.app.FindRecordById("sharing_seats", f.seat.Id)
	if err != nil || seat.GetString("expiresAt") != "2099-03-01" {
		t.Fatalf("seat was not renewed: %v", err)
	}
	billCount, err := f.app.CountRecords("sharing_receivables", dbx.HashExp{"user": f.user.Id})
	if err != nil || billCount != 1 {
		t.Fatalf("expected one bill, got %d: %v", billCount, err)
	}
	events, err := f.app.FindAllRecords("sharing_ledger_events", dbx.HashExp{"receivable": bill.Id})
	if err != nil || len(events) != 1 || events[0].GetString("action") != "receive" || events[0].GetString("amount") != "50" {
		t.Fatalf("expected one receipt for 50, got %v: %v", events, err)
	}
}

func TestSharingRenewalUsesExistingBillAndKeepsCorrectionHistory(t *testing.T) {
	f := newLedgerFixture(t)
	path := "/api/app/sharing/seats/" + f.seat.Id
	first := `{"memberName":"Member","monthlyPrice":"50","billingAmount":"50","receivedAmount":"15","currency":"CNY","billingMonths":1,"startDate":"2099-01-01","expiresAt":"2099-02-01","status":"active","paymentStatus":"pending"}`
	for range 2 {
		result := serveTestRequest(t, f.app, http.MethodPut, path, first, f.token)
		if result.Code != http.StatusOK {
			t.Fatalf("registration failed: %s", result.Body.String())
		}
	}
	bills, err := f.app.FindAllRecords("sharing_receivables", dbx.HashExp{"user": f.user.Id})
	if err != nil || len(bills) != 1 || bills[0].GetString("status") != "partial" || bills[0].GetString("paidAmount") != "15" {
		t.Fatalf("expected one partially paid bill: %v", err)
	}
	bill := bills[0]
	preview := serveTestRequest(t, f.app, http.MethodGet, path+"/renewal-bills?start=2099-01-01&end=2099-02-01", "", f.token)
	if preview.Code != http.StatusOK || !strings.Contains(preview.Body.String(), `"remainingAmount":"35"`) || !strings.Contains(preview.Body.String(), sharingBillVersion(bill)) {
		t.Fatalf("incorrect renewal preview: %s", preview.Body.String())
	}
	renewal := strings.Replace(first, `"receivedAmount":"15"`, fmt.Sprintf(`"renewal":true,"existingBillVersion":%q,"receivedAmount":"20","receiptRequestId":"renewal-receipt-0001"`, sharingBillVersion(bill)), 1)
	for range 2 {
		result := serveTestRequest(t, f.app, http.MethodPut, path, renewal, f.token)
		if result.Code != http.StatusOK {
			t.Fatalf("renewal failed: %s", result.Body.String())
		}
	}
	invalid := ledgerCommand(t, f, bill, "correct_amount", "34", "too-low")
	if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, invalid); err == nil {
		t.Fatal("correction below net receipts was accepted")
	}
	correction := ledgerCommand(t, f, bill, "correct_amount", "40", "correct")
	for range 2 {
		if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, correction); err != nil {
			t.Fatal(err)
		}
	}
	ledgerPath := "/api/app/sharing/accounts/" + f.account.Id + "/ledger"
	result := serveTestRequest(t, f.app, http.MethodGet, ledgerPath+"?billId="+bill.Id+"&member=Member&period=2099-01-01&status=partial", "", f.token)
	body := result.Body.String()
	for _, expected := range []string{`"total":1`, `"amount":"40"`, `"paidAmount":"35"`, `"remainingAmount":"5"`, `CNY 50 → CNY 40`} {
		if result.Code != http.StatusOK || !strings.Contains(body, expected) {
			t.Fatalf("expected %q in ledger: %s", expected, body)
		}
	}
	if strings.Count(body, `"action":"receive"`) != 1 || strings.Count(body, `"action":"correct_amount"`) != 1 {
		t.Fatalf("retry duplicated a ledger action: %s", body)
	}
	noMatch := serveTestRequest(t, f.app, http.MethodGet, ledgerPath+"?member=Other&status=paid", "", f.token)
	if noMatch.Code != http.StatusOK || !strings.Contains(noMatch.Body.String(), `"bills":[]`) || !strings.Contains(noMatch.Body.String(), `"total":0`) {
		t.Fatalf("unexpected filtered ledger: %s", noMatch.Body.String())
	}
}

func TestSharingLedgerMoneyEventsAreAtomicIdempotentAndVersioned(t *testing.T) {
	f := newLedgerFixture(t)
	bill := f.bill(t, "100", "0", "CNY", "pending")
	receive := ledgerCommand(t, f, bill, "receive", "40", "first")
	if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, receive); err != nil {
		t.Fatal(err)
	}
	if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, receive); err != nil {
		t.Fatalf("idempotent replay: %v", err)
	}
	other := receive
	other.Amount = "41"
	if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, other); !errors.Is(err, errSharingLedgerConflict) {
		t.Fatalf("changed replay: %v", err)
	}
	stale := receive
	stale.RequestID = "ledger-request-stale"
	if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, stale); !errors.Is(err, errSharingLedgerConflict) {
		t.Fatalf("stale version: %v", err)
	}
	for i, op := range []struct{ action, amount string }{{"refund", "10"}, {"fee", "5"}, {"receive", "75"}} {
		if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, ledgerCommand(t, f, bill, op.action, op.amount, fmt.Sprint(i))); err != nil {
			t.Fatal(err)
		}
	}
	saved, _ := f.app.FindRecordById("sharing_receivables", bill.Id)
	for key, want := range map[string]string{"paidAmount": "115", "refundAmount": "10", "feeAmount": "5", "status": "paid"} {
		if saved.GetString(key) != want {
			t.Fatalf("%s = %s", key, saved.GetString(key))
		}
	}
	if remaining, err := sharingBillRemaining(saved); err != nil || remaining != 0 {
		t.Fatalf("remaining %d %v", remaining, err)
	}
	count, err := f.app.CountRecords("sharing_ledger_events", dbx.HashExp{"user": f.user.Id, "receivable": bill.Id})
	if err != nil || count != 4 {
		t.Fatalf("events: %d %v", count, err)
	}
	for _, op := range []struct{ action, amount string }{{"receive", "1"}, {"refund", "106"}, {"void", "0"}} {
		err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, ledgerCommand(t, f, bill, op.action, op.amount, "invalid-"+op.action))
		if err == nil {
			t.Fatalf("accepted invalid %s", op.action)
		}
	}
	count, _ = f.app.CountRecords("sharing_ledger_events", dbx.HashExp{"user": f.user.Id})
	if count != 4 {
		t.Fatal("failed operations created events")
	}
	totals, err := sharingAccountTotalsAPI(f.app, f.account, sharingAccountResponse{Currency: "CNY"})
	if err != nil || totals.CollectedRevenueByCurrency["CNY"] != "105" || totals.ContractedRevenueByCurrency["CNY"] != "105" {
		t.Fatalf("totals: %#v %v", totals, err)
	}
}
func TestSharingLedgerRequiresExplicitVoidInsteadOfGuessingFromDates(t *testing.T) {
	f := newLedgerFixture(t)
	old := f.bill(t, "15", "0", "CNY", "pending")
	replacement := f.bill(t, "45", "45", "CNY", "paid")
	replacement.Set("periodStart", "2098-12-20")
	replacement.Set("periodEnd", "2099-03-20")
	if err := f.app.Save(replacement); err != nil {
		t.Fatal(err)
	}
	_, _, _, outstanding, err := sharingAccountFinancialUnits(f.app, f.account)
	if err != nil || outstanding["CNY"] != "15" {
		t.Fatalf("overlapping debt hidden: %#v %v", outstanding, err)
	}
	command := ledgerCommand(t, f, old, "void", "0", "void-old")
	command.ReplacementID = replacement.Id
	if err := applySharingLedgerCommand(f.app, f.user.Id, old.Id, command); err != nil {
		t.Fatal(err)
	}
	_, _, _, outstanding, err = sharingAccountFinancialUnits(f.app, f.account)
	if err != nil || len(outstanding) != 0 {
		t.Fatalf("void still outstanding: %#v %v", outstanding, err)
	}
	saved, _ := f.app.FindRecordById("sharing_receivables", old.Id)
	if saved.GetString("status") != "void" || saved.GetString("paidAmount") != "0" {
		t.Fatal("void fabricated payment")
	}
	command = ledgerCommand(t, f, replacement, "refund", "5", "foreign")
	if err := applySharingLedgerCommand(f.app, "other-user", replacement.Id, command); err == nil {
		t.Fatal("another user changed money")
	}
	total, _ := sharingAccountTotalsAPI(f.app, f.account, sharingAccountResponse{Currency: "CNY"})
	if total.ContractedRevenue != "45" {
		t.Fatalf("void remains contracted %#v", total)
	}
}
func TestSharingLedgerHTTPIsOwnerScopedAndShowsLegacyBalances(t *testing.T) {
	f := newLedgerFixture(t)
	f.bill(t, "100", "20", "CNY", "partial")
	result := serveTestRequest(t, f.app, http.MethodGet, "/api/app/sharing/accounts/"+f.account.Id+"/ledger", "", f.token)
	if result.Code != 200 || !strings.Contains(result.Body.String(), `"remainingAmount":"80"`) || !strings.Contains(result.Body.String(), `"events":[]`) {
		t.Fatalf("ledger HTTP %d %s", result.Code, result.Body.String())
	}
	_, foreignToken := createRouteTestUser(t, f.app, "ledger-foreign")
	result = serveTestRequest(t, f.app, http.MethodGet, "/api/app/sharing/accounts/"+f.account.Id+"/ledger", "", foreignToken)
	if result.Code != 404 {
		t.Fatalf("cross-user ledger %d", result.Code)
	}
}

func TestSharingLedgerMemberSeatFilterUsesIdentityAndExactLegacyPeriod(t *testing.T) {
	f := newLedgerFixture(t)
	f.seat.Set("contact", "current-contact")
	if err := f.app.Save(f.seat); err != nil {
		t.Fatal(err)
	}
	matching := f.bill(t, "100", "0", "CNY", "pending")
	differentPeriod := f.bill(t, "20", "0", "CNY", "pending")
	differentPeriod.Set("periodEnd", "2099-03-01")
	if err := f.app.Save(differentPeriod); err != nil {
		t.Fatal(err)
	}
	result := serveTestRequest(t, f.app, http.MethodGet, "/api/app/sharing/accounts/"+f.account.Id+"/ledger?memberSeat="+f.seat.Id, "", f.token)
	body := result.Body.String()
	if result.Code != 200 || !strings.Contains(body, matching.Id) || !strings.Contains(body, `"memberName":"Member"`) ||
		!strings.Contains(body, `"memberContact":"current-contact"`) || strings.Contains(body, differentPeriod.Id) {
		t.Fatalf("member seat ledger %d %s", result.Code, body)
	}
}

func TestSharingLedgerRollsBackMoneyWhenAuditCannotBeStored(t *testing.T) {
	f := newLedgerFixture(t)
	bill := f.bill(t, "100", "0", "CNY", "pending")
	command := ledgerCommand(t, f, bill, "receive", "10", "atomic")
	f.app.OnRecordCreate("sharing_ledger_events").BindFunc(func(e *core.RecordEvent) error { return errors.New("audit store unavailable") })
	if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, command); err == nil {
		t.Fatal("missing audit was accepted")
	}
	saved, _ := f.app.FindRecordById("sharing_receivables", bill.Id)
	if saved.GetString("paidAmount") != "0" || saved.GetString("status") != "pending" {
		t.Fatal("money changed without audit")
	}
	count, _ := f.app.CountRecords("sharing_ledger_events", dbx.HashExp{"user": f.user.Id})
	if count != 0 {
		t.Fatal("partial audit committed")
	}
}
func TestSharingLedgerSchemaUpgradeKeepsExistingMoneyAndAudit(t *testing.T) {
	f := newLedgerFixture(t)
	bill := f.bill(t, "100", "0", "CNY", "pending")
	command := ledgerCommand(t, f, bill, "receive", "10", "upgrade")
	if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, command); err != nil {
		t.Fatal(err)
	}
	if err := ensureSchema(f.app); err != nil {
		t.Fatal(err)
	}
	saved, _ := f.app.FindRecordById("sharing_receivables", bill.Id)
	if saved.GetString("paidAmount") != "10" || saved.GetString("status") != "partial" {
		t.Fatal("upgrade changed money")
	}
	count, _ := f.app.CountRecords("sharing_ledger_events", dbx.HashExp{"user": f.user.Id})
	if count != 1 {
		t.Fatal("upgrade lost audit")
	}
	response := serveTestRequest(t, f.app, http.MethodDelete, "/api/app/subscriptions/"+f.account.GetString("subscription"), "", f.token)
	if response.Code != 200 {
		t.Fatalf("explicit subscription deletion failed: %d %s", response.Code, response.Body.String())
	}
	count, _ = f.app.CountRecords("sharing_ledger_events", dbx.HashExp{"user": f.user.Id})
	if count != 0 {
		t.Fatal("orphan audit after explicit deletion")
	}
}

func TestSharingLedgerConcurrentStaleCommandsCommitOnlyOnce(t *testing.T) {
	f := newLedgerFixture(t)
	bill := f.bill(t, "100", "0", "CNY", "pending")
	first := ledgerCommand(t, f, bill, "receive", "10", "concurrent-a")
	second := first
	second.RequestID = "ledger-request-concurrent-b"
	start := make(chan struct{})
	results := make(chan error, 2)
	var workers sync.WaitGroup
	for _, body := range []sharingLedgerCommand{first, second} {
		workers.Add(1)
		go func(command sharingLedgerCommand) {
			defer workers.Done()
			<-start
			results <- applySharingLedgerCommand(f.app, f.user.Id, bill.Id, command)
		}(body)
	}
	close(start)
	workers.Wait()
	close(results)
	successes := 0
	for err := range results {
		if err == nil {
			successes++
		}
	}
	if successes != 1 {
		t.Fatalf("concurrent stale writes committed %d times", successes)
	}
	saved, _ := f.app.FindRecordById("sharing_receivables", bill.Id)
	if saved.GetString("paidAmount") != "10" {
		t.Fatal("concurrent receipt duplicated")
	}
	count, _ := f.app.CountRecords("sharing_ledger_events", dbx.HashExp{"user": f.user.Id})
	if count != 1 {
		t.Fatal("unexpected concurrent audit entries")
	}
}

func TestSharingLedgerSummaryUsesMoneyInsteadOfStalePaidFlag(t *testing.T) {
	f := newLedgerFixture(t)
	bill := f.bill(t, "100", "100", "CNY", "paid")
	bill.Set("refundAmount", "10")
	if err := f.app.Save(bill); err != nil {
		t.Fatal(err)
	}
	_, _, _, outstanding, err := sharingAccountFinancialUnits(f.app, f.account)
	if err != nil || outstanding["CNY"] != "10" {
		t.Fatalf("refund balance hidden by stale paid flag: %#v %v", outstanding, err)
	}
	if sharingReceivableAPIFromRecord(bill).Status != "partial" {
		t.Fatal("stale paid flag was exposed as settled")
	}
	balance, err := sharingBillRemaining(bill)
	if err != nil || moneyUnitsToString(balance) != outstanding["CNY"] {
		t.Fatal("history and account balances disagree")
	}
}

func TestSharingCorrectPaidAmount(t *testing.T) {
	f := newLedgerFixture(t)
	bill := f.bill(t, "50", "50", "CNY", "paid")
	apply := func(c sharingLedgerCommand) error { return applySharingLedgerCommand(f.app, f.user.Id, bill.Id, c) }
	if apply(ledgerCommand(t, f, bill, "void", "0", "void")) == nil {
		t.Fatal("voided paid bill")
	}
	c := ledgerCommand(t, f, bill, "correct_paid", "40", "fix")
	for range 2 {
		if err := apply(c); err != nil {
			t.Fatal(err)
		}
	}
	b, err := f.app.FindRecordById("sharing_receivables", bill.Id)
	if err != nil || b.GetString("amount") != "40" || b.GetString("paidAmount") != "40" || b.GetString("status") != "paid" {
		t.Fatal("wrong corrected balance", err)
	}
	seat, err := f.app.FindRecordById("sharing_seats", f.seat.Id)
	if err != nil || seat.GetString("monthlyPrice") != "40" {
		t.Fatal("wrong seat price", err)
	}
	events, err := f.app.FindRecordsByFilter("sharing_ledger_events", "receivable={:id}", "", 0, 0, dbx.Params{"id": bill.Id})
	if err != nil || len(events) != 1 || !strings.Contains(events[0].GetString("reason"), "CNY 50 → CNY 40") {
		t.Fatal("missing correction audit", err)
	}
	if err := apply(ledgerCommand(t, f, bill, "refund", "1", "refund")); err != nil {
		t.Fatal(err)
	}
	if apply(ledgerCommand(t, f, bill, "correct_paid", "60", "blocked")) == nil {
		t.Fatal("overwrote refund")
	}
}
