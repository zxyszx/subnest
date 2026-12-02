package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/dbx"
)

func sharingBackupPayloadForTest(t *testing.T, f ledgerFixture, secrets bool) importPayload {
	t.Helper()
	snapshot, err := exportSharingBackup(f.app, f.user.Id, secrets)
	if err != nil {
		t.Fatal(err)
	}
	// Use the real JSON representation, as both browser and cloud ZIP restores do.
	raw, err := json.Marshal(snapshot)
	if err != nil {
		t.Fatal(err)
	}
	var portable sharingBackupSnapshot
	if err := json.Unmarshal(raw, &portable); err != nil {
		t.Fatal(err)
	}
	records, err := listOwnedSubscriptionRecords(f.app, f.user.Id)
	if err != nil {
		t.Fatal(err)
	}
	subs := []importSubscription{}
	for _, record := range records {
		raw, err := json.Marshal(subscriptionAPIFromRecord(record))
		if err != nil {
			t.Fatal(err)
		}
		var sub importSubscription
		if err := json.Unmarshal(raw, &sub); err != nil {
			t.Fatal(err)
		}
		if sub.Extra == nil {
			sub.Extra = map[string]interface{}{}
		}
		sub.Extra["import"] = map[string]interface{}{"source": "renewlet", "sourceId": record.Id, "confidence": "high"}
		subs = append(subs, sub)
	}
	return importPayload{Source: "renewlet", Subscriptions: subs, Sharing: &portable}
}
func TestSharingBackupRestoresRelationsMoneyCredentialsAndAuditToAnotherOwner(t *testing.T) {
	f := newLedgerFixture(t)
	plain, err := encodeSharingCredentialBundle(sharingCredentialBundle{Password: "backup-test-password", AdditionalCredential: &sharingAdditionalCredential{Name: "profile", Value: "test-pin"}})
	if err != nil {
		t.Fatal(err)
	}
	encrypted, err := encryptSharingCredential(f.app, plain)
	if err != nil {
		t.Fatal(err)
	}
	f.account.Set("encryptedCredentials", encrypted)
	if err := f.app.Save(f.account); err != nil {
		t.Fatal(err)
	}
	f.seat.Set("membershipId", "source-membership")
	if err := f.app.Save(f.seat); err != nil {
		t.Fatal(err)
	}
	bill := f.bill(t, "100", "0", "CNY", "pending")
	setSharingBillMemberSnapshot(bill, f.seat)
	if err := f.app.Save(bill); err != nil {
		t.Fatal(err)
	}

	if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, ledgerCommand(t, f, bill, "receive", "40", "backup-payment")); err != nil {
		t.Fatal(err)
	}
	if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, ledgerCommand(t, f, bill, "refund", "10", "backup-refund")); err != nil {
		t.Fatal(err)
	}
	saveInboxTestRecord(t, f.app, "sharing_expenses", map[string]interface{}{"user": f.user.Id, "sharingAccount": f.account.Id, "periodStart": "2099-01-01", "periodEnd": "2099-02-01", "dueDate": "2099-01-01", "amount": "2", "currency": "CNY", "status": "paid"})
	if err := rebuildSubscriptionDerivedStateForUser(f.app, f.user.Id, time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	registerRecordHooks(f.app)
	sub, err := f.app.FindRecordById("subscriptions", f.account.GetString("subscription"))
	if err != nil {
		t.Fatal(err)
	}
	sub.Set("familySharingEnabled", true)
	sub.Set("sharingLoginAccount", f.account.GetString("loginAccount"))
	sub.Set("sharingCapacity", 1)
	sub.Set("sharingEncryptedCredentials", encrypted)
	sub.Set("extra", map[string]interface{}{"familyVerification": map[string]interface{}{"mode": "none"}})
	if err := f.app.Save(sub); err != nil {
		t.Fatal(err)
	}
	payload := sharingBackupPayloadForTest(t, f, true)
	if err := validateSharingBackup(payload.Sharing); err != nil {
		t.Fatal(err)
	}
	target, _ := createRouteTestUser(t, f.app, "backup-destination")
	preview, err := previewImportPayload(f.app, target, payload, "replace", nil)
	if err != nil {
		t.Fatal(err)
	}
	if preview.SharingSummary == nil || preview.SharingSummary.Accounts != 1 || preview.SharingSummary.Receivables != 1 || preview.SharingSummary.Events != 2 {
		t.Fatalf("preview counts %#v", preview.SharingSummary)
	}
	if err := applyImportPayload(f.app, target, payload, "replace", nil); err != nil {
		t.Fatal(err)
	}
	accounts, err := f.app.FindAllRecords("sharing_accounts", dbx.HashExp{"user": target.Id})
	if err != nil || len(accounts) != 1 {
		t.Fatalf("accounts %d %v", len(accounts), err)
	}
	account := accounts[0]
	restoredSub, err := f.app.FindRecordById("subscriptions", account.GetString("subscription"))
	if err != nil || !restoredSub.GetBool("familySharingEnabled") || restoredSub.GetString("sharingEncryptedCredentials") == "" || restoredSub.GetString("sharingPasswordMask") == "" {
		t.Fatal("family sharing settings not restored")
	}

	if account.Id == f.account.Id || account.GetString("subscription") == f.account.GetString("subscription") {
		t.Fatal("source IDs reused")
	}
	restored, err := decryptSharingCredential(f.app, account.GetString("encryptedCredentials"))
	if err != nil || restored != plain {
		t.Fatal("credentials did not survive re-encryption")
	}
	if account.GetString("encryptedCredentials") == encrypted {
		t.Fatal("encrypted bytes copied without re-encryption")
	}
	bills, err := f.app.FindAllRecords("sharing_receivables", dbx.HashExp{"user": target.Id})
	if err != nil || len(bills) != 1 {
		t.Fatal("bill missing")
	}
	restoredBill := bills[0]
	if restoredBill.GetString("sharingAccount") != account.Id || restoredBill.GetString("paidAmount") != "40" || restoredBill.GetString("refundAmount") != "10" {
		t.Fatal("money or parent mapping lost")
	}
	seat, err := f.app.FindRecordById("sharing_seats", restoredBill.GetString("seat"))
	if seat != nil && (seat.GetString("membershipId") == "source-membership" || seat.GetString("membershipId") == "" || seat.GetString("membershipId") != restoredBill.GetString("membershipId") || restoredBill.GetString("memberName") != "Member") {
		t.Fatal("membership relationship did not survive ID remapping")
	}
	if err != nil || seat.GetString("user") != target.Id || seat.GetString("memberName") != "Member" {
		t.Fatal("member mapping lost")
	}
	balance, err := sharingBillRemaining(restoredBill)
	if err != nil || moneyUnitsToString(balance) != "70" {
		t.Fatal("restored balance changed")
	}
	events, err := f.app.FindAllRecords("sharing_ledger_events", dbx.HashExp{"user": target.Id})
	if err != nil || len(events) != 2 {
		t.Fatal("audit missing")
	}
	sourceDates := map[string]string{}
	for _, event := range payload.Sharing.Records["sharing_ledger_events"] {
		sourceDates[backupString(event.Fields, "requestId")] = backupString(event.Fields, "created")
	}
	for _, event := range events {
		if sourceDates[event.GetString("requestId")] != event.GetString("sourceCreatedAt") {
			t.Fatal("original audit timestamp changed")
		}
		if event.GetString("receivable") != restoredBill.Id {
			t.Fatal("audit points to source bill")
		}
	}
	// Repeating the same file does not duplicate any business records.
	account.Set("name", "Target account metadata preserved")
	if err := f.app.Save(account); err != nil {
		t.Fatal(err)
	}
	repeatPreview, err := previewImportPayload(f.app, target, payload, "replace", nil)
	if err != nil || repeatPreview.Summary.Replaces != 0 {
		t.Fatal("repeat restore must not rerun subscription projection")
	}
	if err := applyImportPayload(f.app, target, payload, "replace", nil); err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]int64{"sharing_accounts": 1, "sharing_seats": 1, "sharing_receivables": 1, "sharing_expenses": 1, "sharing_ledger_events": 2} {
		count, err := f.app.CountRecords(name, dbx.HashExp{"user": target.Id})
		if err != nil || count != want {
			t.Fatalf("repeat %s: %d %v", name, count, err)
		}
	}
	accountAfterRetry, _ := f.app.FindRecordById("sharing_accounts", account.Id)
	if accountAfterRetry.GetString("name") != "Target account metadata preserved" {
		t.Fatal("retry overwrote account metadata")
	}
	source, _ := f.app.FindRecordById("sharing_receivables", bill.Id)
	if source.GetString("paidAmount") != "40" {
		t.Fatal("source owner modified")
	}
}
func TestSharingBackupRejectsForeignFieldsBrokenReferencesAndExistingMoney(t *testing.T) {
	f := newLedgerFixture(t)
	f.bill(t, "100", "0", "CNY", "pending")
	payload := sharingBackupPayloadForTest(t, f, false)
	if _, err := previewImportPayload(f.app, f.user, payload, "replace", nil); err == nil {
		t.Fatal("restoring over existing finance allowed")
	}
	target, _ := createRouteTestUser(t, f.app, "backup-invalid-target")
	payload.Sharing.Records["sharing_receivables"][0].Fields["user"] = f.user.Id
	if err := validateSharingBackup(payload.Sharing); err == nil {
		t.Fatal("source owner field accepted")
	}
	delete(payload.Sharing.Records["sharing_receivables"][0].Fields, "user")
	payload.Sharing.Records["sharing_receivables"][0].Fields["seat"] = "missing-seat"
	if err := validateSharingBackup(payload.Sharing); err == nil {
		t.Fatal("missing member accepted")
	}
	// apply remains transactional even if callers bypass preview.
	if err := applyImportPayload(f.app, target, payload, "replace", nil); err == nil {
		t.Fatal("invalid restore succeeded")
	}
	count, _ := f.app.CountRecords("subscriptions", dbx.HashExp{"user": target.Id})
	if count != 0 {
		t.Fatal("failed restore left subscriptions behind")
	}
}
func TestSharingBackupSecretsAreOptInAndCloudExportKeepsTheFullBusinessLedger(t *testing.T) {
	f := newLedgerFixture(t)
	bill := f.bill(t, "100", "0", "CNY", "pending")
	if err := applySharingLedgerCommand(f.app, f.user.Id, bill.Id, ledgerCommand(t, f, bill, "receive", "10", "cloud-backup")); err != nil {
		t.Fatal(err)
	}
	encrypted, err := encryptSharingCredential(f.app, "backup-secret-test")
	if err != nil {
		t.Fatal(err)
	}
	f.account.Set("encryptedCredentials", encrypted)
	if err := f.app.Save(f.account); err != nil {
		t.Fatal(err)
	}
	snapshot, err := exportSharingBackup(f.app, f.user.Id, false)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(snapshot)
	if strings.Contains(string(raw), "backup-secret-test") || strings.Contains(string(raw), "encryptedCredentials") {
		t.Fatal("normal export contains credentials")
	}
	sub, err := f.app.FindRecordById("subscriptions", f.account.GetString("subscription"))
	if err != nil {
		t.Fatal(err)
	}
	sub.Set("familySharingEnabled", true)
	sub.Set("sharingCapacity", 1)
	sub.Set("sharingLoginAccount", "backup@example.test")
	sub.Set("sharingEncryptedCredentials", encrypted)
	sub.Set("sharingVerificationLink", "https://example.test/s/source-grant")
	sub.Set("extra", map[string]interface{}{"familyVerification": map[string]interface{}{"mode": "email", "mailboxId": "source-mailbox-id"}})
	if err := f.app.Save(sub); err != nil {
		t.Fatal(err)
	}
	bundle, err := buildCloudBackupExportBundle(f.app, f.user, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	portableJSON, _ := json.Marshal(bundle.Payload)
	if strings.Contains(string(portableJSON), "source-grant") || strings.Contains(string(portableJSON), "source-mailbox-id") {
		t.Fatal("cloud backup contains source verification grants")
	}
	data := bundle.Payload["data"].(map[string]interface{})
	shared, ok := data["sharing"].(*sharingBackupSnapshot)
	if !ok || len(shared.Records["sharing_ledger_events"]) != 1 {
		t.Fatal("cloud ZIP omitted audit")
	}
}

func TestSharingBackupFinalBatchResolvesSubscriptionsImportedInEarlierBatches(t *testing.T) {
	f := newLedgerFixture(t)
	f.bill(t, "100", "0", "CNY", "pending")
	payload := sharingBackupPayloadForTest(t, f, false)
	first := payload.Subscriptions[0]
	for i := 1; i < 201; i++ {
		sub := first
		sub.Name = fmt.Sprintf("Extra subscription %d", i)
		sub.Extra = map[string]interface{}{"import": map[string]interface{}{"source": "renewlet", "sourceId": fmt.Sprintf("extra-source-%d", i), "confidence": "high"}}
		payload.Subscriptions = append(payload.Subscriptions, sub)
	}
	target, _ := createRouteTestUser(t, f.app, "backup-batched-target")
	initial := payload
	initial.Subscriptions = payload.Subscriptions[:200]
	initial.Sharing = nil
	if err := applyImportPayload(f.app, target, initial, "skip", nil); err != nil {
		t.Fatal(err)
	}
	final := payload
	final.Subscriptions = payload.Subscriptions[200:]
	if _, err := previewImportPayload(f.app, target, final, "skip", nil); err != nil {
		t.Fatal(err)
	}
	if err := applyImportPayload(f.app, target, final, "skip", nil); err != nil {
		t.Fatal(err)
	}
	subs, _ := f.app.CountRecords("subscriptions", dbx.HashExp{"user": target.Id})
	if subs != 201 {
		t.Fatalf("missing subscription batch: %d", subs)
	}
	bills, _ := f.app.CountRecords("sharing_receivables", dbx.HashExp{"user": target.Id})
	if bills != 1 {
		t.Fatal("ledger from final batch lost")
	}
}
