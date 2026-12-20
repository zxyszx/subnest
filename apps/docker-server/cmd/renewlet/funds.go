package main

import (
	"database/sql"
	"errors"
	"regexp"
	"strconv"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

func ensureFunds(app core.App, users *core.Collection) error {
	return ensureCollection(app, "fund_accounts", func(c *core.Collection) error {
		closeNativeRecordRules(c)
		owner := sharingRelation("user", users, true)
		owner.CascadeDelete = true
		for _, field := range []core.Field{
			owner,
			&core.TextField{Name: "method", Required: true, Max: 80},
			&core.TextField{Name: "currency", Required: true, Max: 3},
			&core.TextField{Name: "balance", Max: 24},
			&core.TextField{Name: "reserve", Max: 24},
			&core.NumberField{Name: "revision", OnlyInt: true},
		} {
			if err := upsertField(c, field); err != nil {
				return err
			}
		}
		c.AddIndex("idx_funds_owner", true, "user, method, currency", "")
		return ensureAutodates(c)
	})
}

type fundAccount struct {
	Method   string `json:"method"`
	Currency string `json:"currency"`
	Balance  int64  `json:"balance"`
	Reserve  int64  `json:"reserve"`
	Revision int    `json:"revision"`
}

func readFund(r *core.Record) fundAccount {
	return fundAccount{r.GetString("method"), r.GetString("currency"), int64(r.GetInt("balance")), int64(r.GetInt("reserve")), r.GetInt("revision")}
}
func lookupFund(app core.App, user, method, currency string) (*core.Record, error) {
	return app.FindFirstRecordByFilter("fund_accounts", "user={:user} && method={:method} && currency={:currency}", dbx.Params{"user": user, "method": method, "currency": currency})
}
func listFunds(app core.App, e *core.RequestEvent) error {
	records, err := app.FindRecordsByFilter("fund_accounts", "user={:user}", "id", 0, 0, dbx.Params{"user": e.Auth.Id})
	if err != nil {
		return err
	}
	accounts := make([]fundAccount, 0, len(records))
	for _, r := range records {
		accounts = append(accounts, readFund(r))
	}
	return apiSuccessJSON(e, 200, map[string]any{"accounts": accounts})
}

var fundCurrency = regexp.MustCompile("^[A-Z]{3}$")
var staleFund = errors.New("outdated balance")

func updateFund(app core.App, e *core.RequestEvent) error {
	body, err := decodeStrictJSON[struct {
		Method   string `json:"method"`
		Currency string `json:"currency"`
		Amount   string `json:"amount"`
		Reserve  string `json:"reserve"`
		Revision int    `json:"revision"`
		Add      bool   `json:"add"`
	}](e.Request, requestLocale(e.Request))
	if err != nil || strings.TrimSpace(body.Method) == "" || len([]rune(body.Method)) > 80 || !fundCurrency.MatchString(body.Currency) || len(body.Amount) > 17 || len(body.Reserve) > 17 {
		return e.BadRequestError("INVALID_FUND", err)
	}
	value, err := canonicalMoneyString(body.Amount)
	if err != nil {
		return e.BadRequestError("INVALID_AMOUNT", err)
	}
	reserve, err := canonicalMoneyString(body.Reserve)
	if err != nil {
		return e.BadRequestError("INVALID_RESERVE", err)
	}
	amount, _ := moneyUnits(value)
	target, _ := moneyUnits(reserve)
	var result fundAccount
	err = app.RunInTransaction(func(tx core.App) error {
		r, err := lookupFund(tx, e.Auth.Id, body.Method, body.Currency)
		if errors.Is(err, sql.ErrNoRows) {
			c, err := tx.FindCollectionByNameOrId("fund_accounts")
			if err != nil {
				return err
			}
			r = core.NewRecord(c)
			r.Set("user", e.Auth.Id)
			r.Set("method", body.Method)
			r.Set("currency", body.Currency)
		} else if err != nil {
			return err
		}
		current := readFund(r)
		if current.Revision != body.Revision {
			return staleFund
		}
		if body.Add {
			amount += current.Balance
		}
		if amount > maxMoneyUnits {
			return errInvalidMoney
		}
		r.Set("balance", strconv.FormatInt(amount, 10))
		r.Set("reserve", strconv.FormatInt(target, 10))
		r.Set("revision", current.Revision+1)
		if err := tx.Save(r); err != nil {
			return err
		}
		result = readFund(r)
		return nil
	})
	if errors.Is(err, staleFund) {
		return e.Error(409, "STALE_BALANCE", err)
	}
	if err != nil {
		return e.BadRequestError("FUND_SAVE_FAILED", err)
	}
	return apiSuccessJSON(e, 200, map[string]any{"account": result})
}

// The balance is a bookkeeping estimate. Only an explicit renewal transition
// posts a debit. Changing a subscription's dates in the editor never posts one.
func saveFundRenewal(app core.App, sub *core.Record, previous string) error {
	return app.RunInTransaction(func(tx core.App) error {
		live, err := tx.FindRecordById("subscriptions", sub.Id)
		if err != nil {
			return err
		}
		if live.GetString("nextBillingDate") != previous || live.GetString("updated") != sub.GetString("updated") {
			return staleFund
		}
		if err := tx.Save(sub); err != nil {
			return err
		}
		method := sub.GetString("paymentMethod")
		if method == "" {
			return nil
		}
		r, err := lookupFund(tx, sub.GetString("user"), method, sub.GetString("currency"))
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		price, err := moneyUnits(sub.GetString("price"))
		if err != nil {
			return err
		}
		a := readFund(r)
		r.Set("balance", strconv.FormatInt(a.Balance-price, 10))
		r.Set("revision", a.Revision+1)
		return tx.Save(r)
	})
}
