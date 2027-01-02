package main

import (
	"fmt"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

// Orders share IDs and balances with receivables. Events are loaded only on demand.
type sharingOrder struct {
	sharingReceivableResponse
	Plan            string `json:"plan"`
	MemberKey       string `json:"memberKey"`
	UpdatedAt       string `json:"updatedAt"`
	AccountID       string `json:"accountId"`
	SeatNumber      int    `json:"seatNumber"`
	MemberName      string `json:"memberName"`
	MemberContact   string `json:"memberContact"`
	Kind            string `json:"kind"`
	CreatedAt       string `json:"createdAt"`
	RefundAmount    string `json:"refundAmount"`
	RemainingAmount string `json:"remainingAmount"`
}

func handleSharingOrders(app core.App, e *core.RequestEvent) error {
	e.Response.Header().Set("Cache-Control", "no-store")
	owner := dbx.HashExp{"user": e.Auth.Id}
	bills, err := app.FindAllRecords("sharing_receivables", owner)
	if err != nil {
		return e.InternalServerError("读取订单失败", err)
	}
	seats, err := app.FindAllRecords("sharing_seats", owner)
	if err != nil {
		return e.InternalServerError("读取车位失败", err)
	}
	accounts, err := app.FindAllRecords("sharing_accounts", owner)
	if err != nil {
		return err
	}
	subs, err := app.FindAllRecords("subscriptions", owner)
	if err != nil {
		return err
	}
	names, plans := map[string]string{}, map[string]string{}
	for _, sub := range subs {
		names[sub.Id] = sub.GetString("name")
	}
	for _, a := range accounts {
		name := names[a.GetString("subscription")]
		if name == "" {
			name = a.GetString("name")
		}
		plans[a.Id] = fmt.Sprintf("%s #%d", name, a.GetInt("accountNumber"))
	}
	requested := map[string]bool{}
	for _, key := range e.Request.URL.Query()["user_id"] {
		requested[key] = true
	}
	byID, members := map[string]*core.Record{}, map[string]*core.Record{}
	for _, s := range seats {
		byID[s.Id] = s
		if key := s.GetString("membershipId"); key != "" {
			members[key] = s
		}
	}
	bindings, err := app.FindAllRecords("sharing_bindings", owner)
	if err != nil {
		return err
	}
	profiles := map[string]string{}
	for _, binding := range bindings {
		mid := binding.GetString("membership")
		if seat := members[mid]; seat != nil && matchesMemberSeat(binding, seat) {
			profiles[mid] = binding.GetString("profile")
		}
	}
	orders := make([]sharingOrder, 0, len(bills))
	for _, b := range bills {
		mid := b.GetString("membershipId")
		key := b.GetString("orderProfile")
		if key == "" && mid != "" {
			key = orderMemberKey(b, profiles[mid])
		}
		if len(requested) > 0 && (key == "" || !requested[key]) {
			continue
		}
		seat := byID[b.GetString("seat")]
		name, contact := sharingLedgerMemberDetails(b, seat, members[mid])
		remaining, err := sharingBillRemaining(b)
		if err != nil {
			return e.InternalServerError("订单金额无效", err)
		}
		order := sharingOrder{
			sharingReceivableResponse: sharingReceivableAPIFromRecord(b),
			AccountID:                 b.GetString("sharingAccount"),
			Plan:                      plans[b.GetString("sharingAccount")],
			Kind:                      b.GetString("orderKind"),
			CreatedAt:                 sharingCreatedAt(b),
			UpdatedAt:                 b.GetDateTime("updated").Time().UTC().Format(time.RFC3339Nano),
			MemberKey:                 key,
			MemberName:                name,
			MemberContact:             contact,
			RefundAmount:              moneyForRecord(b.GetString("refundAmount")),
			RemainingAmount:           moneyUnitsToString(remaining),
		}
		if seat != nil {
			order.SeatNumber = seat.GetInt("seatNumber")
		}
		orders = append(orders, order)
	}
	return apiSuccessJSON(e, 200, map[string]any{"orders": orders})
}

// URLs contain opaque directory IDs only, never a contact or a reusable seat number.
func orderMemberKey(record *core.Record, profile string) string {
	if profile != "" {
		return profile
	}
	if mid := record.GetString("membershipId"); mid != "" {
		return "m-" + tokenHash(mid)
	}
	return ""
}

// A vacated seat can be reassigned. Keep its orders attached to the former profile.
func retainOrderOwner(tx core.App, binding *core.Record) error {
	mid := binding.GetString("membership")
	if mid == "" {
		return nil
	}
	bills, err := tx.FindAllRecords("sharing_receivables", dbx.HashExp{"user": binding.GetString("user"), "membershipId": mid, "orderProfile": ""})
	if err != nil {
		return err
	}
	for _, bill := range bills {
		bill.Set("orderProfile", binding.GetString("profile"))
		if err := tx.Save(bill); err != nil {
			return err
		}
	}
	return nil
}
