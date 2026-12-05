package main

import (
	"github.com/pocketbase/pocketbase/core"
	"time"
)

func sharingSeatAccessCode(app core.App, userID, seatID string) string {
	if seatID == "" {
		return ""
	}
	seat, err := findOwnedSharingSeat(app, userID, seatID)
	if err != nil || seat.GetString("memberName") == "" {
		return "SHARING_LINK_UNAVAILABLE"
	}
	if seat.GetString("status") == "paused" {
		return "SHARING_SEAT_PAUSED"
	}
	if seat.GetString("status") != "active" {
		return "SHARING_LINK_UNAVAILABLE"
	}
	if date := seat.GetString("expiresAt"); date != "" && date < todayDateOnly(time.Now(), schedulerSettingsForUser(app, userID).Timezone) {
		return "SHARING_SEAT_EXPIRED"
	}
	return ""
}
