package main

import (
	"fmt"
	"net/http"
	"testing"
)

func TestSharingAccountsPaginationDoesNotDropBeyondFiveHundred(t *testing.T) {
	f := newLedgerFixture(t)
	for i := 2; i <= 501; i++ {
		saveInboxTestRecord(t, f.app, "sharing_accounts", map[string]interface{}{"user": f.user.Id, "subscription": f.account.GetString("subscription"), "name": fmt.Sprintf("Account %d", i), "accountNumber": i, "loginAccount": "pagination@example.test", "monthlyCost": "1", "currency": "CNY", "nextBillingDate": "2099-01-01", "capacity": 1, "status": "active"})
	}
	seen := map[string]bool{}
	for page, size := range map[int]int{1: 500, 2: 1, 3: 0} {
		response := serveTestRequest(t, f.app, http.MethodGet, fmt.Sprintf("/api/app/sharing/accounts?page=%d", page), "", f.token)
		if response.Code != http.StatusOK {
			t.Fatalf("page %d: %s", page, response.Body.String())
		}
		data := decodeAPISuccessDataForTest[sharingAccountsResponse](t, response.Body.Bytes())
		if data.Total != 501 || data.Page != page || len(data.Accounts) != size {
			t.Fatalf("page %d size %d total %d", page, len(data.Accounts), data.Total)
		}
		for _, account := range data.Accounts {
			if seen[account.ID] {
				t.Fatal("account repeated between pages")
			}
			seen[account.ID] = true
		}
	}
	if len(seen) != 501 {
		t.Fatal("accounts missing")
	}
	for _, page := range []string{"0", "-1", "abc", "1000001"} {
		response := serveTestRequest(t, f.app, http.MethodGet, "/api/app/sharing/accounts?page="+page, "", f.token)
		if response.Code != http.StatusBadRequest {
			t.Fatalf("invalid page %s status %d", page, response.Code)
		}
	}
}
