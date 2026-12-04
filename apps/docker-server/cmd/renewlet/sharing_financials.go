package main

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"strings"
	"time"
)

// Financial summaries are kept apart from account HTTP handlers.
func sharingAccountFinancialUnits(app core.App, record *core.Record) (int64, map[string]string, int64, map[string]string, error) {
	seats, err := app.FindRecordsByFilter(
		"sharing_seats",
		"user = {:user} && sharingAccount = {:account} && (status = 'active' || status = 'paused')",
		"seatNumber",
		100,
		0,
		dbx.Params{"user": record.GetString("user"), "account": record.Id},
	)
	if err != nil {
		return 0, nil, 0, nil, err
	}
	var monthlyRevenue int64
	monthlyRevenueByCurrencyUnits := map[string]int64{}
	today := todayDateOnly(time.Now(), schedulerSettingsForUser(app, record.GetString("user")).Timezone)
	for _, seat := range seats {
		if !sharingSeatWithinPaidPeriod(seat, today) {
			continue
		}
		units, parseErr := moneyUnits(moneyForRecord(seat.GetString("monthlyPrice")))
		if parseErr != nil {
			return 0, nil, 0, nil, parseErr
		}
		monthlyRevenue += units
		currency := strings.ToUpper(strings.TrimSpace(seat.GetString("currency")))
		if currency == "" {
			currency = strings.ToUpper(strings.TrimSpace(record.GetString("currency")))
		}
		monthlyRevenueByCurrencyUnits[currency] += units
	}
	receivables, err := app.FindRecordsByFilter(
		"sharing_receivables",
		"user = {:user} && sharingAccount = {:account} && status != 'void' && status != 'waived'",
		"dueDate,id",
		0,
		0,
		dbx.Params{"user": record.GetString("user"), "account": record.Id},
	)
	if err != nil {
		return 0, nil, 0, nil, err
	}
	var outstanding int64
	outstandingByCurrencyUnits := map[string]int64{}
	for _, receivable := range receivables {

		amount, amountErr := moneyUnits(moneyForRecord(receivable.GetString("amount")))
		paid, paidErr := moneyUnits(moneyForRecord(receivable.GetString("paidAmount")))
		fee, feeErr := moneyUnits(moneyForRecord(receivable.GetString("feeAmount")))
		refund, refundErr := moneyUnits(moneyForRecord(receivable.GetString("refundAmount")))
		if amountErr != nil || paidErr != nil || feeErr != nil || refundErr != nil {
			return 0, nil, 0, nil, errInvalidMoney
		}
		remaining := amount + fee - paid + refund
		if remaining > 0 {
			outstanding += remaining
			currency := strings.ToUpper(strings.TrimSpace(receivable.GetString("currency")))
			outstandingByCurrencyUnits[currency] += remaining
		}
	}
	monthlyRevenueByCurrency := make(map[string]string, len(monthlyRevenueByCurrencyUnits))
	for currency, units := range monthlyRevenueByCurrencyUnits {
		monthlyRevenueByCurrency[currency] = moneyUnitsToString(units)
	}
	outstandingByCurrency := make(map[string]string, len(outstandingByCurrencyUnits))
	for currency, units := range outstandingByCurrencyUnits {
		outstandingByCurrency[currency] = moneyUnitsToString(units)
	}
	return monthlyRevenue, monthlyRevenueByCurrency, outstanding, outstandingByCurrency, nil
}

func sharingSeatWithinPaidPeriod(seat *core.Record, today string) bool {
	startDate := strings.TrimSpace(seat.GetString("startDate"))
	if startDate != "" && startDate > today {
		return false
	}
	expiresAt := strings.TrimSpace(seat.GetString("expiresAt"))
	return expiresAt == "" || expiresAt >= today
}
