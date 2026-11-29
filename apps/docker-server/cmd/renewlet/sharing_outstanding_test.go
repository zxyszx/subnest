package main

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

func TestSharingMetadataPreservesHistoricalMoneyFacts(t *testing.T) {
	app := newSchemaTestApp(t)
	if err := ensureSchema(app); err != nil {
		t.Fatal(err)
	}
	user, _ := createRouteTestUser(t, app, "outstanding-owner")
	subscription := createRouteTestSubscription(t, app, user.Id, map[string]interface{}{"name": "Netflix", "currency": "NGN"})
	accounts, _ := app.FindCollectionByNameOrId("sharing_accounts")
	account := core.NewRecord(accounts)
	for key, value := range map[string]interface{}{"user": user.Id, "subscription": subscription.Id, "name": "Test", "accountNumber": 1, "loginAccount": "test@example.test", "monthlyCost": "8500", "currency": "NGN", "nextBillingDate": "2099-01-01", "capacity": 5, "status": "active"} {
		account.Set(key, value)
	}
	if err := app.Save(account); err != nil {
		t.Fatal(err)
	}
	seats, _ := app.FindCollectionByNameOrId("sharing_seats")
	seat := core.NewRecord(seats)
	for key, value := range map[string]interface{}{"user": user.Id, "sharingAccount": account.Id, "seatNumber": 1, "memberName": "Member", "monthlyPrice": "15", "currency": "CNY", "billingMonths": 1, "startDate": "2099-01-01", "expiresAt": "2099-02-01", "status": "active"} {
		seat.Set(key, value)
	}
	if err := app.Save(seat); err != nil {
		t.Fatal(err)
	}
	bills, _ := app.FindCollectionByNameOrId("sharing_receivables")
	addBill := func(start, end, amount, paid, status string) *core.Record {
		bill := core.NewRecord(bills)
		for key, value := range map[string]interface{}{"user": user.Id, "sharingAccount": account.Id, "seat": seat.Id, "periodStart": start, "periodEnd": end, "dueDate": start, "amount": amount, "paidAmount": paid, "feeAmount": "0", "refundAmount": "0", "currency": "CNY", "status": status} {
			bill.Set(key, value)
		}
		if err := app.Save(bill); err != nil {
			t.Fatal(err)
		}
		return bill
	}
	for _, status := range []string{"partial", "overdue", "waived", "paid", "void"} {
		bill := addBill("2099-01-01", "2099-02-01", "15", "5", status)
		bill.Set("feeAmount", "1")
		bill.Set("refundAmount", "2")
		bill.Set("paidAt", "2026-10-10T00:00:00Z")
		if err := app.Save(bill); err != nil {
			t.Fatal(err)
		}
		paymentStatus := "pending"
		if sharingReceivableAPIFromRecord(bill).Status == "paid" {
			paymentStatus = "paid"
		}
		err := upsertSharingReceivable(app, user.Id, seat, sharingSeatUpdateRequest{MonthlyPrice: "15", BillingAmount: "15.00", BillingMonths: 1, Currency: "CNY", StartDate: "2099-01-01", ExpiresAt: "2099-02-01", PaymentStatus: paymentStatus})
		if err != nil {
			t.Fatal(err)
		}
		saved, err := app.FindRecordById("sharing_receivables", bill.Id)
		if err != nil {
			t.Fatal(err)
		}
		for key, want := range map[string]string{"status": status, "paidAmount": "5", "feeAmount": "1", "refundAmount": "2", "paidAt": "2026-10-10T00:00:00Z"} {
			if got := saved.GetString(key); got != want {
				t.Fatalf("metadata save changed %s: %s != %s", key, got, want)
			}
		}
		if err := app.Delete(bill); err != nil {
			t.Fatal(err)
		}
	}
}
