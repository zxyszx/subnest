package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

type sharedInboxLinkRequest struct {
	PreserveURL   bool     `json:"preserveUrl"`
	ReplaceLinkID string   `json:"replaceLinkId"`
	SeatID        string   `json:"seatId"`
	MailboxID     string   `json:"mailboxId"`
	FolderIDs     []string `json:"folderIds"`
	WindowMinutes int      `json:"windowMinutes"`
	ExpiresAt     *string  `json:"expiresAt"`
}

type sharedInboxLinkResponse struct {
	SeatID         string   `json:"seatId"`
	ID             string   `json:"id"`
	ShortURL       string   `json:"shortUrl"`
	MailboxID      string   `json:"mailboxId"`
	MailboxAddress string   `json:"mailboxAddress"`
	FolderIDs      []string `json:"folderIds"`
	WindowMinutes  int      `json:"windowMinutes"`
	ExpiresAt      *string  `json:"expiresAt"`
	Status         string   `json:"status"`
	CreatedAt      string   `json:"createdAt"`
	UpdatedAt      string   `json:"updatedAt"`
}

type newszxcnGrantResponse struct {
	ID string `json:"id"`
}

func handleSharedInboxLinks(app core.App, e *core.RequestEvent) error {
	records, err := app.FindRecordsByFilter("shared_inbox_links", "user = {:user}", "-created", 0, 0, map[string]any{"user": e.Auth.Id})
	if err != nil {
		return e.InternalServerError("load shared inbox links failed", err)
	}
	links := make([]sharedInboxLinkResponse, 0, len(records))
	syncedMailboxes := map[string]bool{}
	for _, record := range records {

		link, err := sharedInboxLinkFromRecord(app, e.Request, record)
		if err != nil {
			return e.InternalServerError("shared inbox link decryption failed", err)
		}
		mailboxKey := strings.ToLower(strings.TrimSpace(link.MailboxAddress))
		if link.SeatID == "" && link.Status == "active" && !syncedMailboxes[mailboxKey] {
			if err := syncSharedInboxLinkToSubscriptions(app, e.Auth.Id, link.MailboxID, link.MailboxAddress, "", link.ShortURL); err != nil {
				return e.InternalServerError("sync shared inbox link failed", err)
			}
			syncedMailboxes[mailboxKey] = true
		}
		links = append(links, link)
	}
	return apiSuccessJSON(e, http.StatusOK, map[string]any{"links": links})
}

func handleSharedInboxLinkCreate(app core.App, e *core.RequestEvent) error {
	body, err := decodeStrictJSON[sharedInboxLinkRequest](e.Request, requestLocale(e.Request))
	if err != nil {
		return err
	}
	body.MailboxID = strings.TrimSpace(body.MailboxID)
	body.SeatID = strings.TrimSpace(body.SeatID)
	if len(body.SeatID) > 256 {
		return e.BadRequestError("车位编号无效", nil)
	}
	if body.MailboxID == "" || len(body.FolderIDs) == 0 {
		return e.BadRequestError("请选择邮箱和至少一个文件夹", nil)
	}
	if body.WindowMinutes != 30 && body.WindowMinutes != 60 && body.WindowMinutes != 360 && body.WindowMinutes != 1440 && body.WindowMinutes != 10080 {
		return e.BadRequestError("邮件范围无效", nil)
	}
	if body.ExpiresAt != nil {
		value := strings.TrimSpace(*body.ExpiresAt)
		parsed, parseErr := time.Parse(time.RFC3339, value)
		if parseErr != nil || !parsed.After(time.Now().UTC()) {
			return e.BadRequestError("链接到期时间无效", nil)
		}
		body.ExpiresAt = &value
	}
	mailboxes, err := fetchNewSzxcn[newszxcnMailbox](app, e.Auth.Id, "/api/open/v1/subnest/mailboxes")
	if err != nil {
		return apiErrorJSON(e, http.StatusBadGateway, "NEWSZXCN_UPSTREAM_FAILED", "无法读取 NewSzxcn 邮箱", err)
	}
	var mailbox *newszxcnMailbox
	for index := range mailboxes {
		if mailboxes[index].ID == body.MailboxID {
			mailbox = &mailboxes[index]
			break
		}
	}
	if mailbox == nil {
		return e.BadRequestError("邮箱不存在", nil)
	}
	var seatVersion string
	if body.SeatID != "" {
		seatVersion, err = inboxSeatVersion(app, e.Auth.Id, body.SeatID, body.MailboxID, mailbox.Address)
		if err != nil {
			return e.BadRequestError("车位不存在、未启用合租或邮箱不匹配", nil)
		}
	}
	var replacement *core.Record
	if body.ReplaceLinkID != "" {
		replacement, err = app.FindRecordById("shared_inbox_links", body.ReplaceLinkID)
		if err != nil || replacement.GetString("user") != e.Auth.Id || replacement.GetString("status") != "active" || replacement.GetString("mailboxId") != body.MailboxID || replacement.GetString("seatId") != body.SeatID {
			return e.BadRequestError("待重置链接已变更，请刷新后重试", nil)
		}
	}
	if body.PreserveURL {
		expiry := ""
		if body.ExpiresAt != nil {
			expiry = *body.ExpiresAt
		}
		if replacement == nil || replacement.GetString("expiresAt") != expiry || !strings.EqualFold(replacement.GetString("mailboxAddress"), mailbox.Address) {
			return e.BadRequestError("授权已变更，请刷新后重试", nil)
		}
	}
	if existing, _ := app.FindFirstRecordByFilter("shared_inbox_links", "user = {:user} && mailboxId = {:mailbox} && (seatId = {:seat} || (seatId = null && {:seat} = '')) && status = 'active'", map[string]any{"user": e.Auth.Id, "mailbox": body.MailboxID, "seat": body.SeatID}); existing != nil && (replacement == nil || existing.Id != replacement.Id) {
		return apiErrorJSON(e, http.StatusConflict, "SHARE_ALREADY_ACTIVE", "该邮箱已开启分享，请先管理现有链接", nil)
	}

	externalGrantID := "subnest_" + randomURLToken(18)
	grantPayload := map[string]any{"externalGrantId": externalGrantID, "mailboxId": body.MailboxID, "folderIds": body.FolderIDs, "windowMinutes": body.WindowMinutes}
	if body.ExpiresAt != nil {
		grantPayload["expiresAt"] = *body.ExpiresAt
	}
	grantRaw, err := requestNewSzxcn(app, e.Auth.Id, http.MethodPost, "/api/open/v1/subnest/grants", grantPayload)
	if err != nil {
		return apiErrorJSON(e, http.StatusBadGateway, "NEWSZXCN_UPSTREAM_FAILED", "创建邮箱授权失败", err)
	}
	var grant newszxcnGrantResponse
	if err := json.Unmarshal(grantRaw, &grant); err != nil || strings.TrimSpace(grant.ID) == "" {
		return apiErrorJSON(e, http.StatusBadGateway, "NEWSZXCN_INVALID_RESPONSE", "邮箱授权响应无效", err)
	}

	shortKey := randomURLToken(24)
	encryptedKey, err := encryptSharingCredential(app, shortKey)
	if err != nil {
		_, _ = requestNewSzxcn(app, e.Auth.Id, http.MethodDelete, "/api/open/v1/subnest/grants/"+url.PathEscape(grant.ID), nil)
		return e.InternalServerError("short link encryption failed", err)
	}
	var record *core.Record
	shortURL := externalRequestURL(e.Request, "/s/"+shortKey, nil)
	if err := app.RunInTransaction(func(txApp core.App) error {
		if body.SeatID != "" {
			currentVersion, err := inboxSeatVersion(txApp, e.Auth.Id, body.SeatID, body.MailboxID, mailbox.Address)
			if err != nil || currentVersion != seatVersion {
				return fmt.Errorf("seat changed during link creation")
			}
		}
		if replacement != nil {
			current, findErr := txApp.FindRecordById("shared_inbox_links", replacement.Id)
			if findErr != nil || current.GetString("grantId") != replacement.GetString("grantId") || current.GetString("status") != "active" || current.GetString("user") != e.Auth.Id || current.GetString("seatId") != body.SeatID || current.GetString("mailboxId") != body.MailboxID {
				return errors.New("link changed")
			}
			record = current
		}
		if !body.PreserveURL {
			if err := replaceSharedInboxLink(txApp, e.Auth.Id, body); err != nil {
				return err
			}

			collection, err := txApp.FindCollectionByNameOrId("shared_inbox_links")
			if err != nil {
				return err
			}
			record = core.NewRecord(collection)
			record.Set("user", e.Auth.Id)
			record.Set("seatId", body.SeatID)
			record.Set("shortKeyHash", tokenHash(shortKey))
			record.Set("shortKeyCiphertext", encryptedKey)
		}
		record.Set("grantId", grant.ID)
		record.Set("externalGrantId", externalGrantID)
		record.Set("mailboxId", body.MailboxID)
		record.Set("mailboxAddress", mailbox.Address)
		record.Set("folderIds", body.FolderIDs)
		record.Set("windowMinutes", body.WindowMinutes)
		if body.ExpiresAt != nil {
			record.Set("expiresAt", *body.ExpiresAt)
		}
		record.Set("status", "active")
		if err := txApp.Save(record); err != nil {
			return err
		}
		if body.SeatID != "" {
			return validateInboxSeat(txApp, e.Auth.Id, body.SeatID, body.MailboxID, mailbox.Address)
		}
		if body.PreserveURL {
			return nil
		}
		return syncSharedInboxLinkToSubscriptions(txApp, e.Auth.Id, body.MailboxID, mailbox.Address, "", shortURL)
	}); err != nil {
		_, _ = requestNewSzxcn(app, e.Auth.Id, http.MethodDelete, "/api/open/v1/subnest/grants/"+url.PathEscape(grant.ID), nil)
		return e.InternalServerError("save shared inbox link failed", err)
	}
	if replacement != nil {
		// Local authorization already rejects the old URL. Upstream grant cleanup
		// must not turn a committed successful reset into a misleading failure.
		if _, cleanupErr := requestNewSzxcn(app, e.Auth.Id, http.MethodDelete, "/api/open/v1/subnest/grants/"+url.PathEscape(replacement.GetString("grantId")), nil); cleanupErr != nil {
			app.Logger().Warn("shared inbox old grant cleanup failed", "linkId", replacement.Id)
		}
	}
	link, err := sharedInboxLinkFromRecord(app, e.Request, record)
	if err != nil {
		return e.InternalServerError("short link decryption failed", err)
	}
	return apiSuccessJSON(e, http.StatusCreated, map[string]any{"link": link})
}

func handleSharedInboxLinkRevoke(app core.App, e *core.RequestEvent) error {
	id := strings.TrimSpace(e.Request.PathValue("id"))
	record, err := app.FindRecordById("shared_inbox_links", id)
	if err != nil || record.GetString("user") != e.Auth.Id || record.GetString("status") != "active" {
		return e.NotFoundError("短链接不存在", nil)
	}
	if _, err := requestNewSzxcn(app, e.Auth.Id, http.MethodDelete, "/api/open/v1/subnest/grants/"+url.PathEscape(record.GetString("grantId")), nil); err != nil {
		return apiErrorJSON(e, http.StatusBadGateway, "NEWSZXCN_UPSTREAM_FAILED", "撤销邮箱授权失败", err)
	}
	oldLink, err := sharedInboxLinkFromRecord(app, e.Request, record)
	if err != nil {
		return e.InternalServerError("short link decryption failed", err)
	}
	if err := app.RunInTransaction(func(txApp core.App) error {
		txRecord, findErr := txApp.FindRecordById("shared_inbox_links", record.Id)
		if findErr != nil {
			return findErr
		}
		txRecord.Set("status", "revoked")
		if saveErr := txApp.Save(txRecord); saveErr != nil {
			return saveErr
		}
		if record.GetString("seatId") != "" {
			return nil
		}
		return syncSharedInboxLinkToSubscriptions(txApp, e.Auth.Id, record.GetString("mailboxId"), record.GetString("mailboxAddress"), oldLink.ShortURL, "")
	}); err != nil {
		return e.InternalServerError("revoke shared inbox link failed", err)
	}
	return apiEmptySuccessJSON(e, http.StatusOK)
}

// Keep subscription quick actions on the same short URL as the managed mailbox.
// User ownership and mailbox matching are checked again here even though callers
// are authenticated, because this mutates every matching subscription at once.
func syncSharedInboxLinkToSubscriptions(app core.App, userID, mailboxID, mailboxAddress, expectedOldURL, newURL string) error {
	mailboxAddress = strings.TrimSpace(mailboxAddress)
	if mailboxAddress == "" {
		return nil
	}
	const pageSize = 200
	for offset := 0; ; offset += pageSize {
		records, err := app.FindRecordsByFilter("subscriptions", "user = {:user} && familySharingEnabled = true", "id", pageSize, offset, map[string]any{"user": userID})
		if err != nil {
			return err
		}
		for _, subscription := range records {
			if _, folders := familyMailbox(subscription); len(folders) > 0 || !familyVerificationMailboxMatches(subscription, mailboxID, mailboxAddress) {
				continue
			}
			if expectedOldURL != "" && strings.TrimSpace(subscription.GetString("sharingVerificationLink")) != expectedOldURL {
				continue
			}
			if strings.TrimSpace(subscription.GetString("sharingVerificationLink")) == newURL {
				continue
			}
			subscription.Set("sharingVerificationLink", newURL)
			if err := app.Save(subscription); err != nil {
				return err
			}
		}
		if len(records) < pageSize {
			break
		}
	}
	return nil
}

func handleSharedInboxProxy(app core.App, e *core.RequestEvent, suffix string) error {
	shortKey := strings.TrimSpace(e.Request.PathValue("shortKey"))
	if shortKey == "" || len(shortKey) > 128 {
		return e.NotFoundError("短链接不存在或已失效", nil)
	}
	record, err := app.FindFirstRecordByFilter("shared_inbox_links", "shortKeyHash = {:hash} && status = 'active'", map[string]any{"hash": tokenHash(shortKey)})
	if err != nil || record == nil {
		return e.NotFoundError("短链接不存在或已失效", nil)
	}
	if code := sharingSeatAccessCode(app, record.GetString("user"), record.GetString("seatId")); code != "" {
		if code == "SHARING_LINK_UNAVAILABLE" {
			return e.NotFoundError("车位分享已关闭", nil)
		}
		return apiErrorJSON(e, http.StatusForbidden, code, code, nil)
	}
	if seatID := record.GetString("seatId"); seatID != "" {
		if err := validateInboxSeat(app, record.GetString("user"), seatID, record.GetString("mailboxId"), record.GetString("mailboxAddress")); err != nil {
			return e.NotFoundError("车位分享已关闭", nil)
		}
	}
	if expiresAt := strings.TrimSpace(record.GetString("expiresAt")); expiresAt != "" {
		parsed, parseErr := time.Parse(time.RFC3339, expiresAt)
		if parseErr != nil || !parsed.After(time.Now().UTC()) {
			return apiErrorJSON(e, http.StatusForbidden, "LINK_EXPIRED", "短链接已过期", nil)
		}
	}
	query := e.Request.URL.Query().Encode()
	path := "/api/open/v1/subnest/grants/" + url.PathEscape(record.GetString("grantId")) + suffix
	if query != "" {
		path += "?" + query
	}
	raw, _, err := requestNewSzxcnRaw(app, record.GetString("user"), http.MethodGet, path, nil)
	if err != nil {
		return sharedInboxReadError(e, suffix, err)
	}
	e.Response.Header().Set("Cache-Control", "no-store")
	e.Response.Header().Set("X-Content-Type-Options", "nosniff")
	if !strings.HasPrefix(suffix, "/attachments/") {
		var payload any
		if err := json.Unmarshal(raw, &payload); err != nil {
			return apiErrorJSON(e, http.StatusBadGateway, "NEWSZXCN_INVALID_RESPONSE", "共享收件箱响应无效", nil)
		}
		if suffix == "/messages" && record.GetString("seatId") != "" {
			if object, ok := payload.(map[string]any); ok {
				object["folderIds"] = record.GetStringSlice("folderIds")
				object["folderNames"] = sharedInboxFolderNames(app, record)
				seat, seatErr := findOwnedSharingSeat(app, record.GetString("user"), record.GetString("seatId"))
				if seatErr != nil {
					return e.NotFoundError("车位分享已关闭", seatErr)
				}
				account, accountErr := findOwnedSharingAccount(app, record.GetString("user"), seat.GetString("sharingAccount"))
				if accountErr != nil {
					return e.NotFoundError("车位分享已关闭", accountErr)
				}
				subscription, subscriptionErr := app.FindRecordById("subscriptions", account.GetString("subscription"))
				if subscriptionErr != nil {
					return e.NotFoundError("车位分享已关闭", subscriptionErr)
				}
				object["platformName"] = sharingPlatformName(subscription)
				object["accountNumber"] = sharingSubscriptionAccountNumber(subscription, account)
				object["logo"] = optionalSharingString(subscription.GetString("logo"))
				object["loginAccount"] = subscription.GetString("sharingLoginAccount")
				if encrypted := strings.TrimSpace(subscription.GetString("sharingEncryptedCredentials")); encrypted != "" {
					if plaintext, decryptErr := decryptSharingCredential(app, encrypted); decryptErr == nil {
						if credentials, decodeErr := decodeSharingCredentialBundle(plaintext); decodeErr == nil {
							if credentials.Password != "" {
								object["password"] = credentials.Password
							}
							if credentials.AdditionalCredential != nil {
								object["additionalCredential"] = credentials.AdditionalCredential
							}
						}
					}
				}
				object["seat"] = map[string]any{"number": seat.GetInt("seatNumber"), "memberName": seat.GetString("memberName"), "expiresAt": optionalSharingString(seat.GetString("expiresAt"))}
			}
		}
		if suffix == "/messages" && record.GetString("seatId") == "" {
			if object, ok := payload.(map[string]any); ok {
				object["folderIds"] = record.GetStringSlice("folderIds")
				object["folderNames"] = sharedInboxFolderNames(app, record)
			}
		}
		return apiSuccessJSON(e, http.StatusOK, payload)
	}
	e.Response.Header().Set("Content-Type", "application/octet-stream")
	e.Response.Header().Set("Content-Disposition", "attachment")
	e.Response.WriteHeader(http.StatusOK)
	_, err = e.Response.Write(raw)
	return err
}

type newSzxcnHTTPStatus int

func (status newSzxcnHTTPStatus) Error() string {
	return fmt.Sprintf("upstream status %d", status)
}

func sharedInboxReadError(e *core.RequestEvent, suffix string, err error) error {
	var status newSzxcnHTTPStatus
	if errors.As(err, &status) {
		switch int(status) {
		case http.StatusUnauthorized, http.StatusForbidden:
			return apiErrorJSON(e, http.StatusBadGateway, "NEWSZXCN_READ_DENIED", "邮箱授权无法读取，请联系管理员核对邮箱连接和分享授权", nil)
		case http.StatusNotFound:
			if suffix != "/messages" {
				return apiErrorJSON(e, http.StatusNotFound, "NEWSZXCN_MESSAGE_UNAVAILABLE", "邮件或附件已不在分享范围内", nil)
			}
			return apiErrorJSON(e, http.StatusBadGateway, "NEWSZXCN_GRANT_UNAVAILABLE", "邮箱服务找不到分享授权，请联系管理员核对链接", nil)
		}
	}
	return apiErrorJSON(e, http.StatusBadGateway, "NEWSZXCN_UPSTREAM_FAILED", "读取共享收件箱失败，请重试", nil)
}

func sharedInboxFolderNames(app core.App, record *core.Record) map[string]string {
	names := map[string]string{}
	selected := map[string]bool{}
	for _, id := range record.GetStringSlice("folderIds") {
		selected[id] = true
	}
	folders, err := fetchNewSzxcn[newszxcnFolder](app, record.GetString("user"), "/api/open/v1/subnest/mailboxes/"+url.PathEscape(record.GetString("mailboxId"))+"/folders")
	if err != nil {
		return names
	}
	for _, folder := range folders {
		if selected[folder.ID] {
			name := strings.TrimSpace(folder.Name)
			if name == "" {
				name = folder.ID
			}
			names[folder.ID] = name
		}
	}
	return names
}

func sharedInboxLinkFromRecord(app core.App, request *http.Request, record *core.Record) (sharedInboxLinkResponse, error) {
	shortKey, err := decryptSharingCredential(app, record.GetString("shortKeyCiphertext"))
	if err != nil {
		return sharedInboxLinkResponse{}, err
	}
	var expiresAt *string
	if value := strings.TrimSpace(record.GetString("expiresAt")); value != "" {
		expiresAt = &value
	}
	return sharedInboxLinkResponse{
		SeatID: record.GetString("seatId"),
		ID:     record.Id, ShortURL: externalRequestURL(request, "/s/"+shortKey, nil), MailboxID: record.GetString("mailboxId"), MailboxAddress: record.GetString("mailboxAddress"), FolderIDs: record.GetStringSlice("folderIds"), WindowMinutes: record.GetInt("windowMinutes"), ExpiresAt: expiresAt, Status: record.GetString("status"), CreatedAt: record.GetDateTime("created").Time().UTC().Format(time.RFC3339), UpdatedAt: record.GetDateTime("updated").Time().UTC().Format(time.RFC3339),
	}, nil
}

func familyVerificationMailboxMatches(subscription *core.Record, mailboxID, address string) bool {
	if familyVerificationMode(subscription) != "email" {
		return false
	}
	config, _ := subscriptionRecordJSONMap(subscription, "extra")["familyVerification"].(map[string]interface{})
	configuredID, _ := config["mailboxId"].(string)
	if strings.TrimSpace(configuredID) != "" {
		return strings.TrimSpace(configuredID) == strings.TrimSpace(mailboxID)
	}
	return strings.EqualFold(strings.TrimSpace(subscription.GetString("sharingLoginAccount")), strings.TrimSpace(address))
}

func validateInboxSeat(app core.App, userID, seatID, mailboxID, address string) error {
	seat, err := findOwnedSharingSeat(app, userID, seatID)
	if err != nil {
		return fmt.Errorf("seat unavailable")
	}
	status := seat.GetString("status")
	if status != "active" || strings.TrimSpace(seat.GetString("memberName")) == "" {
		return fmt.Errorf("seat unavailable")
	}
	if date := seat.GetString("expiresAt"); date != "" && date < todayDateOnly(time.Now(), schedulerSettingsForUser(app, userID).Timezone) {
		return fmt.Errorf("seat unavailable")
	}
	account, err := findOwnedSharingAccount(app, userID, seat.GetString("sharingAccount"))
	if err != nil || account.GetString("status") != "active" {
		return fmt.Errorf("account unavailable")
	}
	subscription, err := app.FindRecordById("subscriptions", account.GetString("subscription"))
	if err != nil || subscription.GetString("user") != userID || !subscription.GetBool("familySharingEnabled") || !familyVerificationMailboxMatches(subscription, mailboxID, address) {
		return fmt.Errorf("subscription unavailable")
	}
	return nil
}

func inboxSeatVersion(app core.App, userID, seatID, mailboxID, address string) (string, error) {
	if err := validateInboxSeat(app, userID, seatID, mailboxID, address); err != nil {
		return "", err
	}
	seat, err := findOwnedSharingSeat(app, userID, seatID)
	if err != nil {
		return "", err
	}
	account, err := findOwnedSharingAccount(app, userID, seat.GetString("sharingAccount"))
	if err != nil {
		return "", err
	}
	subscription, err := app.FindRecordById("subscriptions", account.GetString("subscription"))
	if err != nil {
		return "", err
	}
	return seat.GetString("updated") + "/" + account.GetString("updated") + "/" + subscription.GetString("updated"), nil
}

// Local revocation is the access boundary; no external network call belongs in a seat transaction.
func revokeInboxSeatLinks(app core.App, userID, seatID string) error {
	if _, err := app.DB().NewQuery("UPDATE sharing_totp_links SET revoked=1 WHERE user={:user} AND seatId={:seat}").Bind(dbx.Params{"user": userID, "seat": seatID}).Execute(); err != nil {
		return err
	}
	records, err := app.FindRecordsByFilter("shared_inbox_links", "user = {:user} && seatId = {:seat} && status = 'active'", "", 0, 0, map[string]any{"user": userID, "seat": seatID})
	if err != nil {
		return err
	}
	for _, record := range records {
		record.Set("status", "revoked")
		if err := app.Save(record); err != nil {
			return err
		}
	}
	return nil
}

func revokeInboxSubscriptionLinks(app core.App, userID, subscriptionID string) error {
	account, err := app.FindFirstRecordByFilter("sharing_accounts", "user = {:user} && subscription = {:subscription}", map[string]any{"user": userID, "subscription": subscriptionID})
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	seats, err := app.FindRecordsByFilter("sharing_seats", "user = {:user} && sharingAccount = {:account}", "", 0, 0, map[string]any{"user": userID, "account": account.Id})
	if err != nil {
		return err
	}
	for _, seat := range seats {
		if err := revokeInboxSeatLinks(app, userID, seat.Id); err != nil {
			return err
		}
	}
	return nil
}

func requestNewSzxcn(app core.App, userID, method, path string, payload any) ([]byte, error) {
	raw, _, err := requestNewSzxcnRaw(app, userID, method, path, payload)
	return raw, err
}

func newSzxcnEndpoint(base, path string) string {
	parsed, err := url.Parse(base)
	if err == nil && strings.EqualFold(parsed.Hostname(), "mail.newszxcn.com") {
		parsed.Path, parsed.RawPath = "", ""
		base = parsed.String()
	}
	return strings.TrimRight(base, "/") + path
}

func requestNewSzxcnRaw(app core.App, userID, method, path string, payload any) ([]byte, string, error) {
	row, err := app.FindFirstRecordByFilter("newszxcn_integrations", "user = {:user}", map[string]any{"user": userID})
	if err != nil || row == nil {
		return nil, "", fmt.Errorf("NewSzxcn 邮箱尚未配置")
	}
	token, err := decryptSharingCredential(app, row.GetString("tokenCiphertext"))
	if err != nil {
		return nil, "", err
	}
	var body []byte
	if payload != nil {
		body, err = json.Marshal(payload)
		if err != nil {
			return nil, "", err
		}
	}
	headers := make(http.Header)
	headers.Set("Authorization", "Bearer "+token)
	headers.Set("Accept", "application/json")
	if payload != nil {
		headers.Set("Content-Type", "application/json")
	}
	response, err := sendUpstreamRequestBytes(method, newSzxcnEndpoint(row.GetString("baseUrl"), path), headers, body, upstreamHTTPRequestOptions{Provider: "NewSzxcn 邮箱", Secrets: []string{token}})
	if err != nil {
		return nil, "", err
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(response.Body)
	if err != nil {
		return nil, "", err
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return nil, "", newSzxcnHTTPStatus(response.StatusCode)
	}
	return raw, response.Header.Get("Content-Type"), nil
}

// Called in the transaction that saves the new URL. A failed save rolls back
// revocation too; concurrent resets cannot replace an already superseded URL.
func replaceSharedInboxLink(app core.App, userID string, body sharedInboxLinkRequest) error {
	if body.ReplaceLinkID != "" {
		active, err := app.FindRecordById("shared_inbox_links", body.ReplaceLinkID)
		if err != nil || active.GetString("user") != userID || active.GetString("status") != "active" || active.GetString("mailboxId") != body.MailboxID || active.GetString("seatId") != body.SeatID {
			return errors.New("link changed during reset")
		}
		active.Set("status", "revoked")
		return app.Save(active)
	}
	active, err := app.FindFirstRecordByFilter("shared_inbox_links", "user = {:user} && mailboxId = {:mailbox} && seatId = {:seat} && status = 'active'", map[string]any{"user": userID, "mailbox": body.MailboxID, "seat": body.SeatID})
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if active != nil {
		return errors.New("link created concurrently")
	}
	return nil
}
