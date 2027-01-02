package main

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

const memberContactsMigration = "member_portal_consolidate_contacts_v1"

// Consolidate only exact owner, type and contact matches. Never expand the
// permissions of an existing URL, or re-enable a disabled link.
func consolidateMemberContacts(tx core.App) error {
	profiles, err := tx.FindAllRecords("sharing_profiles")
	if err != nil {
		return err
	}
	groups := map[string][]*core.Record{}
	for _, p := range profiles {
		if key := memberContactKey(p); key != "" {
			groups[key] = append(groups[key], p)
		}
	}
	for key, group := range groups {
		if len(group) < 2 {
			continue
		}
		var bindings []*core.Record
		safe := true
		revoked := false
		for _, p := range group {
			revoked = revoked || p.GetBool("revoked")
			rows, err := tx.FindAllRecords("sharing_bindings", dbx.HashExp{"user": p.GetString("user"), "profile": p.Id})
			if err != nil {
				return err
			}
			for _, row := range rows {
				seats, err := tx.FindAllRecords("sharing_seats", dbx.HashExp{"user": p.GetString("user"), "membershipId": row.GetString("membership")})
				if err != nil {
					return err
				}
				if len(seats) != 1 || !matchesMemberSeat(row, seats[0]) || memberContactKey(seats[0]) != key {
					safe = false
					break
				}
				bindings = append(bindings, row)
			}
		}
		if !safe {
			tx.Logger().Warn("Skipped ambiguous member bindings", "profile", group[0].Id)
			continue
		}
		target := group[0]
		for _, row := range bindings {
			row.Set("profile", target.Id)
			row.Set("contactKey", key)
			if err := tx.Save(row); err != nil {
				return err
			}
		}
		target.Set("contactType", memberContactType(target))
		if revoked {
			target.Set("revoked", true)
			target.Set("keyHash", "")
			target.Set("cipher", "")
			if err := tx.Save(target); err != nil {
				return err
			}
		} else if _, err := issueMemberKey(tx, target); err != nil {
			return err
		}
		for _, p := range group[1:] {
			if err := tx.Delete(p); err != nil {
				return err
			}
		}
	}
	return nil
}
