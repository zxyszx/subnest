package main

import "testing"

func TestSharingRevenueExcludesFutureMembershipWithoutClearingDebt(t *testing.T) {
	f := newLedgerFixture(t)
	f.bill(t, "100", "0", "CNY", "unpaid")
	revenue, currencies, debt, _, err := sharingAccountFinancialUnits(f.app, f.account)
	if err != nil {
		t.Fatal(err)
	}
	if revenue != 0 || len(currencies) != 0 {
		t.Fatalf("future membership counted as current revenue: %d %v", revenue, currencies)
	}
	expectedDebt, err := moneyUnits("100")
	if err != nil {
		t.Fatal(err)
	}
	if debt != expectedDebt {
		t.Fatalf("future membership debt must remain visible: %d", debt)
	}
}

func TestSharingRevenuePeriodBoundaries(t *testing.T) {
	f := newLedgerFixture(t)
	for _, tc := range []struct {
		name, start, end, today string
		want                    bool
	}{
		{"before start", "2026-12-04", "2027-01-04", "2026-12-03", false},
		{"start day", "2026-12-03", "2027-01-03", "2026-12-03", true},
		{"end day", "2026-11-03", "2026-12-03", "2026-12-03", true},
		{"expired", "2026-11-02", "2026-12-02", "2026-12-03", false},
		{"legacy no start", "", "2027-01-03", "2026-12-03", true},
		{"open end future", "2026-12-04", "", "2026-12-03", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f.seat.Set("startDate", tc.start)
			f.seat.Set("expiresAt", tc.end)
			if got := sharingSeatWithinPaidPeriod(f.seat, tc.today); got != tc.want {
				t.Fatalf("got %v want %v", got, tc.want)
			}
		})
	}
}
