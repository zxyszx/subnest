package main

import (
	"net/http"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

func handlePublicAPISharing(app core.App, e *core.RequestEvent, kind string) error {
	auth, err := authenticatePublicAPIRequest(app, e)
	if err != nil {
		return publicAPIAuthError(e, err)
	}
	locale := requestLocale(e.Request)
	q := e.Request.URL.Query()
	days := publicAPIDueDefaultDays
	statuses := map[string]bool{}
	if kind == "seats/due" {
		days, err = parsePositiveQueryInt(q.Get("days"), publicAPIDueDefaultDays, 1, publicAPIDueMaxDays)
		if err != nil {
			return e.BadRequestError(serverText(locale, "common.invalidRequestParameters"), err)
		}
	}
	if kind == "receivables" {
		values := q["status"]
		if len(values) == 0 {
			values = []string{"pending,partial,overdue"}
		}
		for _, value := range values {
			for _, part := range strings.Split(value, ",") {
				status := strings.TrimSpace(part)
				switch status {
				case "pending", "partial", "overdue", "paid", "void", "waived":
					statuses[status] = true
				default:
					return e.BadRequestError(serverText(locale, "common.invalidRequestParameters"), nil)
				}
			}
		}
	}
	data, err := publicSharingForUser(app, auth.UserID, kind, days, statuses, time.Now().UTC())
	if err != nil {
		return e.InternalServerError(serverText(locale, "common.internalError"), err)
	}
	setPublicAPIHeaders(e.Response.Header())
	return apiSuccessJSON(e, http.StatusOK, data)
}

func publicSharingForUser(app core.App, user, kind string, days int, statuses map[string]bool, now time.Time) (map[string]any, error) {
	settings, err := publicStatusSettingsForUser(app, user)
	if err != nil {
		return nil, err
	}
	today := todayDateOnly(now, settings.Timezone)
	data := map[string]any{"generatedAt": now.Format(time.RFC3339Nano)}
	params := dbx.Params{"user": user}
	accounts, err := app.FindRecordsByFilter("sharing_accounts", "user={:user}", "id", 0, 0, params)
	if err != nil {
		return nil, err
	}
	byID := map[string]*core.Record{}
	for _, a := range accounts {
		byID[a.Id] = a
	}
	names := map[string]string{}
	if kind != "summary" {
		subs, err := app.FindRecordsByFilter("subscriptions", "user={:user}", "id", 0, 0, params)
		if err != nil {
			return nil, err
		}
		for _, sub := range subs {
			names[sub.Id] = sub.GetString("name")
		}
	}
	filter := "user={:user}"
	if kind == "seats/due" {
		filter += " && (status='active' || status='paused') && expiresAt >= {:today} && expiresAt <= {:through}"
		params["today"] = today
		params["through"] = addDateOnly(today, days)
	}
	seats, err := app.FindRecordsByFilter("sharing_seats", filter, "expiresAt,id", 0, 0, params)
	if err != nil {
		return nil, err
	}
	items := []map[string]any{}
	original := map[string]*core.Record{}
	members := map[string]*core.Record{}
	for _, s := range seats {
		a := byID[s.GetString("sharingAccount")]
		if a == nil {
			continue
		}
		original[s.Id] = s
		if id := s.GetString("membershipId"); id != "" {
			members[id] = s
		}
		if kind != "seats/due" {
			continue
		}
		sub := a.GetString("subscription")
		name, ok := names[sub]
		if !ok {
			continue
		}
		currency := s.GetString("currency")
		if currency == "" {
			currency = a.GetString("currency")
		}
		items = append(items, map[string]any{
			"seatId": s.Id, "accountId": a.Id, "subscriptionId": sub, "subscriptionName": name,
			"accountName": a.GetString("name"), "seatNumber": s.GetInt("seatNumber"), "memberName": s.GetString("memberName"),
			"monthlyPrice": moneyForRecord(s.Get("monthlyPrice")), "currency": currency, "billingMonths": max(1, s.GetInt("billingMonths")),
			"startDate": s.GetString("startDate"), "expiresAt": s.GetString("expiresAt"), "status": s.GetString("status"), "notes": s.GetString("notes"),
		})
	}
	if kind == "seats/due" {
		data["days"] = days
		data["items"] = items
		return data, nil
	}
	bills, err := app.FindRecordsByFilter("sharing_receivables", "user={:user}", "dueDate,id", 0, 0, params)
	if err != nil {
		return nil, err
	}
	if kind == "summary" {
		return data, addSharingSummary(data, accounts, seats, bills, today)
	}
	for _, b := range bills {
		a := byID[b.GetString("sharingAccount")]
		if a == nil || !statuses[b.GetString("status")] {
			continue
		}
		sub := a.GetString("subscription")
		name, ok := names[sub]
		if !ok {
			continue
		}
		seatID := b.GetString("seat")
		member, _ := sharingLedgerMemberDetails(b, original[seatID], members[b.GetString("membershipId")])
		remaining, err := sharingRemainingUnits(b)
		if err != nil {
			return nil, err
		}
		outstanding := moneyUnitsToString(remaining)
		if remaining < 0 {
			outstanding = "-" + moneyUnitsToString(-remaining)
		}
		items = append(items, map[string]any{
			"id": b.Id, "accountId": a.Id, "subscriptionId": sub, "subscriptionName": name, "seatId": seatID, "memberName": member,
			"periodStart": b.GetString("periodStart"), "periodEnd": b.GetString("periodEnd"), "dueDate": b.GetString("dueDate"),
			"amount": moneyForRecord(b.Get("amount")), "paidAmount": moneyForRecord(b.Get("paidAmount")),
			"feeAmount": moneyForRecord(b.Get("feeAmount")), "refundAmount": moneyForRecord(b.Get("refundAmount")),
			"outstanding": outstanding, "currency": b.GetString("currency"), "status": b.GetString("status"),
		})
	}
	data["items"] = items
	return data, nil
}

func addSharingSummary(data map[string]any, accounts, seats, bills []*core.Record, today string) error {
	ac := map[string]int{"total": len(accounts), "active": 0, "paused": 0, "archived": 0, "capacity": 0}
	sc := map[string]int{"total": 0, "active": 0, "paused": 0, "vacant": 0, "archived": 0, "expiring7Days": 0, "expiring30Days": 0, "expired": 0}
	rc := map[string]int{"pending": 0, "partial": 0, "overdue": 0}
	week, month := addDateOnly(today, 7), addDateOnly(today, 30)
	grouped := func(rows []*core.Record) map[string][]*core.Record {
		groups := map[string][]*core.Record{}
		for _, r := range rows {
			id := r.GetString("sharingAccount")
			groups[id] = append(groups[id], r)
		}
		return groups
	}
	ss, bb := grouped(seats), grouped(bills)
	totals := map[string]map[string]int64{"monthlyRevenueByCurrency": {}, "monthlyCostByCurrency": {}, "outstandingByCurrency": {}}
	for _, a := range accounts {
		ac[a.GetString("status")]++
		ac["capacity"] += a.GetInt("capacity")
		for _, s := range ss[a.Id] {
			status, date := s.GetString("status"), s.GetString("expiresAt")
			sc["total"]++
			sc[status]++
			if date == "" || (status != "active" && status != "paused") {
				continue
			}
			if date < today {
				sc["expired"]++
				continue
			}
			if date <= week {
				sc["expiring7Days"]++
			}
			if date <= month {
				sc["expiring30Days"]++
			}
		}
		for _, b := range bb[a.Id] {
			if status := b.GetString("status"); status == "pending" || status == "partial" || status == "overdue" {
				rc[status]++
			}
		}
		_, rev, _, owed, err := sharingFinancialUnitsForRecords(a, ss[a.Id], bb[a.Id], today)
		if err != nil {
			return err
		}
		for key, values := range map[string]map[string]string{
			"monthlyRevenueByCurrency": rev, "monthlyCostByCurrency": {a.GetString("currency"): moneyForRecord(a.Get("monthlyCost"))}, "outstandingByCurrency": owed,
		} {
			for currency, amount := range values {
				units, err := moneyUnits(amount)
				if err != nil {
					return err
				}
				totals[key][currency] += units
			}
		}
	}
	for key, values := range totals {
		result := map[string]string{}
		for currency, units := range values {
			result[currency] = moneyUnitsToString(units)
		}
		data[key] = result
	}
	data["accounts"] = ac
	data["seats"] = sc
	data["receivables"] = rc
	return nil
}
