package main

import (
	"github.com/pocketbase/pocketbase/core"
	"testing"
)

// Long-lived accounts must not silently truncate their ledger at 500 entries.
func TestSharingTotalsIncludeMoreThanFiveHundredReceivables(t *testing.T) {
	app := newSchemaTestApp(t)
	if err := ensureSchema(app); err != nil {
		t.Fatal(err)
	}
	user, _ := createRouteTestUser(t, app, "ledger-scale-owner")
	subscription := createRouteTestSubscription(t, app, user.Id, map[string]interface{}{"name": "Scale", "currency": "CNY"})
	collection, _ := app.FindCollectionByNameOrId("sharing_accounts")
	account := core.NewRecord(collection)
	for key, value := range map[string]interface{}{"user": user.Id, "subscription": subscription.Id, "name": "Scale", "accountNumber": 1, "loginAccount": "scale@example.test", "monthlyCost": "1", "currency": "CNY", "nextBillingDate": "2099-01-01", "capacity": 1, "status": "active"} {
		account.Set(key, value)
	}
	if err := app.Save(account); err != nil {
		t.Fatal(err)
	}
	seats, _ := app.FindCollectionByNameOrId("sharing_seats")
	seat := core.NewRecord(seats)
	for key, value := range map[string]interface{}{"user": user.Id, "sharingAccount": account.Id, "seatNumber": 1, "memberName": "Member", "monthlyPrice": "1", "currency": "CNY", "billingMonths": 1, "startDate": "2099-01-01", "expiresAt": "2099-02-01", "status": "active"} {
		seat.Set(key, value)
	}
	if err := app.Save(seat); err != nil {
		t.Fatal(err)
	}
	bills, _ := app.FindCollectionByNameOrId("sharing_receivables")
	if err := app.RunInTransaction(func(tx core.App) error {
		for i := 0; i < 501; i++ {
			bill := core.NewRecord(bills)
			for key, value := range map[string]interface{}{"user": user.Id, "sharingAccount": account.Id, "seat": seat.Id, "periodStart": "2099-01-01", "periodEnd": "2099-02-01", "dueDate": "2099-01-01", "amount": "1", "paidAmount": "0", "feeAmount": "0", "refundAmount": "0", "currency": "CNY", "status": "pending"} {
				bill.Set(key, value)
			}
			if err := tx.Save(bill); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	_, _, outstanding, _, err := sharingAccountFinancialUnits(app, account)
	if err != nil || moneyUnitsToString(outstanding) != "501" {
		t.Fatalf("outstanding truncated: %d, %v", outstanding, err)
	}
	totals, err := sharingAccountTotalsAPI(app, account, sharingAccountResponse{Currency: "CNY"})
	if err != nil || totals.ContractedRevenue != "501" {
		t.Fatalf("contracted truncated: %#v, %v", totals, err)
	}
}
