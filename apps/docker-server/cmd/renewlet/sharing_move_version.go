package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"

	"github.com/pocketbase/pocketbase/core"
)

var errSharingSeatConflict = errors.New("车位资料已变化，请刷新并重新核对双方成员后再换位")

func sharingSeatVersion(seat *core.Record) string {
	values := []string{seat.Id}
	for _, field := range []string{"user", "sharingAccount", "seatNumber", "membershipId", "moveRevision", "memberName", "contact", "contactType", "monthlyPrice", "currency", "billingMonths", "joinDatePending", "accessUntil", "joinedAt", "startDate", "expiresAt", "leaveAtExpiry", "status", "notes", "updated"} {
		values = append(values, seat.GetString(field))
	}
	raw, _ := json.Marshal(values)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func sharingMovePlatform(app core.App, userID string, seat *core.Record) (string, error) {
	account, err := findOwnedSharingAccount(app, userID, seat.GetString("sharingAccount"))
	if err != nil || account.GetString("status") == "archived" || seat.GetInt("seatNumber") > account.GetInt("capacity") {
		return "", errors.New("sharing account is unavailable")
	}
	sub, err := app.FindRecordById("subscriptions", account.GetString("subscription"))
	if err != nil || sub.GetString("user") != userID {
		return "", errors.New("sharing subscription is unavailable")
	}
	platform := strings.TrimSpace(sub.GetString("platformName"))
	if platform == "" {
		platform = strings.TrimSpace(sub.GetString("name"))
	}
	return platform, nil
}
