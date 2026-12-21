package main

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

var errSharingLedgerConflict = errors.New("账单已变更，请刷新后重新核对")

func ensureSharingLedgerCollection(app core.App, users *core.Collection) error {
	bills, err := app.FindCollectionByNameOrId("sharing_receivables")
	if err != nil {
		return err
	}
	return ensureCollection(app, "sharing_ledger_events", func(c *core.Collection) error {
		closeNativeRecordRules(c)
		fields := []core.Field{userRelation(users), sharingRelation("receivable", bills, true),
			&core.TextField{Name: "requestId", Required: true, Max: 128},
			&core.SelectField{Name: "action", Required: true, Values: []string{"receive", "refund", "fee", "void", "opening", "correct_amount", "correct_paid"}},
			sharingMoneyField("amount", true), &core.TextField{Name: "reason", Required: true, Max: 1000},
			&core.TextField{Name: "replacementId", Max: 128}, &core.TextField{Name: "commandHash", Required: true, Max: 64},
		}
		for _, field := range fields {
			if err := upsertField(c, field); err != nil {
				return err
			}
		}
		if err := ensureAutodates(c); err != nil {
			return err
		}
		c.AddIndex("idx_sharing_ledger_user_request", true, "user, requestId", "")
		c.AddIndex("idx_sharing_ledger_user_bill", false, "user, receivable, created, id", "")
		return nil
	})
}

type sharingLedgerCommand struct {
	RequestID       string `json:"requestId"`
	ExpectedVersion string `json:"expectedVersion"`
	Action          string `json:"action"`
	Amount          string `json:"amount"`
	Reason          string `json:"reason"`
	ReplacementID   string `json:"replacementId"`
}

type sharingLedgerEvent struct {
	Restored      bool   `json:"restored"`
	ID            string `json:"id"`
	ReceivableID  string `json:"receivableId"`
	RequestID     string `json:"requestId"`
	Action        string `json:"action"`
	Amount        string `json:"amount"`
	Reason        string `json:"reason"`
	ReplacementID string `json:"replacementId"`
	CreatedAt     string `json:"createdAt"`
}

type sharingLedgerBill struct {
	sharingReceivableResponse
	AccountName     string               `json:"accountName"`
	AccountID       string               `json:"accountId"`
	MemberName      *string              `json:"memberName"`
	MemberContact   *string              `json:"memberContact"`
	MembershipID    string               `json:"membershipId"`
	SeatID          string               `json:"seatId"`
	SeatNumber      *int                 `json:"seatNumber"`
	FeeAmount       string               `json:"feeAmount"`
	RefundAmount    string               `json:"refundAmount"`
	RemainingAmount string               `json:"remainingAmount"`
	Version         string               `json:"version"`
	Events          []sharingLedgerEvent `json:"events"`
}

func sharingBillVersion(bill *core.Record) string {
	values := []string{bill.Id}
	for _, field := range []string{"user", "sharingAccount", "seat", "membershipId", "memberName", "memberContact", "periodStart", "periodEnd", "dueDate", "amount", "paidAmount", "feeAmount", "refundAmount", "currency", "status", "paidAt", "updated"} {
		values = append(values, bill.GetString(field))
	}
	raw, _ := json.Marshal(values)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func sharingBillBalances(bill *core.Record) (amount, paid, fee, refund int64, err error) {
	values := []*int64{&amount, &paid, &fee, &refund}
	for i, field := range []string{"amount", "paidAmount", "feeAmount", "refundAmount"} {
		*values[i], err = moneyUnits(moneyForRecord(bill.GetString(field)))
		if err != nil {
			return
		}
	}
	return
}

func sharingBillRemaining(bill *core.Record) (int64, error) {
	if bill.GetString("status") == "void" || bill.GetString("status") == "waived" {
		return 0, nil
	}
	amount, paid, fee, refund, err := sharingBillBalances(bill)
	if err != nil {
		return 0, err
	}
	remaining := amount + fee - paid + refund
	if remaining < 0 {
		remaining = 0
	}
	return remaining, nil
}

func handleSharingLedgerList(app core.App, e *core.RequestEvent) error {
	account, err := findOwnedSharingAccount(app, e.Auth.Id, e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("SHARING_ACCOUNT_NOT_FOUND", nil)
	}
	page := 1
	if raw := e.Request.URL.Query().Get("page"); raw != "" {
		page, err = strconv.Atoi(raw)
		if err != nil || page < 1 || page > 1000000 {
			return e.BadRequestError("账单页码无效", nil)
		}
	}
	filter, condition, params, err := sharingLedgerScope(app, e.Auth.Id, account.Id)
	if err != nil {
		return e.InternalServerError("读取成员账单失败", err)
	}
	if billID := e.Request.URL.Query().Get("billId"); billID != "" {
		filter += " && id = {:billId}"
		params["billId"] = billID
		condition = dbx.And(condition, dbx.HashExp{"id": billID})
	}
	query := e.Request.URL.Query()
	if seatID := query.Get("memberSeat"); seatID != "" {
		seat, err := app.FindFirstRecordByFilter("sharing_seats", "id = {:id} && user = {:user} && sharingAccount = {:account}", dbx.Params{"id": seatID, "user": e.Auth.Id, "account": account.Id})
		if err != nil || seat.GetString("memberName") == "" {
			return e.NotFoundError("SHARING_SEAT_NOT_FOUND", nil)
		}
		params["memberSeat"] = seat.Id
		params["memberStart"] = seat.GetString("startDate")
		params["memberEnd"] = seat.GetString("expiresAt")
		legacyFilter := "(membershipId = '' && memberName = '' && memberContact = '' && seat = {:memberSeat} && periodStart = {:memberStart} && periodEnd = {:memberEnd})"
		legacyCondition := dbx.HashExp{"membershipId": "", "memberName": "", "memberContact": "", "seat": seat.Id, "periodStart": params["memberStart"], "periodEnd": params["memberEnd"]}
		if membership := seat.GetString("membershipId"); membership != "" {
			params["memberMembership"] = membership
			filter += " && (membershipId = {:memberMembership} || " + legacyFilter + ")"
			condition = dbx.And(condition, dbx.Or(dbx.HashExp{"membershipId": membership}, legacyCondition))
		} else {
			filter += " && " + legacyFilter
			condition = dbx.And(condition, legacyCondition)
		}
	}
	if member := strings.TrimSpace(query.Get("member")); member != "" {
		if len(member) > 320 {
			return e.BadRequestError("成员筛选过长", nil)
		}
		filter += " && (memberName ~ {:member} || memberContact ~ {:member})"
		params["member"] = member
		condition = dbx.And(condition, dbx.Or(dbx.Like("memberName", member), dbx.Like("memberContact", member)))
	}
	if period := query.Get("period"); period != "" {
		if !isValidDateOnly(period) {
			return e.BadRequestError("账期筛选无效", nil)
		}
		filter += " && periodStart = {:period}"
		params["period"] = period
		condition = dbx.And(condition, dbx.HashExp{"periodStart": period})
	}
	if status := query.Get("status"); status != "" {
		switch status {
		case "pending", "partial", "paid", "overdue", "waived", "void":
		default:
			return e.BadRequestError("账单状态无效", nil)
		}
		filter += " && status = {:status}"
		params["status"] = status
		condition = dbx.And(condition, dbx.HashExp{"status": status})
	}
	total, err := app.CountRecords("sharing_receivables", condition)
	if err != nil {
		return e.InternalServerError("读取账单失败", err)
	}
	rows, err := app.FindRecordsByFilter("sharing_receivables", filter, "-periodStart,-created,-id", 50, (page-1)*50, params)
	if err != nil {
		return e.InternalServerError("读取账单失败", err)
	}
	seatIDs, accountIDs := []interface{}{}, []interface{}{}
	for _, bill := range rows {
		seatIDs = append(seatIDs, bill.GetString("seat"))
		accountIDs = append(accountIDs, bill.GetString("sharingAccount"))
	}
	accountNames := map[string]string{}
	if len(accountIDs) > 0 {
		billingAccounts, err := app.FindAllRecords("sharing_accounts", dbx.HashExp{"user": e.Auth.Id}, dbx.In("id", accountIDs...))
		if err != nil {
			return e.InternalServerError("读取原账号失败", err)
		}
		for _, billingAccount := range billingAccounts {
			accountNames[billingAccount.Id] = billingAccount.GetString("name") + " · " + billingAccount.GetString("loginAccount")
		}
	}
	seats := []*core.Record{}
	if len(seatIDs) > 0 {
		seats, err = app.FindAllRecords("sharing_seats", dbx.HashExp{"user": e.Auth.Id}, dbx.In("id", seatIDs...))
	}
	if err != nil {
		return e.InternalServerError("读取车位失败", err)
	}
	numbers := map[string]int{}
	seatByID := map[string]*core.Record{}
	for _, seat := range seats {
		numbers[seat.Id] = seat.GetInt("seatNumber")
		seatByID[seat.Id] = seat
	}
	activeMembers := map[string]*core.Record{}
	members, err := app.FindAllRecords("sharing_seats", dbx.HashExp{"user": e.Auth.Id, "sharingAccount": account.Id})
	if err != nil {
		return e.InternalServerError("读取成员失败", err)
	}
	for _, seat := range members {
		if membership := seat.GetString("membershipId"); membership != "" && seat.GetString("memberName") != "" {
			activeMembers[membership] = seat
		}
	}
	ids := make([]interface{}, 0, len(rows))
	for _, bill := range rows {
		ids = append(ids, bill.Id)
	}
	events := map[string][]sharingLedgerEvent{}
	if len(ids) > 0 {
		records, err := app.FindAllRecords("sharing_ledger_events", dbx.HashExp{"user": e.Auth.Id}, dbx.In("receivable", ids...))
		if err != nil {
			return e.InternalServerError("读取账务记录失败", err)
		}
		sort.Slice(records, func(i, j int) bool {
			left, right := sharingCreatedAt(records[i]), sharingCreatedAt(records[j])
			if left == right {
				return records[i].Id < records[j].Id
			}
			return left < right
		})
		for _, event := range records {
			id := event.GetString("receivable")
			events[id] = append(events[id], sharingLedgerEvent{ID: event.Id, ReceivableID: id, RequestID: event.GetString("requestId"), Action: event.GetString("action"), Amount: moneyForRecord(event.GetString("amount")), Reason: event.GetString("reason"), ReplacementID: event.GetString("replacementId"), CreatedAt: sharingCreatedAt(event), Restored: event.GetString("sourceCreatedAt") != ""})
		}
	}
	bills := make([]sharingLedgerBill, 0, len(rows))
	for _, bill := range rows {
		remaining, err := sharingBillRemaining(bill)
		if err != nil {
			return e.InternalServerError("账单金额无效", err)
		}
		var number *int
		if value, ok := numbers[bill.GetString("seat")]; ok {
			v := value
			number = &v
		}
		history := events[bill.Id]
		if history == nil {
			history = []sharingLedgerEvent{}
		}
		name, contact := sharingLedgerMemberDetails(bill, seatByID[bill.GetString("seat")], activeMembers[bill.GetString("membershipId")])
		bills = append(bills, sharingLedgerBill{sharingReceivableResponse: sharingReceivableAPIFromRecord(bill), AccountName: accountNames[bill.GetString("sharingAccount")], AccountID: bill.GetString("sharingAccount"), MemberName: optionalSharingString(name), MemberContact: optionalSharingString(contact), MembershipID: bill.GetString("membershipId"), SeatID: bill.GetString("seat"), SeatNumber: number, FeeAmount: moneyForRecord(bill.GetString("feeAmount")), RefundAmount: moneyForRecord(bill.GetString("refundAmount")), RemainingAmount: moneyUnitsToString(remaining), Version: sharingBillVersion(bill), Events: history})
	}
	return apiSuccessJSON(e, http.StatusOK, map[string]interface{}{"bills": bills, "page": page, "total": total})
}

func sharingLedgerMemberDetails(bill, originalSeat, membershipSeat *core.Record) (name, contact string) {
	name, contact = bill.GetString("memberName"), bill.GetString("memberContact")
	if membershipSeat != nil {
		if name == "" {
			name = membershipSeat.GetString("memberName")
		}
		if contact == "" {
			contact = membershipSeat.GetString("contact")
		}
	} else if name == "" && contact == "" && bill.GetString("membershipId") == "" && originalSeat != nil &&
		originalSeat.GetString("sharingAccount") == bill.GetString("sharingAccount") &&
		originalSeat.GetString("startDate") == bill.GetString("periodStart") &&
		originalSeat.GetString("expiresAt") == bill.GetString("periodEnd") {
		name, contact = originalSeat.GetString("memberName"), originalSeat.GetString("contact")
	}
	return
}

func normalizeSharingLedgerCommand(body *sharingLedgerCommand) error {
	body.Reason = strings.TrimSpace(body.Reason)
	if len(body.RequestID) < 16 || len(body.RequestID) > 128 || len(body.ExpectedVersion) != 64 || len([]rune(body.Reason)) < 2 || len([]rune(body.Reason)) > 1000 || len(body.ReplacementID) > 128 {
		return errors.New("请填写有效操作原因并刷新账单")
	}
	units, err := moneyUnits(body.Amount)
	if err != nil {
		return err
	}
	switch body.Action {
	case "receive", "refund", "fee":
		if units <= 0 || body.ReplacementID != "" {
			return errors.New("金额必须大于0，替代账单仅用于作废")
		}
	case "void":
		if units != 0 {
			return errors.New("作废不能登记收款")
		}
	case "correct_amount", "correct_paid":
		if body.ReplacementID != "" {
			return errors.New("替代账单仅用于作废")
		}
	default:
		return errors.New("不支持的账务操作")
	}
	body.Amount = moneyUnitsToString(units)
	return nil
}

func applySharingLedgerCommand(app core.App, userID, billID string, body sharingLedgerCommand) error {
	if err := normalizeSharingLedgerCommand(&body); err != nil {
		return err
	}
	raw, _ := json.Marshal(body)
	sum := sha256.Sum256(raw)
	commandHash := hex.EncodeToString(sum[:])
	return app.RunInTransaction(func(tx core.App) error {
		previous, err := tx.FindFirstRecordByFilter("sharing_ledger_events", "user = {:user} && requestId = {:request}", dbx.Params{"user": userID, "request": body.RequestID})
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if previous != nil {
			if previous.GetString("receivable") != billID || previous.GetString("commandHash") != commandHash {
				return errSharingLedgerConflict
			}
			return nil
		}
		bill, err := tx.FindRecordById("sharing_receivables", billID)
		if err != nil || bill.GetString("user") != userID {
			return errors.New("账单不存在")
		}
		if sharingBillVersion(bill) != body.ExpectedVersion {
			return errSharingLedgerConflict
		}
		if bill.GetString("status") == "void" || bill.GetString("status") == "waived" {
			return errors.New("已作废或减免的账单不能登记资金")
		}
		amount, paid, fee, refund, err := sharingBillBalances(bill)
		if err != nil {
			return err
		}
		units, _ := moneyUnits(body.Amount)
		auditReason := body.Reason
		switch body.Action {
		case "receive":
			if units > amount+fee-paid+refund || paid > maxMoneyUnits-units {
				return errors.New("收款金额超过待收余额")
			}
			paid += units
			bill.Set("paidAt", time.Now().UTC().Format(time.RFC3339Nano))
		case "refund":
			if units > paid-refund {
				return errors.New("退款金额超过可退实收")
			}
			refund += units
		case "fee":
			if fee > maxMoneyUnits-units || amount > maxMoneyUnits-fee-units {
				return errors.New("费用超出金额上限")
			}
			fee += units
		case "correct_amount", "correct_paid":
			if body.Action == "correct_paid" {
				if bill.GetString("status") != "paid" || paid != amount || paid == 0 || units == 0 || fee != 0 || refund != 0 {
					return errors.New("仅限无退款、无附加费且已全额收款的账单同步更正")
				}
				paid = units
			}
			if units == amount || units > maxMoneyUnits-fee || units+fee < paid-refund {
				return errors.New("更正后的应收总额必须涵盖净实收，且金额必须有变化")
			}
			auditReason = fmt.Sprintf("%s %s → %s %s · %s", bill.GetString("currency"), moneyUnitsToString(amount), bill.GetString("currency"), body.Amount, body.Reason)
			if len([]rune(auditReason)) > 1000 {
				return errors.New("更正原因过长")
			}
			amount = units
			bill.Set("amount", body.Amount)
			if err := syncCorrectedSeatPrice(tx, bill, units); err != nil {
				return err
			}
		case "void":
			if paid != 0 || refund != 0 || fee != 0 {
				return errors.New("有资金或费用记录的账单不能直接作废")
			}
			if body.ReplacementID != "" {
				replacement, err := tx.FindRecordById("sharing_receivables", body.ReplacementID)
				if err != nil || replacement.Id == bill.Id || replacement.GetString("user") != userID || replacement.GetString("sharingAccount") != bill.GetString("sharingAccount") || replacement.GetString("seat") != bill.GetString("seat") || replacement.GetString("membershipId") != bill.GetString("membershipId") || replacement.GetString("currency") != bill.GetString("currency") || replacement.GetString("status") == "void" {
					return errors.New("替代账单必须属于相同成员任期、账号、车位和币种")
				}
			}
		}
		bill.Set("paidAmount", moneyUnitsToString(paid))
		bill.Set("feeAmount", moneyUnitsToString(fee))
		bill.Set("refundAmount", moneyUnitsToString(refund))
		if body.Action == "void" {
			bill.Set("status", "void")
		} else if paid-refund >= amount+fee {
			bill.Set("status", "paid")
		} else if paid > refund {
			bill.Set("status", "partial")
		} else {
			bill.Set("status", "pending")
		}
		if err := tx.Save(bill); err != nil {
			return err
		}
		collection, err := tx.FindCollectionByNameOrId("sharing_ledger_events")
		if err != nil {
			return err
		}
		event := core.NewRecord(collection)
		for key, value := range map[string]interface{}{"user": userID, "receivable": billID, "requestId": body.RequestID, "action": body.Action, "amount": body.Amount, "reason": auditReason, "replacementId": body.ReplacementID, "commandHash": commandHash} {
			event.Set(key, value)
		}
		return tx.Save(event)
	})
}

func handleSharingLedgerCommand(app core.App, e *core.RequestEvent) error {
	bill, err := app.FindRecordById("sharing_receivables", e.Request.PathValue("id"))
	if err != nil || bill.GetString("user") != e.Auth.Id {
		return e.NotFoundError("SHARING_RECEIVABLE_NOT_FOUND", nil)
	}
	body, err := decodeStrictJSON[sharingLedgerCommand](e.Request, requestLocale(e.Request))
	if err != nil {
		return e.BadRequestError("账务请求无效", err)
	}
	if err := applySharingLedgerCommand(app, e.Auth.Id, bill.Id, body); err != nil {
		if errors.Is(err, errSharingLedgerConflict) {
			return apiErrorJSON(e, http.StatusConflict, "SHARING_LEDGER_CONFLICT", err.Error(), nil)
		}
		return e.BadRequestError(fmt.Sprintf("账务操作未完成：%s", err.Error()), nil)
	}
	return apiEmptySuccessJSON(e, http.StatusOK)
}

// New bills record their opening balances. Existing historical bills retain their
// legacy balances without fabricating an original payment date or operator.
func recordSharingOpeningEvent(app core.App, userID string, bill *core.Record) error {
	collection, err := app.FindCollectionByNameOrId("sharing_ledger_events")
	if err != nil {
		return err
	}
	event := core.NewRecord(collection)
	for key, value := range map[string]interface{}{"user": userID, "receivable": bill.Id, "requestId": "opening-" + bill.Id, "action": "opening", "amount": bill.GetString("paidAmount"), "reason": "账单建立时的实收余额", "commandHash": sharingBillVersion(bill)} {
		event.Set(key, value)
	}
	return app.Save(event)
}

// Match the live membership even after a seat move. Never reprice a later period.
func syncCorrectedSeatPrice(tx core.App, bill *core.Record, units int64) error {
	match := dbx.HashExp{"user": bill.GetString("user")}
	if id := bill.GetString("membershipId"); id != "" {
		match["membershipId"] = id
	} else {
		match["id"] = bill.GetString("seat")
	}
	seats, err := tx.FindAllRecords("sharing_seats", match)
	if err != nil || len(seats) == 0 {
		return err
	}
	if len(seats) != 1 {
		return errSharingLedgerConflict
	}
	seat := seats[0]
	if seat.GetString("status") == "vacant" || seat.GetString("currency") != bill.GetString("currency") || seat.GetString("membershipId") != bill.GetString("membershipId") {
		return nil
	}
	view, err := sharingSeatAPIFromRecord(tx, seat)
	if err != nil {
		return err
	}
	if view.CurrentReceivable == nil || view.CurrentReceivable.ID != bill.Id {
		return nil
	}
	seat.Set("monthlyPrice", moneyUnitsToString(roundMoneyUnits(units, int64(max(1, seat.GetInt("billingMonths"))))))
	return tx.Save(seat)
}
