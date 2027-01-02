package main

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/security"
)

type sharingReceivableResponse struct {
	ID          string  `json:"id"`
	PeriodStart string  `json:"periodStart"`
	PeriodEnd   string  `json:"periodEnd"`
	DueDate     string  `json:"dueDate"`
	Amount      string  `json:"amount"`
	PaidAmount  string  `json:"paidAmount"`
	Currency    string  `json:"currency"`
	Status      string  `json:"status"`
	PaidAt      *string `json:"paidAt"`
}

type sharingSeatResponse struct {
	JoinDatePending   bool                       `json:"joinDatePending,omitempty"`
	JoinedAt          string                     `json:"joinedAt,omitempty"`
	AccessStart       string                     `json:"accessStart,omitempty"`
	LeaveAtExpiry     bool                       `json:"leaveAtExpiry"`
	Version           string                     `json:"version"`
	ID                string                     `json:"id"`
	SeatNumber        int                        `json:"seatNumber"`
	MemberName        *string                    `json:"memberName"`
	Contact           *string                    `json:"contact"`
	ContactType       *string                    `json:"contactType"`
	MonthlyPrice      *string                    `json:"monthlyPrice"`
	Currency          *string                    `json:"currency"`
	BillingMonths     *int                       `json:"billingMonths"`
	StartDate         *string                    `json:"startDate"`
	ExpiresAt         *string                    `json:"expiresAt"`
	Status            string                     `json:"status"`
	Notes             *string                    `json:"notes"`
	CurrentReceivable *sharingReceivableResponse `json:"currentReceivable"`
}

type sharingAccountTotalsResponse struct {
	ContractedRevenueByCurrency map[string]string `json:"contractedRevenueByCurrency"`
	CollectedRevenueByCurrency  map[string]string `json:"collectedRevenueByCurrency"`
	MonthlyRevenue              string            `json:"monthlyRevenue"`
	ContractedRevenue           string            `json:"contractedRevenue"`
	CollectedRevenue            string            `json:"collectedRevenue"`
	OutstandingAmount           string            `json:"outstandingAmount"`
	MonthlyProfit               float64           `json:"monthlyProfit"`
}

type sharingAccountDetailPayload struct {
	Account sharingAccountResponse       `json:"account"`
	Seats   []sharingSeatResponse        `json:"seats"`
	Totals  sharingAccountTotalsResponse `json:"totals"`
}

type sharingSeatUpdateRequest struct {
	LeaveAtExpiry       *bool  `json:"leaveAtExpiry"`
	ExpectedVersion     string `json:"expectedVersion"`
	RestoreAccess       bool   `json:"restoreAccess"`
	CorrectJoinedAt     string `json:"correctJoinedAt"`
	CorrectBill         string `json:"correctBill"`
	MemberName          string `json:"memberName"`
	Contact             string `json:"contact"`
	ContactType         string `json:"contactType"`
	MonthlyPrice        string `json:"monthlyPrice"`
	BillingAmount       string `json:"billingAmount"`
	Currency            string `json:"currency"`
	BillingMonths       int    `json:"billingMonths"`
	StartDate           string `json:"startDate"`
	ExpiresAt           string `json:"expiresAt"`
	Status              string `json:"status"`
	PaymentStatus       string `json:"paymentStatus"`
	Renewal             bool   `json:"renewal"`
	ReceivedAmount      string `json:"receivedAmount"`
	ExistingBillVersion string `json:"existingBillVersion"`
	ReceiptRequestID    string `json:"receiptRequestId"`
	Notes               string `json:"notes"`
}

type sharingSeatMoveRequest struct {
	TargetSeatID          string `json:"targetSeatId"`
	ExpectedSourceVersion string `json:"expectedSourceVersion"`
	ExpectedTargetVersion string `json:"expectedTargetVersion"`
}

func handleSharingAccountDetail(app core.App, e *core.RequestEvent) error {
	account, err := findOwnedSharingAccount(app, e.Auth.Id, e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("SHARING_ACCOUNT_NOT_FOUND", err)
	}
	payload, err := sharingAccountDetailAPI(app, account)
	if err != nil {
		return e.InternalServerError(serverText(requestLocale(e.Request), "common.internalError"), err)
	}
	return apiSuccessJSON(e, http.StatusOK, payload)
}

func handleSharingSeatUpdate(app core.App, e *core.RequestEvent) error {
	locale := requestLocale(e.Request)
	seat, err := findOwnedSharingSeat(app, e.Auth.Id, e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("SHARING_SEAT_NOT_FOUND", err)
	}
	var body sharingSeatUpdateRequest
	body, err = decodeStrictJSON[sharingSeatUpdateRequest](e.Request, locale)
	if err != nil {
		return e.BadRequestError(validationErrorMessage(locale, "common.invalidRequestBody", err), err)
	}
	if err := normalizeSharingSeatUpdateRequest(&body); err != nil {
		return e.BadRequestError(validationErrorMessage(locale, "common.invalidRequestBody", err), err)
	}
	account, err := findOwnedSharingAccount(app, e.Auth.Id, seat.GetString("sharingAccount"))
	if err != nil {
		return e.NotFoundError("SHARING_ACCOUNT_NOT_FOUND", err)
	}
	if err := saveSharingSeatAndReceivable(app, e.Auth.Id, seat, body); err != nil {
		var overlap *sharingPeriodOverlap
		if errors.As(err, &overlap) {
			return apiErrorJSON(e, http.StatusConflict, overlap.Error(), overlap.Error(), overlap)
		}
		if errors.Is(err, errSharingDateOrder) {
			return apiErrorJSON(e, http.StatusConflict, "SHARING_DATE_ORDER", "SHARING_DATE_ORDER", nil)
		}
		if errors.Is(err, errSharingSeatConflict) {
			return apiErrorJSON(e, http.StatusConflict, "SHARING_SEAT_CONFLICT", "SHARING_SEAT_CONFLICT", nil)
		}
		var conflict *sharingSeatBillConflict
		if errors.Is(err, errMemberConflict) {
			return apiErrorJSON(e, http.StatusConflict, "SHARING_MEMBER_CONFLICT", "SHARING_MEMBER_CONFLICT", nil)
		}
		if body.Renewal && errors.As(err, &conflict) {
			return apiErrorJSON(e, http.StatusConflict, "SHARING_SEAT_BILL_CONFLICT", conflict.Error(), conflict.Bills)
		}
		return e.BadRequestError(validationErrorMessage(locale, "common.invalidRequestBody", err), err)
	}
	if err := ensureMemberInboxLink(app, e.Auth.Id, seat.Id); err != nil {
		app.Logger().Warn("member verification link setup failed", "seatId", seat.Id)
	}
	payload, err := sharingAccountDetailAPI(app, account)
	if err != nil {
		return e.InternalServerError(serverText(locale, "common.internalError"), err)
	}
	return apiSuccessJSON(e, http.StatusOK, payload)
}

func handleSharingSeatMove(app core.App, e *core.RequestEvent) error {
	locale := requestLocale(e.Request)
	source, err := findOwnedSharingSeat(app, e.Auth.Id, e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("SHARING_SEAT_NOT_FOUND", err)
	}
	body, err := decodeStrictJSON[sharingSeatMoveRequest](e.Request, locale)
	if err != nil || strings.TrimSpace(body.TargetSeatID) == "" || body.TargetSeatID == source.Id || len(body.ExpectedSourceVersion) != 64 || len(body.ExpectedTargetVersion) != 64 {
		return e.BadRequestError(validationErrorMessage(locale, "common.invalidRequestBody", err), err)
	}
	target, err := findOwnedSharingSeat(app, e.Auth.Id, body.TargetSeatID)
	if err != nil {
		return e.NotFoundError("SHARING_TARGET_SEAT_NOT_FOUND", err)
	}
	if sharingSeatVersion(source) != body.ExpectedSourceVersion || sharingSeatVersion(target) != body.ExpectedTargetVersion {
		return apiErrorJSON(e, http.StatusConflict, "SHARING_SEAT_CONFLICT", errSharingSeatConflict.Error(), nil)
	}
	sourceAccount, err := findOwnedSharingAccount(app, e.Auth.Id, source.GetString("sharingAccount"))
	if err != nil {
		return e.NotFoundError("SHARING_ACCOUNT_NOT_FOUND", err)
	}
	targetAccount, err := findOwnedSharingAccount(app, e.Auth.Id, target.GetString("sharingAccount"))
	if err != nil {
		return e.NotFoundError("SHARING_ACCOUNT_NOT_FOUND", err)
	}
	sourceSubscription, err := app.FindRecordById("subscriptions", sourceAccount.GetString("subscription"))
	if err != nil || sourceSubscription.GetString("user") != e.Auth.Id {
		return e.NotFoundError("SUBSCRIPTION_NOT_FOUND", err)
	}
	targetSubscription, err := app.FindRecordById("subscriptions", targetAccount.GetString("subscription"))
	if err != nil || targetSubscription.GetString("user") != e.Auth.Id {
		return e.NotFoundError("SUBSCRIPTION_NOT_FOUND", err)
	}
	sourcePlatform := strings.TrimSpace(sourceSubscription.GetString("platformName"))
	if sourcePlatform == "" {
		sourcePlatform = strings.TrimSpace(sourceSubscription.GetString("name"))
	}
	targetPlatform := strings.TrimSpace(targetSubscription.GetString("platformName"))
	if targetPlatform == "" {
		targetPlatform = strings.TrimSpace(targetSubscription.GetString("name"))
	}
	if !strings.EqualFold(sourcePlatform, targetPlatform) || source.GetString("status") == "vacant" || source.GetString("status") == "archived" || source.GetString("memberName") == "" || target.GetString("status") == "archived" || target.GetString("status") != "vacant" && target.GetString("memberName") == "" {
		return e.BadRequestError("SHARING_SEAT_MOVE_NOT_ALLOWED", nil)
	}
	if err := moveSharingSeatAtVersions(app, e.Auth.Id, source.Id, target.Id, body.ExpectedSourceVersion, body.ExpectedTargetVersion); err != nil {
		if errors.Is(err, errSharingSeatConflict) {
			return apiErrorJSON(e, http.StatusConflict, "SHARING_SEAT_CONFLICT", err.Error(), nil)
		}
		return e.BadRequestError("SHARING_SEAT_MOVE_FAILED", err)
	}
	payload, err := sharingAccountDetailAPI(app, targetAccount)
	if err != nil {
		return e.InternalServerError(serverText(locale, "common.internalError"), err)
	}
	return apiSuccessJSON(e, http.StatusOK, payload)
}

func moveSharingSeat(app core.App, userID, sourceID, targetID string) error {
	return moveSharingSeatAtVersions(app, userID, sourceID, targetID, "", "")
}

func moveSharingSeatAtVersions(app core.App, userID, sourceID, targetID, sourceVersion, targetVersion string) error {
	return app.RunInTransaction(func(txApp core.App) error {
		source, err := txApp.FindRecordById("sharing_seats", sourceID)
		if err != nil || source.GetString("user") != userID {
			return errors.New("source sharing seat is unavailable")
		}
		target, err := txApp.FindRecordById("sharing_seats", targetID)
		if err != nil || target.GetString("user") != userID {
			return errors.New("target sharing seat is unavailable")
		}
		if source.Id == target.Id {
			return errors.New("source and target seats must differ")
		}
		if sourceVersion != "" && (sharingSeatVersion(source) != sourceVersion || sharingSeatVersion(target) != targetVersion) {
			return errSharingSeatConflict
		}
		if source.GetString("status") == "vacant" || source.GetString("status") == "archived" || source.GetString("memberName") == "" || target.GetString("status") == "archived" || target.GetString("status") != "vacant" && target.GetString("memberName") == "" {
			return errors.New("sharing seat is unavailable")
		}
		sourcePlatform, err := sharingMovePlatform(txApp, userID, source)
		if err != nil {
			return err
		}
		targetPlatform, err := sharingMovePlatform(txApp, userID, target)
		if err != nil {
			return err
		}
		if !strings.EqualFold(sourcePlatform, targetPlatform) {
			return errors.New("sharing platforms differ")
		}
		if err := ensureSharingSeatMembership(txApp, source); err != nil {
			return err
		}
		if err := ensureSharingSeatMembership(txApp, target); err != nil {
			return err
		}
		fields := []string{"membershipId", "memberName", "contact", "contactType", "monthlyPrice", "currency", "billingMonths", "joinDatePending", "accessUntil", "joinedAt", "startDate", "expiresAt", "leaveAtExpiry", "status", "notes"}
		sourceValues := make(map[string]interface{}, len(fields))
		targetValues := make(map[string]interface{}, len(fields))
		for _, field := range fields {
			sourceValues[field] = source.Get(field)
			targetValues[field] = target.Get(field)
		}
		for _, field := range fields {
			target.Set(field, sourceValues[field])
			source.Set(field, targetValues[field])
		}
		// A new revision prevents an old request becoming valid again even if
		// the same members later swap back within the timestamp's precision.
		source.Set("moveRevision", security.RandomStringWithAlphabet(24, "abcdefghijklmnopqrstuvwxyz0123456789"))
		target.Set("moveRevision", security.RandomStringWithAlphabet(24, "abcdefghijklmnopqrstuvwxyz0123456789"))
		for _, seatID := range []string{sourceID, targetID} {
			if err := revokeInboxSeatLinks(txApp, userID, seatID); err != nil {
				return err
			}
		}
		if err := txApp.Save(target); err != nil {
			return err
		}
		// Financial history stays on the account and seat where it was issued.
		// Current charge lookup follows membershipId, including paid bills.
		return txApp.Save(source)
	})
}

func findOwnedSharingAccount(app core.App, userID, accountID string) (*core.Record, error) {
	return app.FindFirstRecordByFilter(
		"sharing_accounts",
		"id = {:id} && user = {:user}",
		dbx.Params{"id": strings.TrimSpace(accountID), "user": userID},
	)
}

func findOwnedSharingSeat(app core.App, userID, seatID string) (*core.Record, error) {
	return app.FindFirstRecordByFilter(
		"sharing_seats",
		"id = {:id} && user = {:user}",
		dbx.Params{"id": strings.TrimSpace(seatID), "user": userID},
	)
}

func normalizeSharingSeatUpdateRequest(body *sharingSeatUpdateRequest) error {
	if body.CorrectJoinedAt != "" || body.RestoreAccess {
		return validateJoinCorrection(*body)
	}
	body.MemberName = strings.TrimSpace(body.MemberName)
	body.Contact = strings.TrimSpace(body.Contact)
	body.ContactType = strings.TrimSpace(body.ContactType)
	body.MonthlyPrice = strings.TrimSpace(body.MonthlyPrice)
	body.BillingAmount = strings.TrimSpace(body.BillingAmount)
	body.Currency = strings.ToUpper(strings.TrimSpace(body.Currency))
	body.StartDate = strings.TrimSpace(body.StartDate)
	body.ExpiresAt = strings.TrimSpace(body.ExpiresAt)
	body.Status = strings.TrimSpace(body.Status)
	body.PaymentStatus = strings.TrimSpace(body.PaymentStatus)
	body.Notes = strings.TrimSpace(body.Notes)
	if len(body.MemberName) > 120 || len(body.Contact) > 320 || len(body.Notes) > sharingNotesMaxLength {
		return errors.New("sharing seat text is too long")
	}
	if body.ContactType != "" && body.ContactType != "wechat" && body.ContactType != "telegram" && body.ContactType != "ns" && body.ContactType != "xianyu" && body.ContactType != "email" && body.ContactType != "phone" && body.ContactType != "other" {
		return errors.New("invalid sharing contact type")
	}
	if body.Status != "vacant" && body.Status != "active" && body.Status != "paused" && body.Status != "archived" {
		return errors.New("invalid sharing seat status")
	}
	if body.PaymentStatus != "pending" && body.PaymentStatus != "paid" {
		return errors.New("invalid sharing payment status")
	}
	if body.ExistingBillVersion != "" && (!body.Renewal || len(body.ExistingBillVersion) != 64 || body.Status == "vacant") {
		return errors.New("invalid renewal bill version")
	}
	if body.Status == "vacant" {
		return nil
	}
	if body.MemberName == "" || !validSharingMoney(body.MonthlyPrice) || !sharingCurrencyPattern.MatchString(body.Currency) || body.BillingMonths < 1 || body.BillingMonths > 120 {
		return errors.New("invalid sharing seat billing")
	}
	if !isValidDateOnly(body.StartDate) || !isValidDateOnly(body.ExpiresAt) || body.ExpiresAt < body.StartDate {
		return errors.New("invalid sharing seat dates")
	}
	priceUnits, err := moneyUnits(body.MonthlyPrice)
	if err != nil || priceUnits > maxMoneyUnits/int64(body.BillingMonths) {
		return errors.New("sharing receivable amount is too large")
	}
	if body.BillingAmount != "" {
		billingUnits, billingErr := moneyUnits(body.BillingAmount)
		if billingErr != nil || billingUnits > maxMoneyUnits {
			return errors.New("invalid sharing billing amount")
		}
		body.BillingAmount = moneyUnitsToString(billingUnits)
		body.MonthlyPrice = moneyUnitsToString(roundMoneyUnits(billingUnits, int64(body.BillingMonths)))
	}
	if body.ReceivedAmount != "" {
		received, err := moneyUnits(body.ReceivedAmount)
		if err != nil {
			return err
		}
		body.ReceivedAmount = moneyUnitsToString(received)
		if body.ExistingBillVersion != "" {
			if received == 0 || len(body.ReceiptRequestID) < 16 || len(body.ReceiptRequestID) > 128 {
				return errors.New("invalid renewal receipt")
			}
		} else {
			charge := priceUnits * int64(body.BillingMonths)
			if body.BillingAmount != "" {
				charge, _ = moneyUnits(body.BillingAmount)
			}
			if received > charge {
				return errors.New("receipt exceeds bill amount")
			}
		}
	}
	return nil
}

func roundMoneyUnits(units, denominator int64) int64 {
	quotient := units / denominator
	if units%denominator*2 >= denominator {
		return quotient + 1
	}
	return quotient
}

func saveSharingSeatAndReceivable(app core.App, userID string, original *core.Record, body sharingSeatUpdateRequest) error {
	return app.RunInTransaction(func(txApp core.App) error {
		seat, err := txApp.FindRecordById("sharing_seats", original.Id)
		if err != nil || seat.GetString("user") != userID {
			return errors.New("sharing seat not found")
		}
		if body.ExpectedVersion != "" && sharingSeatVersion(seat) != body.ExpectedVersion {
			return errSharingSeatConflict
		}
		if body.CorrectJoinedAt != "" {
			if !memberOccupied(seat) || body.ExpectedVersion == "" || !isValidDateOnly(body.CorrectJoinedAt) || body.CorrectJoinedAt > seat.GetString("startDate") {
				return errSharingSeatConflict
			}
			return correctMemberJoin(txApp, seat, body)
		}
		seat.Set("joinDatePending", sharingJoinDatePending(seat) && body.Status != "vacant")
		if err := ensureSharingSeatMembership(txApp, seat); err != nil {
			return err
		}
		// Freeze the original date before a correction can change the first bill.
		joinedAt := sharingJoinedAt(txApp, seat)
		if joinedAt == "" || (seat.GetString("joinedAt") == "" && body.CorrectBill == "" && !body.Renewal && body.StartDate < joinedAt) {
			joinedAt = body.StartDate
		}
		if body.Status != "vacant" && memberOccupied(seat) {
			if (body.StartDate != seat.GetString("startDate") && body.StartDate < joinedAt) ||
				(body.Renewal && body.ExpiresAt < seat.GetString("expiresAt")) {
				return errSharingDateOrder
			}
		}
		if err := preserveEarlyAccess(txApp, seat, body); err != nil {
			return err
		}
		if body.CorrectBill != "" {
			if body.ExpectedVersion == "" || body.Renewal || body.Status == "vacant" || body.ReceivedAmount != "" {
				return errSharingSeatConflict
			}
			previous, err := findSharingPeriodBills(txApp, seat, seat.GetString("startDate"), seat.GetString("expiresAt"))
			if err != nil || len(previous) != 1 || previous[0].Id != body.CorrectBill {
				return errSharingSeatConflict
			}
			bill := previous[0]
			if err := checkSharingPeriod(txApp, seat, body, bill.Id); err != nil {
				return err
			}
			if bill.GetString("dueDate") == bill.GetString("periodStart") {
				bill.Set("dueDate", body.StartDate)
			}
			bill.Set("periodStart", body.StartDate)
			bill.Set("periodEnd", body.ExpiresAt)
			if err := txApp.Save(bill); err != nil {
				return err
			}
		}
		newOccupant := !memberOccupied(seat) || seat.GetString("contact") != body.Contact || seat.GetString("contactType") != body.ContactType
		if m := seat.GetString("membershipId"); m != "" {
			rows, err := txApp.FindAllRecords("sharing_bindings", dbx.HashExp{"user": userID, "membership": m})
			if err != nil {
				return err
			}
			for _, r := range rows {
				if r.GetString("identityHash") != memberIdentity(seat) {
					continue
				}
				if body.Status == "vacant" || body.Status == "archived" || newOccupant {
					if err := releaseMemberBinding(txApp, r, seat); err != nil {
						return err
					}
					continue
				}
				r.Set("lastEnd", body.ExpiresAt)
				if err := txApp.Save(r); err != nil {
					return err
				}
			}
		}
		identityChanged := seat.GetString("memberName") != body.MemberName || seat.GetString("contact") != body.Contact || seat.GetString("contactType") != body.ContactType
		if body.Status == "vacant" || body.Status == "archived" || identityChanged {
			if err := revokeInboxSeatLinks(txApp, userID, seat.Id); err != nil {
				return err
			}
		}
		// Non-renewal does not suspend access or release the seat.
		leave := seat.GetBool("leaveAtExpiry")
		if newOccupant {
			leave = false
		}
		if body.LeaveAtExpiry != nil {
			leave = *body.LeaveAtExpiry
		}
		seat.Set("leaveAtExpiry", leave && body.Status == "active" && !body.Renewal)
		seat.Set("status", body.Status)
		if body.Status == "vacant" {
			for _, field := range []string{"membershipId", "memberName", "contact", "contactType", "monthlyPrice", "currency", "accessUntil", "joinedAt", "startDate", "expiresAt", "notes"} {
				seat.Set(field, "")
			}
			seat.Set("billingMonths", nil)
			return txApp.Save(seat)
		}
		seat.Set("memberName", body.MemberName)
		seat.Set("contact", body.Contact)
		seat.Set("contactType", body.ContactType)
		seat.Set("monthlyPrice", body.MonthlyPrice)
		seat.Set("currency", body.Currency)
		seat.Set("billingMonths", body.BillingMonths)
		seat.Set("joinedAt", joinedAt)
		seat.Set("startDate", body.StartDate)
		seat.Set("expiresAt", body.ExpiresAt)
		seat.Set("notes", body.Notes)
		if seat.GetString("membershipId") == "" {
			seat.Set("membershipId", security.RandomStringWithAlphabet(24, "abcdefghijklmnopqrstuvwxyz0123456789"))
		}
		if err := txApp.Save(seat); err != nil {
			return err
		}
		if newOccupant && (body.Status == "active" || body.Status == "paused") {
			if err := enrollNewMember(txApp, seat); err != nil {
				return err
			}
		}
		if err := upsertSharingReceivable(txApp, userID, seat, body); err != nil {
			return err
		}
		return nil
	})
}

type sharingRenewalBill struct {
	sharingReceivableResponse
	RemainingAmount string `json:"remainingAmount"`
	Version         string `json:"version"`
}

type sharingSeatBillConflict struct {
	Bills []sharingRenewalBill
}

func (conflict *sharingSeatBillConflict) Error() string {
	return "已有账单的金额、币种和收款请在历史账单管理中处理；更正账单需保留作废原因"
}

func sharingRenewalBills(rows []*core.Record) []sharingRenewalBill {
	bills := make([]sharingRenewalBill, 0, len(rows))
	for _, row := range rows {
		remaining, _ := sharingBillRemaining(row)
		bills = append(bills, sharingRenewalBill{sharingReceivableAPIFromRecord(row), moneyUnitsToString(remaining), sharingBillVersion(row)})
	}
	return bills
}

func handleSharingRenewalBills(app core.App, e *core.RequestEvent) error {
	seat, err := findOwnedSharingSeat(app, e.Auth.Id, e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("SHARING_SEAT_NOT_FOUND", err)
	}
	query := e.Request.URL.Query()
	start, end := query.Get("start"), query.Get("end")
	if !isValidDateOnly(start) || !isValidDateOnly(end) || end < start {
		return e.BadRequestError("invalid sharing seat dates", nil)
	}
	rows, err := findSharingPeriodBills(app, seat, start, end)
	if err != nil {
		return e.InternalServerError("读取账单失败", err)
	}
	return apiSuccessJSON(e, http.StatusOK, map[string]any{"bills": sharingRenewalBills(rows)})
}

func findSharingPeriodBills(app core.App, seat *core.Record, start, end string) ([]*core.Record, error) {
	filter := "user = {:user} && membershipId = {:membership} && periodStart = {:start} && periodEnd = {:end} && status != 'void'"
	if seat.GetString("membershipId") == "" {
		if seat.GetString("memberName") == "" || seat.GetString("startDate") != start || seat.GetString("expiresAt") != end {
			return nil, nil
		}
		filter += " && seat = {:seat}"
	}
	return app.FindRecordsByFilter(
		"sharing_receivables",
		filter,
		"-created,-id",
		2,
		0,
		dbx.Params{"user": seat.GetString("user"), "seat": seat.Id, "membership": seat.GetString("membershipId"), "start": start, "end": end},
	)
}

func upsertSharingReceivable(app core.App, userID string, seat *core.Record, body sharingSeatUpdateRequest) error {
	rows, err := findSharingPeriodBills(app, seat, body.StartDate, body.ExpiresAt)
	if err != nil {
		return err
	}
	conflict := &sharingSeatBillConflict{Bills: sharingRenewalBills(rows)}
	if body.ExistingBillVersion != "" && len(rows) != 1 {
		return conflict
	}
	var receivable *core.Record
	if len(rows) > 0 {
		receivable = rows[0]
	} else {
		if body.Renewal {
			if err := checkSharingPeriod(app, seat, body, ""); err != nil {
				return err
			}
		}
		collection, collectionErr := app.FindCollectionByNameOrId("sharing_receivables")
		if collectionErr != nil {
			return collectionErr
		}
		receivable = core.NewRecord(collection)
		receivable.Set("user", userID)
		receivable.Set("sharingAccount", seat.GetString("sharingAccount"))
		receivable.Set("seat", seat.Id)
	}
	priceUnits, err := moneyUnits(body.MonthlyPrice)
	if err != nil {
		return err
	}
	amount := moneyUnitsToString(priceUnits * int64(body.BillingMonths))
	if body.BillingAmount != "" {
		amount = body.BillingAmount
	}
	// A metadata save echoes the binary payment selector. Preserve the original
	// ledger (including partial/overdue/waived states) when its terms did not change.
	if len(rows) > 0 {
		if body.Renewal && len(rows) > 1 {
			return conflict
		}
		storedAmount, parseErr := moneyUnits(moneyForRecord(receivable.GetString("amount")))
		requestedAmount, requestedErr := moneyUnits(amount)
		status := sharingReceivableAPIFromRecord(receivable).Status
		if parseErr == nil && requestedErr == nil && storedAmount == requestedAmount && receivable.GetString("currency") == body.Currency {
			if body.ExistingBillVersion != "" {
				if body.ReceivedAmount == "" {
					if sharingBillVersion(receivable) == body.ExistingBillVersion {
						return nil
					}
					return conflict
				}
				err := applySharingLedgerCommand(app, userID, receivable.Id, sharingLedgerCommand{
					RequestID: body.ReceiptRequestID, ExpectedVersion: body.ExistingBillVersion,
					Action: "receive", Amount: body.ReceivedAmount, Reason: "续费登记收款",
				})
				if errors.Is(err, errSharingLedgerConflict) {
					return conflict
				}
				return err
			}
			if body.ReceivedAmount != "" {
				_, paid, fee, refund, balanceErr := sharingBillBalances(receivable)
				received, _ := moneyUnits(body.ReceivedAmount)
				if balanceErr == nil && paid == received && fee == 0 && refund == 0 {
					return nil
				}
				return conflict
			}
			if (status == "paid") == (body.PaymentStatus == "paid") {
				return nil
			}
			if body.Renewal && body.PaymentStatus == "paid" && (status == "pending" || status == "overdue" || status == "partial") {
				_, paid, fee, refund, balanceErr := sharingBillBalances(receivable)
				if balanceErr == nil && fee == 0 && refund == 0 && paid < storedAmount {
					return applySharingLedgerCommand(app, userID, receivable.Id, sharingLedgerCommand{
						RequestID:       security.RandomStringWithAlphabet(24, "abcdefghijklmnopqrstuvwxyz0123456789"),
						ExpectedVersion: sharingBillVersion(receivable),
						Action:          "receive",
						Amount:          moneyUnitsToString(storedAmount - paid),
						Reason:          "续费确认已收",
					})
				}
			}
		}
		return conflict
	}

	setSharingBillMemberSnapshot(receivable, seat)
	receivable.Set("orderKind", map[bool]string{true: "renew", false: "new"}[body.Renewal])
	receivable.Set("periodStart", body.StartDate)
	receivable.Set("periodEnd", body.ExpiresAt)
	receivable.Set("dueDate", body.StartDate)
	receivable.Set("amount", amount)
	receivable.Set("feeAmount", "0")
	receivable.Set("refundAmount", "0")
	receivable.Set("currency", body.Currency)
	received := body.ReceivedAmount
	if received == "" {
		received = "0"
		if body.PaymentStatus == "paid" {
			received = amount
		}
	}
	receivable.Set("paidAmount", received)
	if received == amount && (received != "0" || body.PaymentStatus == "paid") {
		receivable.Set("status", "paid")
	} else if received != "0" {
		receivable.Set("status", "partial")
	} else {
		receivable.Set("status", "pending")
	}
	if received != "0" || body.PaymentStatus == "paid" {
		receivable.Set("paidAt", time.Now().UTC().Format(time.RFC3339Nano))
	} else {
		receivable.Set("paidAt", "")
	}
	if err := app.Save(receivable); err != nil {
		return err
	}
	return recordSharingOpeningEvent(app, userID, receivable)
}

func sharingAccountDetailAPI(app core.App, record *core.Record) (sharingAccountDetailPayload, error) {
	account, err := sharingAccountAPIFromRecord(app, record)
	if err != nil {
		return sharingAccountDetailPayload{}, err
	}
	rows, err := app.FindRecordsByFilter(
		"sharing_seats",
		"user = {:user} && sharingAccount = {:account} && seatNumber <= {:capacity}",
		"seatNumber",
		100,
		0,
		dbx.Params{"user": record.GetString("user"), "account": record.Id, "capacity": account.Capacity},
	)
	if err != nil {
		return sharingAccountDetailPayload{}, err
	}
	today := todayDateOnly(time.Now(), schedulerSettingsForUser(app, record.GetString("user")).Timezone)
	seats := make([]sharingSeatResponse, 0, len(rows))
	for _, row := range rows {
		seat, seatErr := sharingSeatAPIFromRecord(app, row)
		if seatErr != nil {
			return sharingAccountDetailPayload{}, seatErr
		}
		seat.AccessStart = memberAccessStart(app, row, today)
		seats = append(seats, seat)
	}
	totals, err := sharingAccountTotalsAPI(app, record, account)
	if err != nil {
		return sharingAccountDetailPayload{}, err
	}
	return sharingAccountDetailPayload{Account: account, Seats: seats, Totals: totals}, nil
}

func sharingSeatAPIFromRecord(app core.App, record *core.Record) (sharingSeatResponse, error) {
	// The current charge belongs to the seat's saved period, not the furthest
	// historical end date (which can remain after a period is corrected).
	filter := "user = {:user} && membershipId = {:membership} && periodStart = {:start} && periodEnd = {:end} && status != 'void'"
	params := dbx.Params{"user": record.GetString("user"), "membership": record.GetString("membershipId"), "start": record.GetString("startDate"), "end": record.GetString("expiresAt")}
	if record.GetString("membershipId") == "" {
		filter = "user = {:user} && seat = {:seat} && membershipId = '' && periodStart = {:start} && periodEnd = {:end} && status != 'void'"
		params["seat"] = record.Id
	}
	receivables, err := app.FindRecordsByFilter("sharing_receivables", filter, "-created,-id", 1, 0, params)
	if err != nil {
		return sharingSeatResponse{}, err
	}
	var current *sharingReceivableResponse
	if len(receivables) > 0 {
		value := sharingReceivableAPIFromRecord(receivables[0])
		current = &value
	}
	var billingMonths *int
	if value := record.GetInt("billingMonths"); value > 0 {
		billingMonths = &value
	}
	return sharingSeatResponse{
		Version: sharingSeatVersion(record), ID: record.Id, SeatNumber: record.GetInt("seatNumber"), MemberName: optionalSharingString(record.GetString("memberName")),
		Contact: optionalSharingString(record.GetString("contact")), ContactType: optionalSharingString(record.GetString("contactType")),
		MonthlyPrice: optionalSharingString(record.GetString("monthlyPrice")), Currency: optionalSharingString(record.GetString("currency")), BillingMonths: billingMonths,
		JoinedAt: sharingJoinedAt(app, record), JoinDatePending: sharingJoinDatePending(record),
		LeaveAtExpiry: record.GetBool("leaveAtExpiry"), StartDate: optionalSharingString(record.GetString("startDate")), ExpiresAt: optionalSharingString(record.GetString("expiresAt")), Status: record.GetString("status"),
		Notes: optionalSharingString(record.GetString("notes")), CurrentReceivable: current,
	}, nil
}

func sharingReceivableAPIFromRecord(record *core.Record) sharingReceivableResponse {
	status := record.GetString("status")
	if status == "paid" {
		if balance, err := sharingBillRemaining(record); err == nil && balance > 0 {
			_, paid, _, refund, _ := sharingBillBalances(record)
			status = "pending"
			if paid > refund {
				status = "partial"
			}
		}
	}
	return sharingReceivableResponse{
		ID: record.Id, PeriodStart: record.GetString("periodStart"), PeriodEnd: record.GetString("periodEnd"), DueDate: record.GetString("dueDate"),
		Amount: moneyForRecord(record.GetString("amount")), PaidAmount: moneyForRecord(record.GetString("paidAmount")), Currency: record.GetString("currency"),
		Status: status, PaidAt: optionalSharingString(record.GetString("paidAt")),
	}
}

func sharingAccountTotalsAPI(app core.App, record *core.Record, account sharingAccountResponse) (sharingAccountTotalsResponse, error) {
	receivables, err := app.FindRecordsByFilter("sharing_receivables", "user = {:user} && sharingAccount = {:account}", "dueDate,id", 0, 0, dbx.Params{"user": record.GetString("user"), "account": record.Id})
	if err != nil {
		return sharingAccountTotalsResponse{}, err
	}
	contracted := map[string]int64{}
	collected := map[string]int64{}
	for _, bill := range receivables {
		if bill.GetString("status") == "void" {
			continue
		}
		amount, paid, fee, refund, err := sharingBillBalances(bill)
		if err != nil {
			return sharingAccountTotalsResponse{}, err
		}
		currency := bill.GetString("currency")
		contracted[currency] += amount + fee
		collected[currency] += paid - refund
	}
	contractStrings, paidStrings := map[string]string{}, map[string]string{}
	for key, value := range contracted {
		contractStrings[key] = moneyUnitsToString(value)
	}
	for key, value := range collected {
		paidStrings[key] = moneyUnitsToString(value)
	}

	return sharingAccountTotalsResponse{
		MonthlyRevenue: account.MonthlyRevenue, ContractedRevenue: moneyUnitsToString(contracted[account.Currency]), CollectedRevenue: moneyUnitsToString(collected[account.Currency]),
		ContractedRevenueByCurrency: contractStrings, CollectedRevenueByCurrency: paidStrings,
		OutstandingAmount: account.OutstandingAmount, MonthlyProfit: account.MonthlyProfit,
	}, nil
}
