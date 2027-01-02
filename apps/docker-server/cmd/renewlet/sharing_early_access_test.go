package main

import "testing"

func TestImportedEarlyRenewalAccess(t *testing.T) {
	f := newLedgerFixture(t)
	seat := f.seat
	seat.Set("startDate", "2026-06-10")
	seat.Set("expiresAt", "2099-01-10")
	seat.Set("contact", "Early-contact")
	seat.Set("contactType", "wechat")
	if err := f.app.Save(seat); err != nil {
		t.Fatal(err)
	}
	body := membershipBody("Early")
	body.Renewal, body.StartDate, body.ExpiresAt = true, "2099-01-10", "2099-04-10"
	save := func(b sharingSeatUpdateRequest) {
		t.Helper()
		if err := saveSharingSeatAndReceivable(f.app, f.user.Id, seat, b); err != nil {
			t.Fatal(err)
		}
		seat, _ = findOwnedSharingSeat(f.app, f.user.Id, seat.Id)
	}
	save(body)
	if memberAccessStart(f.app, seat, "2027-01-03") != "2026-06-10" {
		t.Fatal("lost existing access with no imported bill")
	}
	bill := membershipBill(t, f, seat)
	// Simulate the legacy version saving only the new period.
	seat.Set("accessUntil", "")
	if err := f.app.Save(seat); err != nil {
		t.Fatal(err)
	}
	if memberAccessStart(f.app, seat, "2027-01-03") != body.StartDate {
		t.Fatal("unconfirmed gap granted access")
	}
	save(sharingSeatUpdateRequest{ExpectedVersion: sharingSeatVersion(seat), CorrectJoinedAt: "2026-06-10", RestoreAccess: true})
	if memberAccessStart(f.app, seat, "2027-01-03") != "2026-06-10" || sharingBillVersion(membershipBill(t, f, seat)) != sharingBillVersion(bill) {
		t.Fatal("repair failed or changed bill")
	}
	body.StartDate, body.ExpiresAt = body.ExpiresAt, "2099-07-10"
	save(body)
	if memberAccessStart(f.app, seat, "2027-01-03") != "2026-06-10" {
		t.Fatal("second renewal interrupted access")
	}
	save(sharingSeatUpdateRequest{Status: "vacant"})
	if seat.GetString("accessUntil") != "" {
		t.Fatal("released seat retained access")
	}
}

func TestNetflixJanuaryRenewal(t *testing.T) {
	f := newLedgerFixture(t)
	s := f.seat
	s.Set("membershipId", "example")
	s.Set("joinedAt", "2026-06-10")
	s.Set("accessUntil", "2027-01-10")
	s.Set("startDate", "2027-01-10")
	s.Set("expiresAt", "2027-04-10")
	for _, day := range []string{"2027-01-03", "2027-01-09", "2027-01-10", "2027-04-10"} {
		if memberAccessStart(f.app, s, day) > day {
			t.Fatal("unexpected future status", day)
		}
	}
	s.Set("startDate", "2027-01-11")
	if memberAccessStart(f.app, s, "2027-01-03") != "2027-01-11" {
		t.Fatal("bridged an unrelated gap")
	}
}

func TestQuarterRenewedBeforeJanuaryEighth(t *testing.T) {
	f := newLedgerFixture(t)
	s := f.seat
	s.Set("membershipId", "quarter")
	s.Set("joinedAt", "2026-10-08")
	s.Set("startDate", "2027-01-08")
	s.Set("expiresAt", "2027-04-08")
	b := f.bill(t, "45", "45", "CNY", "paid")
	setSharingBillMemberSnapshot(b, s)
	b.Set("periodStart", "2026-10-08")
	b.Set("periodEnd", "2027-01-08")
	if err := f.app.Save(b); err != nil {
		t.Fatal(err)
	}
	if memberAccessStart(f.app, s, "2027-01-05") != "2026-10-08" || s.GetString("expiresAt") != "2027-04-08" {
		t.Fatal("future renewal displaced the active quarter")
	}
}
