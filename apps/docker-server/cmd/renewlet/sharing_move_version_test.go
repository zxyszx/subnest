package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

func sharingMoveBodyForTest(t *testing.T, app core.App, sourceID, targetID string) string {
	t.Helper()
	source, err := app.FindRecordById("sharing_seats", sourceID)
	if err != nil {
		t.Fatal(err)
	}
	target, err := app.FindRecordById("sharing_seats", targetID)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(sharingSeatMoveRequest{TargetSeatID: targetID, ExpectedSourceVersion: sharingSeatVersion(source), ExpectedTargetVersion: sharingSeatVersion(target)})
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}
func occupiedMoveFixture(t *testing.T) (ledgerFixture, *core.Record) {
	t.Helper()
	f := newLedgerFixture(t)
	f.account.Set("capacity", 2)
	if err := f.app.Save(f.account); err != nil {
		t.Fatal(err)
	}
	target := saveInboxTestRecord(t, f.app, "sharing_seats", map[string]interface{}{"user": f.user.Id, "sharingAccount": f.account.Id, "seatNumber": 2, "memberName": "Other member", "monthlyPrice": "50", "currency": "CNY", "billingMonths": 1, "startDate": "2099-01-01", "expiresAt": "2099-02-01", "status": "active"})
	return f, target
}
func TestSeatMoveHTTPReplayAndMissingVersionsDoNotSwapMembersBack(t *testing.T) {
	f, target := occupiedMoveFixture(t)
	body := sharingMoveBodyForTest(t, f.app, f.seat.Id, target.Id)
	first := serveTestRequest(t, f.app, http.MethodPost, "/api/app/sharing/seats/"+f.seat.Id+"/move", body, f.token)
	if first.Code != http.StatusOK {
		t.Fatal(first.Body.String())
	}
	repeated := serveTestRequest(t, f.app, http.MethodPost, "/api/app/sharing/seats/"+f.seat.Id+"/move", body, f.token)
	if repeated.Code != http.StatusConflict {
		t.Fatalf("replay status %d: %s", repeated.Code, repeated.Body.String())
	}
	source, _ := f.app.FindRecordById("sharing_seats", f.seat.Id)
	savedTarget, _ := f.app.FindRecordById("sharing_seats", target.Id)
	if source.GetString("memberName") != "Other member" || savedTarget.GetString("memberName") != "Member" {
		t.Fatal("replayed request reversed successful swap")
	}
	missing := serveTestRequest(t, f.app, http.MethodPost, "/api/app/sharing/seats/"+f.seat.Id+"/move", `{"targetSeatId":"`+target.Id+`"}`, f.token)
	if missing.Code != http.StatusBadRequest {
		t.Fatal("unversioned move accepted")
	}
	// An intentional move back is valid only after reading the new state.
	fresh := serveTestRequest(t, f.app, http.MethodPost, "/api/app/sharing/seats/"+f.seat.Id+"/move", sharingMoveBodyForTest(t, f.app, f.seat.Id, target.Id), f.token)
	if fresh.Code != http.StatusOK {
		t.Fatal(fresh.Body.String())
	}
	replayAfterReturn := serveTestRequest(t, f.app, http.MethodPost, "/api/app/sharing/seats/"+f.seat.Id+"/move", body, f.token)
	if replayAfterReturn.Code != http.StatusConflict {
		t.Fatal("old request became valid after an intentional swap back")
	}

}
func TestSeatMoveConcurrentStaleCommandsOnlySwapOnce(t *testing.T) {
	f, target := occupiedMoveFixture(t)
	sourceVersion, targetVersion := sharingSeatVersion(f.seat), sharingSeatVersion(target)
	results := make(chan error, 2)
	var start sync.WaitGroup
	start.Add(1)
	for i := 0; i < 2; i++ {
		go func() {
			start.Wait()
			results <- moveSharingSeatAtVersions(f.app, f.user.Id, f.seat.Id, target.Id, sourceVersion, targetVersion)
		}()
	}
	start.Done()
	success, conflicts := 0, 0
	for i := 0; i < 2; i++ {
		err := <-results
		if err == nil {
			success++
		} else if errors.Is(err, errSharingSeatConflict) {
			conflicts++
		} else {
			t.Fatal(err)
		}
	}
	if success != 1 || conflicts != 1 {
		t.Fatalf("success %d conflicts %d", success, conflicts)
	}
	source, _ := f.app.FindRecordById("sharing_seats", f.seat.Id)
	if source.GetString("memberName") != "Other member" {
		t.Fatal("concurrent move reversed swap")
	}
}
func TestSeatMoveRejectsChangedTargetAndRevalidatesPlatformInTransaction(t *testing.T) {
	f, target := occupiedMoveFixture(t)
	body := sharingMoveBodyForTest(t, f.app, f.seat.Id, target.Id)
	target.Set("contact", "changed-contact")
	if err := f.app.Save(target); err != nil {
		t.Fatal(err)
	}
	stale := serveTestRequest(t, f.app, http.MethodPost, "/api/app/sharing/seats/"+f.seat.Id+"/move", body, f.token)
	if stale.Code != http.StatusConflict {
		t.Fatal("changed target member accepted")
	}
	sub := createRouteTestSubscription(t, f.app, f.user.Id, map[string]interface{}{"name": "Different platform", "platformName": "Other"})
	account := saveInboxTestRecord(t, f.app, "sharing_accounts", map[string]interface{}{"user": f.user.Id, "subscription": sub.Id, "name": "Other", "accountNumber": 1, "loginAccount": "other@example.test", "monthlyCost": "1", "currency": "CNY", "nextBillingDate": "2099-01-01", "capacity": 1, "status": "active"})
	target.Set("sharingAccount", account.Id)
	if err := f.app.Save(target); err != nil {
		t.Fatal(err)
	}
	if err := moveSharingSeatAtVersions(f.app, f.user.Id, f.seat.Id, target.Id, sharingSeatVersion(f.seat), sharingSeatVersion(target)); err == nil {
		t.Fatal("transaction accepted different platforms")
	}
}
