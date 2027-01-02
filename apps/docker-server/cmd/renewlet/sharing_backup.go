package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/security"
)

// Business backup fields are explicit. Record owners, target IDs, sessions and
// verification grants are never accepted from the portable file.
var sharingBackupFields = map[string][]string{
	"sharing_accounts":      {"subscription", "name", "accountNumber", "loginAccount", "monthlyCost", "currency", "nextBillingDate", "paymentMethod", "cardLast4", "capacity", "status", "notes", "created", "sourceCreatedAt"},
	"sharing_seats":         {"membershipId", "sharingAccount", "seatNumber", "memberName", "contact", "contactType", "monthlyPrice", "currency", "billingMonths", "joinDatePending", "accessUntil", "joinedAt", "startDate", "expiresAt", "leaveAtExpiry", "status", "notes", "created", "sourceCreatedAt"},
	"sharing_receivables":   {"orderKind", "membershipId", "memberName", "memberContact", "memberContactType", "sharingAccount", "seat", "periodStart", "periodEnd", "dueDate", "amount", "paidAmount", "feeAmount", "refundAmount", "currency", "status", "paidAt", "notes", "created", "sourceCreatedAt"},
	"sharing_expenses":      {"sharingAccount", "periodStart", "periodEnd", "dueDate", "amount", "currency", "status", "paidAt", "notes", "created", "sourceCreatedAt"},
	"sharing_ledger_events": {"receivable", "requestId", "action", "amount", "reason", "replacementId", "commandHash", "created", "sourceCreatedAt"},
}
var sharingBackupOrder = []string{"sharing_accounts", "sharing_seats", "sharing_receivables", "sharing_expenses", "sharing_ledger_events"}

type sharingBackupRecord struct {
	FamilyEnabled bool                   `json:"familyEnabled,omitempty"`
	ID            string                 `json:"id"`
	Fields        map[string]interface{} `json:"fields"`
	// Plaintext credentials are exported only by the existing explicit secrets option.
	Credentials *string `json:"credentials,omitempty"`
}
type sharingBackupSnapshot struct {
	Version             int                              `json:"version"`
	IncludesCredentials bool                             `json:"includesCredentials"`
	Records             map[string][]sharingBackupRecord `json:"records"`
}
type sharingBackupCounts struct {
	Accounts            int  `json:"accounts"`
	Seats               int  `json:"seats"`
	Receivables         int  `json:"receivables"`
	Expenses            int  `json:"expenses"`
	Events              int  `json:"events"`
	IncludesCredentials bool `json:"includesCredentials"`
}

func sharingBackupSummary(snapshot *sharingBackupSnapshot) *sharingBackupCounts {
	if snapshot == nil {
		return nil
	}
	return &sharingBackupCounts{Accounts: len(snapshot.Records["sharing_accounts"]), Seats: len(snapshot.Records["sharing_seats"]), Receivables: len(snapshot.Records["sharing_receivables"]), Expenses: len(snapshot.Records["sharing_expenses"]), Events: len(snapshot.Records["sharing_ledger_events"]), IncludesCredentials: snapshot.IncludesCredentials}
}

func exportSharingBackup(app core.App, userID string, includeCredentials bool) (*sharingBackupSnapshot, error) {
	result := &sharingBackupSnapshot{Version: 1, IncludesCredentials: includeCredentials, Records: map[string][]sharingBackupRecord{}}
	err := app.RunInTransaction(func(tx core.App) error {
		for _, name := range sharingBackupOrder {
			rows, err := tx.FindRecordsByFilter(name, "user = {:user}", "created,id", 0, 0, dbx.Params{"user": userID})
			if err != nil {
				return err
			}
			records := make([]sharingBackupRecord, 0, len(rows))
			for _, row := range rows {
				item := sharingBackupRecord{ID: row.Id, Fields: map[string]interface{}{}}
				for _, key := range sharingBackupFields[name] {
					item.Fields[key] = row.Get(key)
				}
				if name == "sharing_accounts" {
					sub, err := tx.FindRecordById("subscriptions", row.GetString("subscription"))
					if err != nil {
						return err
					}
					item.FamilyEnabled = sub.GetBool("familySharingEnabled")
				}
				if includeCredentials && name == "sharing_accounts" {
					encrypted := row.GetString("encryptedCredentials")
					if sub, err := tx.FindRecordById("subscriptions", row.GetString("subscription")); err == nil && sub.GetBool("familySharingEnabled") {
						encrypted = sub.GetString("sharingEncryptedCredentials")
					}
					if encrypted != "" {
						plain, err := decryptSharingCredential(tx, encrypted)
						if err != nil {
							return fmt.Errorf("sharing credentials could not be exported: %w", err)
						}
						item.Credentials = &plain
					}
				}
				records = append(records, item)
			}
			result.Records[name] = records
		}
		return nil
	})
	if err == nil {
		err = validateSharingBackup(result)
	}
	return result, err
}

func handleSharingBackupExport(app core.App, e *core.RequestEvent) error {
	includeSecrets := e.Request.URL.Query().Get("includeSecrets") == "true"
	snapshot, err := exportSharingBackup(app, e.Auth.Id, includeSecrets)
	if err != nil {
		return e.InternalServerError("共享备份读取失败", err)
	}
	e.Response.Header().Set("Cache-Control", "no-store")
	return apiSuccessJSON(e, http.StatusOK, map[string]interface{}{"sharing": snapshot})
}

func backupString(fields map[string]interface{}, key string) string {
	value, _ := fields[key].(string)
	return value
}
func sharingBackupDigest(snapshot *sharingBackupSnapshot) string {
	raw, _ := json.Marshal(snapshot)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func validateSharingBackup(snapshot *sharingBackupSnapshot) error {
	if snapshot == nil {
		return nil
	}
	if snapshot.Version != 1 || len(snapshot.Records) != len(sharingBackupOrder) {
		return errors.New("共享备份版本或分区不完整")
	}
	index := map[string]map[string]sharingBackupRecord{}
	for _, name := range sharingBackupOrder {
		rows, ok := snapshot.Records[name]
		limit := 10000
		if name == "sharing_ledger_events" {
			limit = 50000
		}
		if !ok || len(rows) > limit {
			return fmt.Errorf("共享备份分区无效或超过恢复上限: %s", name)
		}
		allowed := map[string]bool{}
		for _, key := range sharingBackupFields[name] {
			allowed[key] = true
		}
		index[name] = map[string]sharingBackupRecord{}
		for _, row := range rows {
			if len(row.ID) < 1 || len(row.ID) > 128 || row.Fields == nil {
				return errors.New("共享备份记录编号无效")
			}
			if _, exists := index[name][row.ID]; exists {
				return errors.New("共享备份记录编号重复")
			}
			index[name][row.ID] = row
			required := map[string][]string{
				"sharing_accounts":      {"subscription", "name", "loginAccount", "monthlyCost", "currency", "nextBillingDate", "status"},
				"sharing_seats":         {"sharingAccount", "status"},
				"sharing_receivables":   {"sharingAccount", "seat", "periodStart", "periodEnd", "dueDate", "amount", "paidAmount", "feeAmount", "refundAmount", "currency", "status"},
				"sharing_expenses":      {"sharingAccount", "periodStart", "periodEnd", "dueDate", "amount", "currency", "status"},
				"sharing_ledger_events": {"receivable", "requestId", "action", "amount", "reason", "commandHash"},
			}
			for _, key := range required[name] {
				if backupString(row.Fields, key) == "" {
					return fmt.Errorf("sharing backup required field missing: %s.%s", name, key)
				}
			}
			if name == "sharing_accounts" || name == "sharing_seats" {
				key := "seatNumber"
				if name == "sharing_accounts" {
					key = "accountNumber"
				}
				value, ok := backupPositiveInteger(row.Fields[key])
				if !ok || value < 1 {
					return errors.New("sharing backup number invalid")
				}
				if name == "sharing_accounts" {
					capacity, ok := backupPositiveInteger(row.Fields["capacity"])
					if !ok || capacity > 100 {
						return errors.New("sharing backup capacity invalid")
					}
				}
			}
			if currency := backupString(row.Fields, "currency"); currency != "" {
				if len(currency) != 3 || currency[0] < 'A' || currency[0] > 'Z' || currency[1] < 'A' || currency[1] > 'Z' || currency[2] < 'A' || currency[2] > 'Z' {
					return errors.New("sharing backup currency invalid")
				}
			}
			enums := map[string]string{
				"sharing_accounts": "|active|paused|archived|", "sharing_seats": "|vacant|active|paused|archived|",
				"sharing_receivables": "|pending|partial|paid|overdue|waived|void|", "sharing_expenses": "|scheduled|paid|cancelled|",
				"sharing_ledger_events": "|receive|refund|fee|void|opening|correct_amount|correct_paid|",
			}
			enumKey := "status"
			if name == "sharing_ledger_events" {
				enumKey = "action"
			}
			if value := backupString(row.Fields, enumKey); strings.Contains(value, "|") || !strings.Contains(enums[name], "|"+value+"|") {
				return errors.New("sharing backup status invalid")
			}
			for key := range row.Fields {
				if !allowed[key] {
					return fmt.Errorf("共享备份包含不允许恢复的字段: %s", key)
				}
			}
			if row.Credentials != nil {
				if name != "sharing_accounts" || !snapshot.IncludesCredentials {
					return errors.New("共享凭据导入范围无效")
				}
				if _, err := decodeSharingCredentialBundle(*row.Credentials); err != nil {
					return errors.New("共享凭据格式无效")
				}
			}
			for _, key := range []string{"monthlyCost", "monthlyPrice", "amount", "paidAmount", "feeAmount", "refundAmount"} {
				if value, exists := row.Fields[key]; exists && value != nil && value != "" {
					text, ok := value.(string)
					if !ok {
						return errors.New("共享金额必须是十进制字符串")
					}
					if _, err := moneyUnits(text); err != nil {
						return err
					}
				}
			}
			for _, key := range []string{"accessUntil", "joinedAt", "startDate", "expiresAt", "periodStart", "periodEnd", "dueDate", "nextBillingDate"} {
				text := backupString(row.Fields, key)
				if text != "" {
					if _, err := time.Parse("2006-01-02", text); err != nil {
						return errors.New("共享账期日期无效")
					}
				}
			}
			if start, end := backupString(row.Fields, "periodStart"), backupString(row.Fields, "periodEnd"); start != "" && end != "" && start > end {
				return errors.New("共享账期起止顺序无效")
			}
		}
	}
	for _, name := range sharingBackupOrder {
		for _, row := range snapshot.Records[name] {
			for key, target := range map[string]string{"sharingAccount": "sharing_accounts", "seat": "sharing_seats", "receivable": "sharing_receivables", "replacementId": "sharing_receivables"} {
				if id := backupString(row.Fields, key); id != "" {
					if _, exists := index[target][id]; !exists {
						return errors.New("共享备份存在缺失的关联记录")
					}
				}
			}
			if name == "sharing_receivables" {
				seat := index["sharing_seats"][backupString(row.Fields, "seat")]
				if backupString(seat.Fields, "sharingAccount") != backupString(row.Fields, "sharingAccount") {
					return errors.New("账单与车位所属账号不一致")
				}
			}
		}
	}
	return nil
}

// Restore is intentionally additive: existing financial data is never overwritten.
// An identical successfully restored snapshot may be retried without writing again.
func restoreSharingBackup(app core.App, user *core.Record, snapshot *sharingBackupSnapshot) error {
	if snapshot == nil {
		return nil
	}
	if err := validateSharingBackup(snapshot); err != nil {
		return err
	}
	digest := sharingBackupDigest(snapshot)
	subscriptions, err := listOwnedSubscriptionRecords(app, user.Id)
	if err != nil {
		return err
	}
	matches := existingSubscriptionMatches(subscriptions)
	subscriptionIDs := map[string]string{}
	for _, account := range snapshot.Records["sharing_accounts"] {
		source := backupString(account.Fields, "subscription")
		record := matches.ByKey[importKeyString(importKey{Source: "renewlet", SourceID: source})]
		if record == nil {
			return fmt.Errorf("共享账号引用的订阅尚未导入: %s", source)
		}
		subscriptionIDs[source] = record.Id
	}
	mapping := map[string]map[string]string{}
	skipAccounts := map[string]bool{}
	for _, name := range sharingBackupOrder {
		mapping[name] = map[string]string{}
	}
	for _, source := range snapshot.Records["sharing_accounts"] {
		existing, err := app.FindRecordsByFilter("sharing_accounts", "user = {:user} && subscription = {:subscription}", "", 0, 0, dbx.Params{"user": user.Id, "subscription": subscriptionIDs[backupString(source.Fields, "subscription")]})
		if err != nil {
			return err
		}
		for _, record := range existing {
			if record.GetString("backupSourceId") == source.ID && record.GetString("backupDigest") == digest {
				mapping["sharing_accounts"][source.ID] = record.Id
				skipAccounts[source.ID] = true
				break
			}
		}
		if !skipAccounts[source.ID] && len(existing) > 0 {
			return errors.New("目标订阅已有共享数据，不能覆盖账务；请恢复到空白账号或新安装")
		}
	}
	membershipIDs := map[string]string{}
	for _, name := range []string{"sharing_seats", "sharing_receivables"} {
		for _, row := range snapshot.Records[name] {
			if old := backupString(row.Fields, "membershipId"); old != "" && membershipIDs[old] == "" {
				membershipIDs[old] = security.RandomStringWithAlphabet(24, "abcdefghijklmnopqrstuvwxyz0123456789")
			}
		}
	}
	// Allocate all IDs before writes so replacement-bill references remain valid.
	for _, name := range sharingBackupOrder {
		collection, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			return err
		}
		for _, source := range snapshot.Records[name] {
			if _, exists := mapping[name][source.ID]; !exists {
				record := core.NewRecord(collection)
				record.Id = security.RandomStringWithAlphabet(15, "abcdefghijklmnopqrstuvwxyz0123456789")
				mapping[name][source.ID] = record.Id
			}
		}
	}
	billAccounts := map[string]string{}
	for _, row := range snapshot.Records["sharing_receivables"] {
		billAccounts[row.ID] = backupString(row.Fields, "sharingAccount")
	}
	for _, name := range sharingBackupOrder {
		collection, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			return err
		}
		for _, source := range snapshot.Records[name] {
			sourceAccount := backupString(source.Fields, "sharingAccount")
			if name == "sharing_accounts" {
				sourceAccount = source.ID
			}
			if name == "sharing_ledger_events" {
				sourceAccount = billAccounts[backupString(source.Fields, "receivable")]
			}
			if skipAccounts[sourceAccount] {
				continue
			}
			record := core.NewRecord(collection)
			record.Id = mapping[name][source.ID]
			record.Set("user", user.Id)
			for key, value := range source.Fields {
				switch key {
				case "membershipId":
					value = membershipIDs[backupString(source.Fields, key)]
				case "subscription":
					value = subscriptionIDs[backupString(source.Fields, key)]
				case "sharingAccount":
					value = mapping["sharing_accounts"][backupString(source.Fields, key)]
				case "seat":
					value = mapping["sharing_seats"][backupString(source.Fields, key)]
				case "receivable", "replacementId":
					if old := backupString(source.Fields, key); old != "" {
						value = mapping["sharing_receivables"][old]
					}
				}
				record.Set(key, value)
			}
			originalCreated := backupString(source.Fields, "sourceCreatedAt")
			if originalCreated == "" {
				originalCreated = backupString(source.Fields, "created")
			}
			record.Set("sourceCreatedAt", originalCreated)
			if name == "sharing_accounts" {
				record.Set("backupSourceId", source.ID)
				record.Set("backupDigest", digest)
				if source.Credentials != nil {
					encrypted, err := encryptSharingCredential(app, *source.Credentials)
					if err != nil {
						return err
					}
					record.Set("encryptedCredentials", encrypted)
				}
			}
			if err := app.Save(record); err != nil {
				return fmt.Errorf("共享备份恢复失败 (%s): %w", name, err)
			}
		}
	}
	// Enable the restored family projection only after its complete ledger exists.
	patched := map[string]bool{}
	for _, source := range snapshot.Records["sharing_accounts"] {
		if skipAccounts[source.ID] || !source.FamilyEnabled {
			continue
		}
		subID := subscriptionIDs[backupString(source.Fields, "subscription")]
		if patched[subID] {
			continue
		}
		patched[subID] = true
		sub, err := app.FindRecordById("subscriptions", subID)
		if err != nil {
			return err
		}
		account, err := app.FindRecordById("sharing_accounts", mapping["sharing_accounts"][source.ID])
		if err != nil {
			return err
		}
		sub.Set("familySharingEnabled", true)
		sub.Set("sharingLoginAccount", account.GetString("loginAccount"))
		sub.Set("sharingCapacity", account.GetInt("capacity"))
		sub.Set("sharingEncryptedCredentials", account.GetString("encryptedCredentials"))
		metadata := sharingCredentialMetadata{}
		if source.Credentials != nil {
			bundle, err := decodeSharingCredentialBundle(*source.Credentials)
			if err != nil {
				return err
			}
			metadata.PasswordMask = maskSharingPassword(bundle.Password)
			if bundle.AdditionalCredential != nil {
				metadata.AdditionalCredential = &sharingCredentialMetadataItem{Name: bundle.AdditionalCredential.Name, ValueMask: maskAdditionalCredential(bundle.AdditionalCredential.Value)}
			}
		}
		encodedMetadata, err := encodeSharingCredentialMetadata(metadata)
		if err != nil {
			return err
		}
		sub.Set("sharingPasswordMask", encodedMetadata)
		sub.Set("sharingVerificationLink", "")
		extra := map[string]interface{}{}
		if err := sub.UnmarshalJSONField("extra", &extra); err != nil {
			return err
		}
		if extra == nil {
			extra = map[string]interface{}{}
		}
		extra["familyVerification"] = map[string]interface{}{"mode": "none"}
		sub.Set("extra", extra)
		if err := normalizeSubscriptionRecordWithApp(app, sub); err != nil {
			return err
		}
		extraJSON, err := json.Marshal(extra)
		if err != nil {
			return err
		}
		// The complete sharing projection has already been restored. Restrict this
		// update to family settings so normal Save hooks cannot regenerate seats
		// or replace archived account metadata from a live subscription projection.
		_, err = app.DB().Update("subscriptions", dbx.Params{
			"familySharingEnabled": true, "sharingLoginAccount": sub.GetString("sharingLoginAccount"),
			"sharingCapacity": sub.GetInt("sharingCapacity"), "sharingEncryptedCredentials": sub.GetString("sharingEncryptedCredentials"),
			"sharingVerificationLink": "", "sharingPasswordMask": encodedMetadata, "extra": string(extraJSON),
		}, dbx.HashExp{"id": sub.Id, "user": user.Id}).Execute()
		if err != nil {
			return err
		}
		if err := upsertSubscriptionListProjection(app, sub); err != nil {
			return err
		}
	}
	// Portable business data never restores source-instance share tokens or grants.
	return nil
}

func validateSharingBackupTargets(app core.App, user *core.Record, payload importPayload) error {
	if payload.Sharing == nil {
		return nil
	}
	rows, err := listOwnedSubscriptionRecords(app, user.Id)
	if err != nil {
		return err
	}
	matches := existingSubscriptionMatches(rows)
	available := map[string]bool{}
	for _, sub := range rows {
		available[sub.Id] = true
		if key, err := importKeyFromExtra(subscriptionAPIFromRecord(sub).Extra); err == nil && key.Source == "renewlet" {
			available[key.SourceID] = true
		}
	}
	for _, sub := range payload.Subscriptions {
		key, err := importKeyFromExtra(sub.Extra)
		if err != nil {
			return err
		}
		if key.Source == "renewlet" {
			available[key.SourceID] = true
		}
	}
	digest := sharingBackupDigest(payload.Sharing)
	for _, account := range payload.Sharing.Records["sharing_accounts"] {
		source := backupString(account.Fields, "subscription")
		if !available[source] {
			return errors.New("共享备份缺少对应订阅，不能恢复不完整关系")
		}
		destination := matches.ByKey[importKeyString(importKey{Source: "renewlet", SourceID: source})]
		if destination == nil {
			continue
		}
		existing, err := app.FindRecordsByFilter("sharing_accounts", "user = {:user} && subscription = {:subscription}", "", 0, 0, dbx.Params{"user": user.Id, "subscription": destination.Id})
		if err != nil {
			return err
		}
		identical := false
		for _, record := range existing {
			if record.GetString("backupSourceId") == account.ID && record.GetString("backupDigest") == digest {
				identical = true
				break
			}
		}
		if len(existing) > 0 && !identical {
			return errors.New("目标订阅已有共享数据，不能覆盖账务；请恢复到空白账号或新安装")
		}
	}
	return nil
}

func backupPositiveInteger(value interface{}) (int64, bool) {
	switch number := value.(type) {
	case int:
		return int64(number), number > 0
	case float64:
		if number > 0 && number <= 1e12 && number == float64(int64(number)) {
			return int64(number), true
		}
	}
	return 0, false
}

func ensureSharingBackupMetadata(app core.App) error {
	for _, name := range sharingBackupOrder {
		collection, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			return err
		}
		if collection.Fields.GetByName("sourceCreatedAt") != nil {
			continue
		}
		collection.Fields.Add(&core.TextField{Name: "sourceCreatedAt", Max: 40})
		if err := app.Save(collection); err != nil {
			return err
		}
	}
	return nil
}
