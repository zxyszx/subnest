package main

import (
	"errors"
	"fmt"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/security"
)

var errSharingDateOrder = errors.New("invalid membership date order")

// A membership identifies one occupancy, rather than the reusable physical seat.
// Bills retain their original account/seat and the member details recorded at issue.
func ensureSharingSeatMembership(app core.App, seat *core.Record) error {
	if seat.GetString("status") == "vacant" || seat.GetString("memberName") == "" {
		return nil
	}
	if seat.GetString("membershipId") != "" {
		return nil
	}
	seat.Set("membershipId", security.RandomStringWithAlphabet(24, "abcdefghijklmnopqrstuvwxyz0123456789"))
	// Only the latest bill matching the saved current period is attributable to a
	// legacy occupancy. Do not invent member names for older unlabelled bills.
	bills, err := app.FindRecordsByFilter("sharing_receivables", "user = {:user} && seat = {:seat} && membershipId = '' && periodStart = {:start} && periodEnd = {:end} && status != 'void'", "-created,-id", 1, 0,
		dbx.Params{"user": seat.GetString("user"), "seat": seat.Id, "start": seat.GetString("startDate"), "end": seat.GetString("expiresAt")})
	if err != nil {
		return err
	}
	for _, bill := range bills {
		bill.Set("membershipId", seat.GetString("membershipId"))
		if err := app.Save(bill); err != nil {
			return err
		}
	}
	return app.Save(seat)
}

func setSharingBillMemberSnapshot(bill, seat *core.Record) {
	bill.Set("membershipId", seat.GetString("membershipId"))
	bill.Set("memberName", seat.GetString("memberName"))
	bill.Set("memberContact", seat.GetString("contact"))
	bill.Set("memberContactType", seat.GetString("contactType"))
}

// Both original account history and bills of its current memberships are visible.
// Including a moved member's bill never reassigns the original revenue or debt.
func sharingLedgerScope(app core.App, userID, accountID string) (string, dbx.Expression, dbx.Params, error) {
	seats, err := app.FindAllRecords("sharing_seats", dbx.HashExp{"user": userID, "sharingAccount": accountID})
	if err != nil {
		return "", nil, nil, err
	}
	params := dbx.Params{"user": userID, "account": accountID}
	filters := []string{"sharingAccount = {:account}"}
	conditions := []dbx.Expression{dbx.HashExp{"sharingAccount": accountID}}
	for i, seat := range seats {
		id := seat.GetString("membershipId")
		if id == "" || seat.GetString("status") == "vacant" || seat.GetString("status") == "archived" {
			continue
		}
		key := fmt.Sprintf("membership%d", i)
		filters = append(filters, "membershipId = {:"+key+"}")
		params[key] = id
		conditions = append(conditions, dbx.HashExp{"membershipId": id})
	}
	return "user = {:user} && (" + strings.Join(filters, " || ") + ")", dbx.And(dbx.HashExp{"user": userID}, dbx.Or(conditions...)), params, nil
}

// Older seats only stored the latest period. Never infer an earlier date from
// a physical seat number or from a bill without a matching member snapshot.
func sharingJoinedAt(app core.App, seat *core.Record) string {
	if seat.GetString("status") == "vacant" || seat.GetString("memberName") == "" {
		return ""
	}
	if joined := seat.GetString("joinedAt"); joined != "" {
		return joined
	}
	start := seat.GetString("startDate")
	if seat.GetString("membershipId") == "" || start == "" {
		return start
	}
	bills, err := app.FindRecordsByFilter("sharing_receivables",
		"user={:user} && membershipId={:membership} && status!='void' && periodStart!='' && periodStart<{:start} && memberContact={:contact} && memberContactType={:kind} && (memberContact!='' || memberName={:name})",
		"periodStart", 1, 0, dbx.Params{"user": seat.GetString("user"), "membership": seat.GetString("membershipId"), "start": start, "contact": seat.GetString("contact"), "kind": seat.GetString("contactType"), "name": seat.GetString("memberName")})
	if err == nil && len(bills) > 0 {
		return bills[0].GetString("periodStart")
	}
	return start
}

// A reconstructed date is a candidate until an operator checks the history.
func sharingJoinDatePending(seat *core.Record) bool {
	return memberOccupied(seat) && (seat.GetString("joinedAt") == "" || seat.GetBool("joinDatePending"))
}
