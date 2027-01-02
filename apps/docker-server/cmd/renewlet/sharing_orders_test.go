package main

import "testing"

func TestSharingOrderHistory(t *testing.T) {
	f := newLedgerFixture(t)
	body := membershipBody("Alice")
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, body); err != nil {
		t.Fatal(err)
	}
	body.Renewal = true
	body.StartDate, body.ExpiresAt = body.ExpiresAt, "2099-03-01"
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, body); err != nil {
		t.Fatal(err)
	}
	list := func(token string, filter string) []sharingOrder {
		res := serveTestRequest(t, f.app, "GET", "/api/app/sharing/orders"+filter, "", token)
		if res.Code != 200 {
			t.Fatal(res.Body.String())
		}
		return decodeAPISuccessDataForTest[struct {
			Orders []sharingOrder `json:"orders"`
		}](t, res.Body.Bytes()).Orders
	}
	orders := list(f.token, "")
	if len(orders) != 2 {
		t.Fatal(orders)
	}
	kinds := map[string]bool{}
	for _, o := range orders {
		if o.MemberName != "Alice" || o.AccountID != f.account.Id || o.CreatedAt == "" || o.Status != "paid" || o.SeatNumber != 1 {
			t.Fatal(o)
		}
		kinds[o.Kind] = true
	}
	if !kinds["new"] || !kinds["renew"] {
		t.Fatal(kinds)
	}
	key := orders[0].MemberKey
	if key == "" || len(list(f.token, "?user_id="+key)) != 2 || len(list(f.token, "?user_id=wrong")) != 0 {
		t.Fatal("member filter mismatch")
	}
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, sharingSeatUpdateRequest{Status: "vacant"}); err != nil {
		t.Fatal(err)
	}
	if err := saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, membershipBody("Bob")); err != nil {
		t.Fatal(err)
	}
	original := list(f.token, "?user_id="+key)
	if len(original) != 2 || original[0].MemberName != "Alice" || original[1].MemberName != "Alice" {
		t.Fatal("reassignment mixed member orders", original)
	}
	_, other := createRouteTestUser(t, f.app, "other-order-owner")
	if len(list(other, "")) != 0 {
		t.Fatal("orders leaked across owners")
	}
}
