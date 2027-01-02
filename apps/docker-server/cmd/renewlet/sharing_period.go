package main

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

type sharingPeriodOverlap struct {
	Start string `json:"start"`
	End   string `json:"end"`
}

func (*sharingPeriodOverlap) Error() string { return "SHARING_PERIOD_OVERLAP" }

// Adjacent periods share a boundary. Only the bill being corrected may be
// excluded, and its ID must already have been verified against the saved seat.
func checkSharingPeriod(app core.App, seat *core.Record, body sharingSeatUpdateRequest, exclude string) error {
	rows, err := app.FindRecordsByFilter("sharing_receivables",
		"user={:u} && membershipId={:m} && status!='void' && id!={:id} && ((periodStart < {:end} && periodEnd > {:start}) || (periodStart={:start} && periodEnd={:end}))",
		"periodStart,id", 1, 0, dbx.Params{"u": seat.GetString("user"), "m": seat.GetString("membershipId"), "id": exclude, "start": body.StartDate, "end": body.ExpiresAt})
	if err != nil {
		return err
	}
	if len(rows) > 0 {
		return &sharingPeriodOverlap{Start: rows[0].GetString("periodStart"), End: rows[0].GetString("periodEnd")}
	}
	return nil
}
