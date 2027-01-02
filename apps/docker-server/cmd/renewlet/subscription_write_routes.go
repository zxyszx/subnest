package main

import (
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

func handleSubscriptionCreate(app core.App, e *core.RequestEvent) error {
	locale := requestLocale(e.Request)
	body, err := decodeStrictJSON[subscriptionWriteRequest](e.Request, locale)
	if err != nil {
		return e.BadRequestError(validationErrorMessage(locale, "common.invalidRequestBody", err), err)
	}
	collection, err := app.FindCollectionByNameOrId("subscriptions")
	if err != nil {
		return e.InternalServerError(serverText(locale, "common.internalError"), err)
	}
	record := core.NewRecord(collection)
	record.Set("user", e.Auth.Id)
	if err := applySubscriptionWriteRequest(app, record, body, true); err != nil {
		return e.BadRequestError(validationErrorMessage(locale, "common.invalidRequestBody", err), err)
	}
	if err := validateUniqueSubscriptionPlatformAccount(app, record); err != nil {
		return e.BadRequestError(validationErrorMessage(locale, "common.invalidRequestBody", err), err)
	}
	if err := app.Save(record); err != nil {
		return e.BadRequestError(validationErrorMessage(locale, "common.invalidRequestBody", err), err)
	}
	return apiSuccessJSON(e, http.StatusCreated, subscriptionResponse{Subscription: subscriptionAPIFromRecord(record)})
}

func handleSubscriptionUpdate(app core.App, e *core.RequestEvent) error {
	locale := requestLocale(e.Request)
	body, err := decodeStrictJSON[subscriptionWriteRequest](e.Request, locale)
	if err != nil {
		return e.BadRequestError(validationErrorMessage(locale, "common.invalidRequestBody", err), err)
	}
	if !body.HasChanges() {
		return e.BadRequestError(serverText(locale, "common.invalidRequestParameters"), nil)
	}
	record, err := findOwnedSubscription(app, e)
	if err != nil {
		return e.NotFoundError(serverText(locale, "subscription.notFound"), err)
	}
	previousFamilyEnabled := record.GetBool("familySharingEnabled")
	previousVerification := familyVerificationBindingKey(record)
	previousWindow := familyMailboxWindow(record)
	_, previousFolders := familyMailbox(record)
	originalVersion := record.GetString("updated")
	if previousFamilyEnabled && body.FamilySharing.Set && (body.FamilySharing.Null || !body.FamilySharing.Value.Enabled) {
		occupiedSeats, countErr := occupiedSharingSeatsForSubscription(app, e.Auth.Id, record.Id)
		if countErr != nil {
			return e.InternalServerError(serverText(locale, "common.internalError"), countErr)
		}
		if occupiedSeats > 0 {
			return apiErrorJSON(e, http.StatusConflict, "FAMILY_SHARING_OCCUPIED_SEATS", "Set every sharing seat to vacant before disabling family sharing.", map[string]int{"occupiedSeats": occupiedSeats})
		}
	}
	if err := applySubscriptionWriteRequest(app, record, body, false); err != nil {
		return e.BadRequestError(validationErrorMessage(locale, "common.invalidRequestBody", err), err)
	}
	if err := validateUniqueSubscriptionPlatformAccount(app, record); err != nil {
		return e.BadRequestError(validationErrorMessage(locale, "common.invalidRequestBody", err), err)
	}
	mailbox, folders := familyMailbox(record)
	var changes []scopeChange
	updateScope := previousFamilyEnabled && record.GetBool("familySharingEnabled") && familyVerificationMode(record) == "email" && mailbox != "" && previousVerification == familyVerificationBindingKey(record) && (!slices.Equal(previousFolders, folders) || previousWindow != familyMailboxWindow(record))
	if updateScope {
		if len(folders) == 0 {
			return e.BadRequestError("请选择授权文件夹", nil)
		}
		changes, err = prepareScope(app, record)
		if err != nil {
			cleanupScope(app, e.Auth.Id, changes, false)
			return e.BadRequestError("更新授权失败，已保留原范围", err)
		}
	}
	committed := false
	defer func() { cleanupScope(app, e.Auth.Id, changes, committed) }()
	if err := app.RunInTransaction(func(txApp core.App) error {
		current, err := txApp.FindRecordById("subscriptions", record.Id)
		if err != nil || current.GetString("updated") != originalVersion {
			return errors.New("subscription changed")
		}
		if updateScope {
			if err := applyScope(txApp, record, changes); err != nil {
				return err
			}
		}
		nextVerification := familyVerificationBindingKey(record)
		if previousFamilyEnabled && (!record.GetBool("familySharingEnabled") || previousVerification != nextVerification) {
			if _, err := txApp.DB().NewQuery("UPDATE sharing_totp_links SET revoked=1 WHERE user={:user} AND accountId IN (SELECT id FROM sharing_accounts WHERE user={:user} AND subscription={:sub})").Bind(dbx.Params{"user": record.GetString("user"), "sub": record.Id}).Execute(); err != nil {
				return err
			}
			if err := revokeInboxSubscriptionLinks(txApp, record.GetString("user"), record.Id); err != nil {
				return err
			}
		}
		return txApp.Save(record)
	}); err != nil {
		return e.BadRequestError(validationErrorMessage(locale, "common.invalidRequestBody", err), err)
	}
	committed = true
	if body.FamilySharing.Set && record.GetBool("familySharingEnabled") && familyVerificationMode(record) == "email" && mailbox != "" && len(folders) > 0 {
		syncScopedInboxSeats(app, record, ensureMemberInboxLink)
	}
	return apiSuccessJSON(e, http.StatusOK, subscriptionResponse{Subscription: subscriptionAPIFromRecord(record)})
}

func validateUniqueSubscriptionPlatformAccount(app core.App, record *core.Record) error {
	platformName := strings.TrimSpace(record.GetString("platformName"))
	if platformName == "__unbound__" {
		platformName = ""
	} else if platformName == "" {
		platformName = strings.TrimSpace(record.GetString("name"))
	}
	accountNumber := record.GetInt("accountNumber")
	if accountNumber <= 0 {
		accountNumber = 1
	}
	duplicate, _ := app.FindFirstRecordByFilter(
		"subscriptions",
		"user = {:user} && platformName = {:platformName} && accountNumber = {:accountNumber} && id != {:id}",
		dbx.Params{
			"user":          record.GetString("user"),
			"platformName":  platformName,
			"accountNumber": accountNumber,
			"id":            record.Id,
		},
	)
	if duplicate != nil {
		return errors.New("SUBSCRIPTION_PLATFORM_ACCOUNT_NUMBER_CONFLICT")
	}
	return nil
}

func handleSubscriptionDelete(app core.App, e *core.RequestEvent) error {
	record, err := findOwnedSubscription(app, e)
	if err != nil {
		return e.NotFoundError(serverText(requestLocale(e.Request), "subscription.notFound"), err)
	}
	if err := app.RunInTransaction(func(txApp core.App) error {
		txRecord, err := txApp.FindRecordById("subscriptions", record.Id)
		if err != nil {
			return err
		}
		if err := revokeInboxSubscriptionLinks(txApp, txRecord.GetString("user"), txRecord.Id); err != nil {
			return err
		}
		if err := deleteSharingProjectionForSubscription(txApp, txRecord); err != nil {
			return err
		}
		return txApp.Delete(txRecord)
	}); err != nil {
		return e.BadRequestError(serverText(requestLocale(e.Request), "common.invalidRequestParameters"), err)
	}
	return apiEmptySuccessJSON(e, http.StatusOK)
}

func handleSubscriptionFamilyCredentials(app core.App, e *core.RequestEvent) error {
	record, err := findOwnedSubscription(app, e)
	if err != nil || !record.GetBool("familySharingEnabled") {
		return e.NotFoundError(serverText(requestLocale(e.Request), "subscription.notFound"), err)
	}
	plaintext, err := decryptSharingCredential(app, record.GetString("sharingEncryptedCredentials"))
	if err != nil {
		return e.NotFoundError(serverText(requestLocale(e.Request), "subscription.notFound"), err)
	}
	credentials, err := decodeSharingCredentialBundle(plaintext)
	if err != nil {
		return e.NotFoundError(serverText(requestLocale(e.Request), "subscription.notFound"), err)
	}
	e.Response.Header().Set("Cache-Control", "no-store")
	return apiSuccessJSON(e, http.StatusOK, sharingCredentialsResponse{Password: credentials.Password, AdditionalCredential: credentials.AdditionalCredential})
}

// Sharing records intentionally do not use native cascade deletes so that a
// relation cannot remove financial history unexpectedly. A subscription delete
// is the one explicit exception: its derived sharing projection must be removed
// in the same transaction, otherwise the sharing page would expose an orphan.
func deleteSharingProjectionForSubscription(app core.App, subscription *core.Record) error {
	accounts, err := app.FindRecordsByFilter(
		"sharing_accounts",
		"user = {:user} && subscription = {:subscription}",
		"",
		500,
		0,
		dbx.Params{"user": subscription.GetString("user"), "subscription": subscription.Id},
	)
	if err != nil {
		return err
	}
	for _, account := range accounts {
		accountID := account.Id
		for _, collection := range []string{"sharing_ledger_events", "sharing_receivables", "sharing_expenses", "sharing_seats"} {
			filter := "user = {:user} && sharingAccount = {:account}"
			if collection == "sharing_ledger_events" {
				filter = "user = {:user} && receivable.sharingAccount = {:account}"
			}
			rows, err := app.FindRecordsByFilter(
				collection,
				filter,
				"",
				0,
				0,
				dbx.Params{"user": subscription.GetString("user"), "account": accountID},
			)
			if err != nil {
				return err
			}
			for _, row := range rows {
				if err := app.Delete(row); err != nil {
					return err
				}
			}
		}
		if err := app.Delete(account); err != nil {
			return err
		}
	}
	return nil
}
