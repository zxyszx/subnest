package main

import (
	"errors"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"net/url"
	"os"
	"strings"
	"time"
)

// Profiles are private to the operator. Bindings refer to occupancies, never a
// reusable seat number, nickname or contact. A new occupant cannot inherit a link.
func ensureMemberCollections(app core.App, users *core.Collection) error {
	for _, name := range []string{"sharing_profiles", "sharing_bindings"} {
		err := ensureCollection(app, name, func(c *core.Collection) error {
			closeNativeRecordRules(c)
			fields := []core.Field{userRelation(users), &core.TextField{Name: "label", Max: 256}}
			switch name {
			case "sharing_profiles":
				fields = append(fields, &core.TextField{Name: "contact", Max: 320}, &core.TextField{Name: "contactType", Max: 32})
				c.AddIndex("idx_profile_contact", false, "user,contactType,contact", "")
				fields = append(fields, &core.BoolField{Name: "revoked"}, &core.TextField{Name: "keyHash", Max: 128}, &core.TextField{Name: "cipher", Max: 2048})
				c.AddIndex("idx_profile_key", true, "keyHash", "keyHash != ''")
			case "sharing_bindings":
				for _, field := range []string{"profile", "membership", "identityHash", "lastEnd", "contactKey"} {
					fields = append(fields, &core.TextField{Name: field, Max: 128})
				}
				c.AddIndex("idx_binding_member", true, "user,membership", "")
				c.AddIndex("idx_binding_contact", false, "user,contactKey", "")
				c.AddIndex("idx_binding_profile", false, "user,profile", "")

			}
			for _, f := range fields {
				if err := upsertField(c, f); err != nil {
					return err
				}
			}
			return ensureAutodates(c)
		})
		if err != nil {
			return err
		}
	}
	return nil
}

type memberCommand struct {
	Action     string            `json:"action"`
	Contact    string            `json:"contact"`
	Duplicates []string          `json:"duplicates"`
	ID         string            `json:"id"`
	Label      string            `json:"label"`
	Seats      map[string]string `json:"seats"`
}

func memberIdentity(s *core.Record) string {
	return tokenHash(strings.Join([]string{s.GetString("membershipId"), s.GetString("contact")}, "\x00"))
}
func memberSeatLabel(app core.App, s *core.Record) (string, error) {
	a, err := findOwnedSharingAccount(app, s.GetString("user"), s.GetString("sharingAccount"))
	if err != nil {
		return "", err
	}
	sub, err := app.FindRecordById("subscriptions", a.GetString("subscription"))
	if err != nil || sub.GetString("user") != s.GetString("user") {
		return "", errors.New("subscription unavailable")
	}
	return sharingPlatformName(sub), nil
}
func memberRecord(app core.App, collection, owner, id string) (*core.Record, error) {
	if id != "" {
		return app.FindFirstRecordByFilter(collection, "user={:u} && id={:id}", dbx.Params{"u": owner, "id": id})
	}
	c, err := app.FindCollectionByNameOrId(collection)
	if err != nil {
		return nil, err
	}
	r := core.NewRecord(c)
	r.Set("user", owner)
	return r, nil
}

func handleMemberCommand(app core.App, e *core.RequestEvent) error {
	e.Response.Header().Set("Cache-Control", "no-store")
	b, err := decodeStrictJSON[memberCommand](e.Request, requestLocale(e.Request))
	if err != nil {
		return e.BadRequestError("INVALID_MEMBER_REQUEST", err)
	}
	owner := e.Auth.Id
	b.Label = strings.TrimSpace(b.Label)
	result := map[string]string{}
	invalid := errors.New("invalid member operation")
	err = app.RunInTransaction(func(tx core.App) error {
		p, err := memberRecord(tx, "sharing_profiles", owner, b.ID)
		if err != nil {
			return err
		}
		if b.Action == "bind" {
			if b.Label == "" || len(b.Seats) > 100 || (b.ID == "" && len(b.Seats) == 0) {
				return invalid
			}
			p.Set("label", b.Label)
			if err := tx.Save(p); err != nil {
				return err
			}
			// Replace only this profile's explicit selection. The profile key survives ordinary edits.
			old, err := tx.FindAllRecords("sharing_bindings", dbx.HashExp{"user": owner, "profile": p.Id})
			if err != nil {
				return err
			}
			for _, row := range old {
				if err := retainOrderOwner(tx, row); err != nil {
					return err
				}
				if err := tx.Delete(row); err != nil {
					return err
				}
			}

			for id, version := range b.Seats {
				s, err := findOwnedSharingSeat(tx, owner, id)
				if err != nil || sharingSeatVersion(s) != version || s.GetString("memberName") == "" || !memberOccupied(s) {
					return invalid
				}
				if err := ensureSharingSeatMembership(tx, s); err != nil {
					return err
				}
				if err := bindMemberSeat(tx, owner, p.Id, s); err != nil {
					return err
				}
			}
			if b.ID == "" {
				if _, err := issueMemberKey(tx, p); err != nil {
					return err
				}
			}
			result["id"] = p.Id
			return nil
		} else if b.ID == "" {
			return invalid
		}
		switch b.Action {
		case "confirmWechat":
			return confirmWechatProfile(tx, p, b.Contact, b.Duplicates)
		case "delete":
			rows, err := tx.FindAllRecords("sharing_bindings", dbx.HashExp{"user": owner, "profile": p.Id})
			if err != nil {
				return err
			}
			for _, row := range rows {
				seats, err := tx.FindAllRecords("sharing_seats", dbx.HashExp{"user": owner, "membershipId": row.GetString("membership")})
				if err != nil {
					return err
				}
				for _, seat := range seats {
					if matchesMemberSeat(row, seat) {
						return invalid
					}
				}
				if err := tx.Delete(row); err != nil {
					return err
				}
			}
			return tx.Delete(p)
		case "revoke":
			p.Set("revoked", true)
			p.Set("keyHash", "")
			p.Set("cipher", "")
			return tx.Save(p)
		case "copy", "reset":
			if b.Action == "copy" && p.GetBool("revoked") {
				return invalid
			}
			var key string
			if b.Action == "copy" && p.GetString("cipher") != "" {
				key, err = decryptSharingCredential(tx, p.GetString("cipher"))
				if err != nil {
					return err
				}
			} else {
				key, err = issueMemberKey(tx, p)
				if err != nil {
					return err
				}
			}
			result["key"] = key
			// Prefer an explicitly configured HTTPS site when the operator uses an internal address.
			if site, parseErr := url.Parse(strings.TrimSpace(os.Getenv("APP_URL"))); parseErr == nil && site.Scheme == "https" && site.Hostname() != "" && site.User == nil && !telegramBotLocalAppURLOrigin(*site) {
				result["origin"] = "https://" + site.Host
			}
			return nil
		}
		return invalid
	})
	if err != nil {
		return e.BadRequestError("MEMBER_UPDATE_FAILED", err)
	}
	return apiSuccessJSON(e, 200, result)
}

func handleMembers(app core.App, e *core.RequestEvent) error {
	e.Response.Header().Set("Cache-Control", "no-store")
	owner := e.Auth.Id
	load := func(name string) ([]*core.Record, error) { return app.FindAllRecords(name, dbx.HashExp{"user": owner}) }
	profiles, err := load("sharing_profiles")
	if err != nil {
		return err
	}
	bindings, err := load("sharing_bindings")
	if err != nil {
		return err
	}
	seats, err := load("sharing_seats")
	if err != nil {
		return err
	}
	members := []any{}
	items := []any{}
	byMember := map[string]*core.Record{}
	for _, b := range bindings {
		byMember[b.GetString("membership")] = b
	}

	today := todayDateOnly(time.Now(), schedulerSettingsForUser(app, owner).Timezone)
	for _, s := range seats {
		seat, err := sharingSeatAPIFromRecord(app, s)
		if err != nil {
			return err
		}
		seat.AccessStart = memberAccessStart(app, s, today)
		profile := ""
		if b := byMember[s.GetString("membershipId")]; b != nil && matchesMemberSeat(b, s) {
			profile = b.GetString("profile")

		}
		items = append(items, map[string]any{"accountId": s.GetString("sharingAccount"), "seat": seat, "profile": profile, "orderKey": orderMemberKey(s, profile)})
	}
	for _, p := range profiles {

		members = append(members, map[string]any{"id": p.Id, "label": p.GetString("label"), "contact": p.GetString("contact"), "contactType": p.GetString("contactType"), "active": p.GetString("keyHash") != "", "revoked": p.GetBool("revoked")})
	}
	return apiSuccessJSON(e, 200, map[string]any{"profiles": members, "items": items})
}

func profileBindings(app core.App, key string) ([]*core.Record, error) {
	// Accept previously issued UUIDs and legacy tokens until explicitly reset.
	if len(key) != 12 && len(key) != 43 && len(key) != 36 {
		return nil, errors.New("invalid key")
	}
	p, err := app.FindFirstRecordByFilter("sharing_profiles", "keyHash={:hash}", dbx.Params{"hash": tokenHash(key)})
	if err != nil {
		return nil, err
	}
	if p.GetBool("revoked") {
		return nil, errors.New("unavailable")
	}
	u, err := app.FindRecordById("users", p.GetString("user"))
	if err != nil || u.GetBool("banned") {
		return nil, errors.New("unavailable")
	}
	return app.FindAllRecords("sharing_bindings", dbx.HashExp{"user": u.Id, "profile": p.Id})
}
func boundSeat(app core.App, b *core.Record) *core.Record {
	s, err := app.FindFirstRecordByFilter("sharing_seats", "user={:u} && membershipId={:m}", dbx.Params{"u": b.GetString("user"), "m": b.GetString("membership")})
	if err != nil || !matchesMemberSeat(b, s) {
		return nil
	}
	return s
}
func memberAccountHint(account string) string {
	name, _, _ := strings.Cut(strings.TrimSpace(account), "@")
	r := []rune(name)
	if len(r) < 3 {
		return "••••"
	}
	return string(r[:1]) + "•••" + string(r[len(r)-1:])
}

func handleMemberPage(app core.App, e *core.RequestEvent) error {
	return memberPageWithRequest(app, e, requestNewSzxcn)
}

type memberInboxRequest func(core.App, string, string, string, any) ([]byte, error)

func memberPageWithRequest(app core.App, e *core.RequestEvent, request memberInboxRequest) error {
	e.Response.Header().Set("Cache-Control", "no-store")
	body, err := decodeStrictJSON[struct {
		Key     string `json:"key"`
		Binding string `json:"binding"`
		Action  string `json:"action"`
		Message string `json:"message"`
		Cursor  string `json:"cursor"`
		Version string `json:"version"`
	}](e.Request, requestLocale(e.Request))
	if err != nil {
		return e.NotFoundError("LINK_UNAVAILABLE", nil)
	}
	rows, err := profileBindings(app, body.Key)
	if err != nil {
		return e.NotFoundError("LINK_UNAVAILABLE", nil)
	}
	items := []any{}
	for _, b := range rows {
		item := map[string]any{"id": b.Id}
		if b.GetString("identityHash") == "" || (body.Action != "" && b.Id != body.Binding) {
			continue
		}
		s := boundSeat(app, b)
		if s == nil || s.GetString("status") == "vacant" || s.GetString("status") == "archived" {
			continue
		}
		item["number"] = s.GetInt("seatNumber")
		item["end"] = s.GetString("expiresAt")
		item["status"] = s.GetString("status")
		if sharingSeatAccessCode(app, s.GetString("user"), s.Id) == "SHARING_SEAT_EXPIRED" {
			item["status"] = "expired"
		}

		item["leaveAtExpiry"] = s.GetBool("leaveAtExpiry")
		a, err := findOwnedSharingAccount(app, b.GetString("user"), s.GetString("sharingAccount"))
		if err != nil {
			continue
		}
		sub, err := app.FindRecordById("subscriptions", a.GetString("subscription"))
		if err != nil || sub.GetString("user") != b.GetString("user") {
			continue
		}
		item["accountNumber"] = sharingSubscriptionAccountNumber(sub, a)
		item["platform"] = sharingPlatformName(sub)
		if item["status"] == "active" {
			switch sub.GetString("status") {
			// The member's paid period is independent of the owner's renewal date.
			case "active", "trial", "expired":
			default:
				item["status"] = "paused"
			}
			if a.GetString("status") != "active" {
				item["status"] = "paused"
			}
		}
		today := todayDateOnly(time.Now(), schedulerSettingsForUser(app, b.GetString("user")).Timezone)
		item["today"] = today
		start := memberAccessStart(app, s, today)
		item["start"] = start
		item["joinedAt"] = sharingJoinedAt(app, s)
		if item["status"] == "active" && start > today {
			item["status"] = "future"
		}
		account := strings.TrimSpace(sub.GetString("sharingLoginAccount"))
		if account != "" {
			hint := "*****"
			if _, domain, ok := strings.Cut(account, "@"); ok && !strings.Contains(domain, "@") {
				hint += "@" + domain
			}
			item["accountHint"] = hint
		}
		if item["status"] == "active" && (s.GetInt("seatNumber") > a.GetInt("capacity") || !sub.GetBool("familySharingEnabled") || s.GetInt("seatNumber") > sub.GetInt("sharingCapacity") || sharingSeatAccessCode(app, b.GetString("user"), s.Id) != "") {
			item["status"] = "paused"
		}
		if item["status"] == "active" {
			// Bind an action to the account shown when the visitor opened the card.
			version := tokenHash(strings.Join([]string{b.Id, sharingSeatVersion(s), a.Id, a.GetString("updated"), sub.Id, sub.GetString("updated")}, "\x00"))
			item["version"] = version
			if body.Action != "" {
				if body.Version != "" && body.Version != version {
					return apiErrorJSON(e, 409, "MEMBER_CHANGED", "MEMBER_CHANGED", nil)
				}
				return memberAccess(app, e, body.Key, b, s, a, sub, body.Action, body.Message, body.Cursor, request)
			}
			method := familyVerificationMode(sub)
			if box, folders := familyMailbox(sub); method == "email" && (box == "" || len(folders) == 0) {
				method = "none"
			}
			item["method"] = method
			if method == "email" {
				item["windowMinutes"] = familyMailboxWindow(sub)
			}
			item["accountHint"] = memberAccountHint(account)
			item["loginAccount"] = account
			item["hasPassword"] = sub.GetString("sharingEncryptedCredentials") != ""
		}
		items = append(items, item)
	}
	if body.Action != "" {
		return e.NotFoundError("LINK_UNAVAILABLE", nil)
	}
	return apiSuccessJSON(e, 200, map[string]any{"items": items})
}

func bindMemberSeat(tx core.App, owner, profile string, s *core.Record) error {
	label, err := memberSeatLabel(tx, s)
	if err != nil {
		return err
	}
	row, err := memberRecord(tx, "sharing_bindings", owner, "")
	if err != nil {
		return err
	}
	row.Set("contactKey", memberContactKey(s))
	row.Set("profile", profile)
	row.Set("membership", s.GetString("membershipId"))
	row.Set("identityHash", memberIdentity(s))
	row.Set("label", label)
	row.Set("lastEnd", s.GetString("expiresAt"))
	if err := tx.Save(row); err != nil {
		return err
	}
	return nil
}

func issueMemberKey(tx core.App, p *core.Record) (string, error) {
	key := randomURLToken(9) // 72 random bits, encoded as 12 URL-safe characters.
	cipher, err := encryptSharingCredential(tx, key)
	if err != nil {
		return "", err
	}
	p.Set("revoked", false)
	p.Set("keyHash", tokenHash(key))
	p.Set("cipher", cipher)
	return key, tx.Save(p)
}

// Expiry changes access, not occupancy. A seat move carries membershipId with it.
func memberOccupied(s *core.Record) bool {
	return s.GetString("memberName") != "" && (s.GetString("status") == "active" || s.GetString("status") == "paused")
}

func matchesMemberSeat(b, s *core.Record) bool {
	return memberOccupied(s) && memberIdentity(s) == b.GetString("identityHash") && (b.GetString("contactKey") == "" || b.GetString("contactKey") == memberContactKey(s))
}

// Retain the operator's directory entry and UUID even after the final seat is vacated.
// Existing profiles may predate the saved contact fields.
func releaseMemberBinding(tx core.App, row, seat *core.Record) error {
	p, err := memberRecord(tx, "sharing_profiles", row.GetString("user"), row.GetString("profile"))
	if err != nil {
		return err
	}
	if p.GetString("contact") == "" && seat.GetString("contact") != "" {
		setMemberContact(p, seat)
		if err := tx.Save(p); err != nil {
			return err
		}
	}
	if err := retainOrderOwner(tx, row); err != nil {
		return err
	}
	return tx.Delete(row)
}
func setMemberContact(profile, seat *core.Record) {
	profile.Set("contact", strings.TrimSpace(seat.GetString("contact")))
	profile.Set("contactType", memberContactType(seat))
}

// Old imports can omit the contact type. Only infer an unambiguous WeChat ID.
// Keep the existing identity hash for legacy bindings until the seat is edited.
func memberContactType(s *core.Record) string {
	kind := s.GetString("contactType")
	value := strings.TrimSpace(s.GetString("contact"))
	if kind == "" && strings.HasPrefix(value, "wxid_") && len(value) > len("wxid_") {
		return "wechat"
	}
	return kind
}

func memberContactKey(s *core.Record) string {
	kind, value := memberContactType(s), strings.TrimSpace(s.GetString("contact"))
	if kind == "" || value == "" {
		return ""
	}
	return tokenHash(strings.Join([]string{s.GetString("user"), kind, value}, "\x00"))
}

// Match saved contacts and pre-upgrade occupied seats, never display names.
func enrollNewMember(tx core.App, seat *core.Record) error {
	owner := seat.GetString("user")
	contact := strings.TrimSpace(seat.GetString("contact"))
	kind := memberContactType(seat)
	var ids []string
	if contact != "" {
		matches := dbx.HashExp{"user": owner, "contact": contact}
		profiles, err := tx.FindAllRecords("sharing_profiles", matches)
		if err != nil {
			return err
		}
		for _, p := range profiles {
			// The directory displays untyped legacy contacts as WeChat. Require
			// the owner to confirm that association before granting URL access.
			if kind == "" || (kind == "wechat" && memberContactType(p) == "") {
				return errMemberConflict
			}
			if memberContactType(p) == kind {
				ids = append(ids, p.Id)
			}
		}
		seats, err := tx.FindAllRecords("sharing_seats", matches)
		if err != nil {
			return err
		}
		for _, other := range seats {
			if kind == "" || memberContactType(other) != kind || other.Id == seat.Id || !memberOccupied(other) || other.GetString("membershipId") == "" {
				continue
			}
			rows, err := tx.FindAllRecords("sharing_bindings", dbx.HashExp{"user": owner, "membership": other.GetString("membershipId")})
			if err != nil {
				return err
			}
			for _, row := range rows {
				if matchesMemberSeat(row, other) && (len(ids) == 0 || ids[0] != row.GetString("profile")) {
					ids = append(ids, row.GetString("profile"))
				}
			}
		}
	}
	if len(ids) > 1 {
		return errMemberConflict
	}
	if len(ids) == 1 {
		return bindMemberSeat(tx, owner, ids[0], seat)
	}
	p, err := memberRecord(tx, "sharing_profiles", owner, "")
	if err != nil {
		return err
	}
	setMemberContact(p, seat)
	p.Set("label", seat.GetString("memberName"))
	if _, err := issueMemberKey(tx, p); err != nil {
		return err
	}
	return bindMemberSeat(tx, owner, p.Id, seat)
}

// Early renewal advances the editable bill, but access continues through the
// previous period. Never bridge gaps or borrow a previous occupant's bill.
func memberAccessStart(app core.App, seat *core.Record, today string) string {
	start := seat.GetString("startDate")
	membership := seat.GetString("membershipId")
	if start <= today || membership == "" || seat.GetString("status") != "active" {
		return start
	}
	bills, err := app.FindRecordsByFilter("sharing_receivables",
		"user={:owner} && membershipId={:membership} && status!='void' && periodEnd>={:today} && periodEnd<={:start} && periodStart<{:start}",
		"-periodEnd,periodStart", 0, 0, dbx.Params{"owner": seat.GetString("user"), "membership": membership, "today": today, "start": start})
	if err != nil {
		return start
	}
	cursor := start
	for _, bill := range bills {
		from := bill.GetString("periodStart")
		if bill.GetString("periodEnd") != cursor || !isValidDateOnly(from) || from >= cursor {
			continue
		}
		if bill.GetString("memberContact") != seat.GetString("contact") || bill.GetString("memberContactType") != seat.GetString("contactType") {
			continue
		}
		if seat.GetString("contact") == "" && bill.GetString("memberName") != seat.GetString("memberName") {
			continue
		}
		cursor = from
		if cursor <= today {
			return cursor
		}
	}
	// A verified carry-over covers the missing legacy period only. Later
	// renewals still need an unbroken chain back to that exact boundary.
	if until := seat.GetString("accessUntil"); until == cursor && today < until {
		if joined := seat.GetString("joinedAt"); isValidDateOnly(joined) && joined <= today {
			return joined
		}
	}
	return start
}
