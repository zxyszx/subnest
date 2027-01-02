package main

import (
	"errors"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

func correctMemberJoin(app core.App, seat *core.Record, body sharingSeatUpdateRequest) error {
	if body.RestoreAccess {
		today := todayDateOnly(time.Now(), schedulerSettingsForUser(app, seat.GetString("user")).Timezone)
		if seat.GetString("status") != "active" || seat.GetString("membershipId") == "" ||
			body.CorrectJoinedAt > today || seat.GetString("startDate") <= today || seat.GetString("expiresAt") < seat.GetString("startDate") {
			return errSharingSeatConflict
		}
		seat.Set("accessUntil", seat.GetString("startDate"))
	}
	seat.Set("joinedAt", body.CorrectJoinedAt)
	seat.Set("joinDatePending", false)
	return app.Save(seat)
}

// Old imports can lack a receivable altogether. Capture the valid seat's
// boundary before replacing its dates, without creating a fictional payment.
func preserveEarlyAccess(app core.App, seat *core.Record, body sharingSeatUpdateRequest) error {
	from, until := seat.GetString("startDate"), seat.GetString("expiresAt")
	if !memberOccupied(seat) || body.Status == "vacant" || body.Status == "archived" ||
		seat.GetString("contact") != body.Contact || seat.GetString("contactType") != body.ContactType ||
		(body.Contact == "" && seat.GetString("memberName") != body.MemberName) ||
		(body.StartDate != from && (!body.Renewal || body.StartDate != until)) {
		seat.Set("accessUntil", "")
		return nil
	}
	if !body.Renewal || body.StartDate != until || seat.GetString("status") != "active" || !isValidDateOnly(from) {
		return nil
	}
	today := todayDateOnly(time.Now(), schedulerSettingsForUser(app, seat.GetString("user")).Timezone)
	if from > today || today >= until {
		return nil
	}
	// Fully identified bills remain authoritative, including later voids.
	bills, err := app.FindRecordsByFilter("sharing_receivables",
		"user={:owner} && membershipId={:id} && periodStart={:from} && periodEnd={:until}", "", 2, 0,
		dbx.Params{"owner": seat.GetString("user"), "id": seat.GetString("membershipId"), "from": from, "until": until})
	if err != nil {
		return err
	}
	if len(bills) == 0 || (len(bills) == 1 && bills[0].GetString("status") != "void" && bills[0].GetString("memberName") == "" && bills[0].GetString("memberContact") == "") {
		seat.Set("accessUntil", until)
	}
	return nil
}

func validateJoinCorrection(body sharingSeatUpdateRequest) error {
	if !isValidDateOnly(body.CorrectJoinedAt) || len(body.ExpectedVersion) != 64 ||
		body != (sharingSeatUpdateRequest{ExpectedVersion: body.ExpectedVersion, CorrectJoinedAt: body.CorrectJoinedAt, RestoreAccess: body.RestoreAccess}) {
		return errors.New("invalid join date correction")
	}
	return nil
}
