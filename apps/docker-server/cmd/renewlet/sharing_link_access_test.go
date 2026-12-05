package main

import "testing"

func TestMemberLinkAccessTracksExpiryAndPausedState(t *testing.T) {
	f := newLedgerFixture(t)
	for _, tc := range []struct{ status, expiry, want string }{
		{"active", "2099-01-01", ""},
		{"active", "2000-01-01", "SHARING_SEAT_EXPIRED"},
		{"paused", "2099-01-01", "SHARING_SEAT_PAUSED"},
		{"paused", "2000-01-01", "SHARING_SEAT_PAUSED"},
		{"vacant", "2099-01-01", "SHARING_LINK_UNAVAILABLE"},
	} {
		f.seat.Set("status", tc.status)
		f.seat.Set("expiresAt", tc.expiry)
		if err := f.app.Save(f.seat); err != nil {
			t.Fatal(err)
		}
		if got := sharingSeatAccessCode(f.app, f.user.Id, f.seat.Id); got != tc.want {
			t.Fatalf("%s %s: %s", tc.status, tc.expiry, got)
		}
	}
}

func TestRenewSeatSurvivesUnavailableVerificationBinding(t *testing.T) {
	f := newLedgerFixture(t)
	sub, err := f.app.FindRecordById("subscriptions", f.account.GetString("subscription"))
	if err != nil {
		t.Fatal(err)
	}
	sub.Set("familySharingEnabled", true)
	sub.Set("extra", map[string]any{"familyVerification": map[string]any{"mode": "totp", "totpAccountId": "missing-record"}})
	if err = f.app.Save(sub); err != nil {
		t.Fatal(err)
	}
	body := sharingSeatUpdateRequest{MemberName: "Member", MonthlyPrice: "50", BillingAmount: "50", Currency: "CNY", BillingMonths: 1, StartDate: "2099-02-01", ExpiresAt: "2099-03-01", Status: "active", PaymentStatus: "pending"}
	if err = normalizeSharingSeatUpdateRequest(&body); err != nil {
		t.Fatal(err)
	}
	if err = saveSharingSeatAndReceivable(f.app, f.user.Id, f.seat, body); err != nil {
		t.Fatalf("verification configuration blocked renewal: %v", err)
	}
	updated, err := f.app.FindRecordById("sharing_seats", f.seat.Id)
	if err != nil {
		t.Fatal(err)
	}
	if updated.GetString("expiresAt") != "2099-03-01" {
		t.Fatal("renewal not saved")
	}
}
