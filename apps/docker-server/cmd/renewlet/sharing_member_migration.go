package main

import (
	"database/sql"
	"errors"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

const memberLinksMigration = "member_portal_replace_legacy_links_v1"

// Run once in the same transaction as the migration marker. Never infer
// mailbox permissions from a legacy public URL or another seat.
func migrateMemberLinks(tx core.App) error {
	accounts, err := tx.FindAllRecords("sharing_accounts")
	if err != nil {
		return err
	}
	for _, a := range accounts {
		owner := a.GetString("user")
		sub, err := tx.FindRecordById("subscriptions", a.GetString("subscription"))
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if errors.Is(err, sql.ErrNoRows) || sub.GetString("user") != owner {
			continue
		}
		seats, err := tx.FindAllRecords("sharing_seats", dbx.HashExp{"user": owner, "sharingAccount": a.Id})
		if err != nil {
			return err
		}
		for _, s := range seats {
			if !memberOccupied(s) {
				continue
			}
			if err := ensureSharingSeatMembership(tx, s); err != nil {
				return err
			}
			rows, err := tx.FindAllRecords("sharing_bindings", dbx.HashExp{"user": owner, "membership": s.GetString("membershipId")})
			if err != nil {
				return err
			}
			if len(rows) == 0 {
				if err := enrollNewMember(tx, s); err != nil {
					if !errors.Is(err, errMemberConflict) {
						return err
					}
					tx.Logger().Warn("Member contact requires manual binding", "seat", s.Id)
				}
			}
		}
		if sub.GetString("sharingVerificationLink") != "" {
			sub.Set("sharingVerificationLink", "")
			if err := tx.Save(sub); err != nil {
				return err
			}
		}
		if a.GetString("verificationLink") != "" {
			a.Set("verificationLink", "")
			if err := tx.Save(a); err != nil {
				return err
			}
		}
	}
	if _, err := tx.DB().NewQuery("DELETE FROM shared_inbox_links").Execute(); err != nil {
		return err
	}
	if _, err := tx.DB().NewQuery("DELETE FROM sharing_totp_links").Execute(); err != nil {
		return err
	}
	profiles, err := tx.FindAllRecords("sharing_profiles")
	if err != nil {
		return err
	}
	for _, p := range profiles {
		if p.GetBool("revoked") {
			continue
		}
		if _, err := issueMemberKey(tx, p); err != nil {
			return err
		}
	}
	return nil
}

var errMemberConflict = errors.New("conflicting contact profiles")
