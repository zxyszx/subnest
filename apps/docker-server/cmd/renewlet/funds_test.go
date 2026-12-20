package main

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestFundRenewals(t *testing.T) {
	app := newSchemaTestApp(t)
	if err := ensureSchema(app); err != nil {
		t.Fatal(err)
	}
	registerRecordHooks(app)
	user, token := createRouteTestUser(t, app, "funds")
	_, other := createRouteTestUser(t, app, "otherfunds")
	put := func(rev int, add bool, amount string, want int) {
		body := fmt.Sprintf(`{"method":"gomoney","currency":"NGN","amount":"%s","reserve":"500","revision":%d,"add":%t}`, amount, rev, add)
		res := serveTestRequest(t, app, "PUT", "/api/app/funds", body, token)
		if res.Code != want {
			t.Fatalf("expected %d: %d %s", want, res.Code, res.Body.String())
		}
	}
	put(0, false, "500", 200)
	put(1, true, "29500", 200)
	put(1, true, "29500", 409)
	res := serveTestRequest(t, app, "GET", "/api/app/funds", "", other)
	if res.Code != 200 || !strings.Contains(res.Body.String(), `"accounts":[]`) {
		t.Fatal(res.Body.String())
	}
	now := time.Now().UTC()
	today := todayDateOnly(now, "UTC")
	for i, auto := range []bool{false, true} {
		record := createRouteTestSubscription(t, app, user.Id, map[string]interface{}{
			"status": "active", "name": fmt.Sprintf("Subscription %d", i), "billingCycle": "monthly", "startDate": addDateOnly(today, -31), "nextBillingDate": addDateOnly(today, -1), "autoRenew": auto, "autoCalculateNextBillingDate": false, "price": "15000", "currency": "NGN", "paymentMethod": "gomoney", "cardLast4": fmt.Sprint(1000 + i)})
		if auto {
			if count, err := renewAutoSubscriptionsForUser(app, user.Id, "UTC", now); err != nil || count != 1 {
				t.Fatalf("%d %v", count, err)
			}
		} else {
			body := fmt.Sprintf(`{"mode":"continue","price":"14500","currency":"NGN","startDate":null,"nextBillingDate":"%s","autoCalculateNextBillingDate":false}`, addDateOnly(today, 29))
			res = serveTestRequest(t, app, "POST", "/api/app/subscriptions/"+record.Id+"/renew", body, token)
			if res.Code != 200 {
				t.Fatalf("%d %s", res.Code, res.Body.String())
			}
		}
	}
	r, err := lookupFund(app, user.Id, "gomoney", "NGN")
	if err != nil || readFund(r).Balance != 500*moneyScaleFactor || readFund(r).Revision != 4 {
		t.Fatalf("%v %v", readFund(r), err)
	}
}
