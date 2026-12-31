import { Pencil, Link2 } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { SubscriptionLogo } from "@/components/subscription-logo";
import { SubscriptionStatusBadge } from "@/components/subscription-status-badge";
import { Button } from "@/components/ui/button";
import { formatBillingCycleLabel } from "@/lib/subscription-billing";
import { getEffectiveSubscriptionStatus } from "@/modules/subscriptions/domain/subscription-status";
import { subscriptionPlatformName } from "@/lib/subscription-platform";
import { needsFundPayment, scale, type FundRow } from "@/lib/funds";
import type { SubscriptionCollectionItem } from "@/types/subscription";

type SubscriptionEdit = (s: SubscriptionCollectionItem) => void;

function SubscriptionIdentity({ item }: { item: SubscriptionCollectionItem }) {
  const { t } = useI18n();
  const platform = subscriptionPlatformName(item);
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <SubscriptionLogo
        name={item.name}
        logo={item.logo}
        size="sm"
        className="size-8"
        fallbackColor="hsl(var(--foreground))"
      />
      <div className="min-w-0">
        <div className="flex items-baseline gap-1.5">
          <span className="line-clamp-2 font-medium wrap-anywhere" title={item.name}>
            {item.name}
          </span>
          {item.accountNumber && (
            <span
              className="shrink-0 text-xs text-muted-foreground"
              aria-label={t("subscription.accountNumberBadge", { number: item.accountNumber })}
            >
              #{item.accountNumber}
            </span>
          )}
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {platform && platform.toLowerCase() !== item.name.toLowerCase() && <span className="mr-2">{platform}</span>}
          {item.cardLast4 && <span className="mr-2">•••• {item.cardLast4.slice(-4)}</span>}
          {item.familySharingLoginAccount || item.noteDomain}
        </div>
      </div>
    </div>
  );
}

export function UnboundList({
  items,
  edit,
  today,
}: {
  items: SubscriptionCollectionItem[];
  today: string;
  edit: SubscriptionEdit;
}) {
  const { t, formatDateOnly, formatCurrency, locale } = useI18n();
  return (
    <div className="divide-y divide-border/60">
      <p className="bg-muted/40 px-4 py-3 text-xs leading-5 text-muted-foreground">{t("funds.auditInfo")}</p>
      {items.map((s) => (
        <div
          key={s.id}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4 md:grid-cols-[minmax(0,1.5fr)_auto_minmax(0,1fr)_minmax(0,1fr)_auto]"
        >
          <SubscriptionIdentity item={s} />
          <SubscriptionStatusBadge
            className="justify-self-end"
            status={getEffectiveSubscriptionStatus(s, today)}
          />
          <div className="wrap-anywhere md:text-right">
            {formatCurrency(s.price, s.currency)}{" "}
            <span className="text-xs text-muted-foreground">/ {formatBillingCycleLabel(s, locale)}</span>
          </div>
          <div className="col-start-1 row-start-3 text-xs text-muted-foreground md:col-auto md:row-auto md:text-center">
            {needsFundPayment(s) ? (
              <>
                {t("funds.scheduled")} {formatDateOnly(s.nextBillingDate)}
              </>
            ) : (
              t("funds.noPayment")
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="col-start-2 row-span-2 row-start-2 min-h-11 md:col-auto md:row-auto md:min-h-9"
            onClick={() => edit(s)}
          >
            <Link2 />
            {t("funds.bind")}
          </Button>
        </div>
      ))}
      {!items.length && <p className="p-8 text-center text-muted-foreground">{t("funds.noMatch")}</p>}
    </div>
  );
}

export function FundDetails({
  row,
  chargesOnly,
  month,
  edit,
  fmt,
}: {
  row: FundRow;
  chargesOnly?: boolean;
  month: string;
  edit: SubscriptionEdit;
  fmt: (n: number) => string;
}) {
  const { t, formatDateOnly } = useI18n();
  const scheduled = new Set(row.charges.map((c) => c.subscription.id));
  const later = chargesOnly ? [] : row.linked.filter((s) => !scheduled.has(s.id));
  const lines = [
    ...row.charges.map((c) => ({
      item: c.subscription,
      date: c.date,
      amount: fmt(c.amount),
      remaining: c.remaining,
      future: false,
    })),
    ...later.map((s) => ({
      item: s,
      date: s.nextBillingDate,
      amount: fmt(Math.round(Number(s.price) * scale)),
      remaining: null,
      future: true,
    })),
  ];
  return (
    <div className="border-t border-border/50 bg-muted/35 px-4 py-3 sm:px-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <strong className="text-foreground">
          {t("funds.links")} · {row.currency}
        </strong>
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {row.prior > 0 && (
            <span>
              {t("funds.previous")} <b>{fmt(row.prior)}</b>
            </span>
          )}
          {row.saved && (
            <span>
              {t("funds.reserve")} <b>{fmt(row.saved.reserve)}</b>
            </span>
          )}
          {row.after !== null && (
            <span>
              {t("funds.remainder")} <b>{fmt(row.after)}</b>
            </span>
          )}
        </div>
      </div>
      {!row.linked.length && (
        <p className="text-sm text-muted-foreground">
          {t("funds.full")} · {t("funds.none")}
        </p>
      )}
      {lines.map(({ item, date, amount, remaining, future }, index) => (
        <div key={item.id + date}>
          {future && index === row.charges.length && (
            <div className="py-2 text-xs text-muted-foreground">
              {row.charges.length ? t("funds.later") : t("funds.notDue")}
            </div>
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,45%)_2.75rem] items-center gap-x-2 gap-y-1 border-t border-border/50 py-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(7rem,0.35fr)_2.75rem] sm:gap-x-5">
            <SubscriptionIdentity item={item} />
            <span className="col-start-1 row-start-2 text-xs text-muted-foreground sm:col-auto sm:row-auto">
              {!future && date.slice(0, 7) < month && row.prior > 0 && t("funds.previous") + " · "}
              {future && needsFundPayment(item) && t("funds.scheduled") + " "}
              {needsFundPayment(item) ? formatDateOnly(date) : t("funds.noPayment")}
            </span>
            <span className="wrap-anywhere text-right font-medium">
              {amount}
              {remaining !== null && (
                <span className="block text-xs text-muted-foreground">
                  {t("funds.remainder")}{" "}
                  <b className={remaining < 0 ? "text-destructive" : ""}>{fmt(remaining)}</b>
                </span>
              )}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="col-start-3 row-span-2 row-start-1 size-11 sm:col-auto sm:row-auto sm:size-9"
              aria-label={
                t("common.edit") + " " + item.name + (item.accountNumber ? " #" + item.accountNumber : "")
              }
              onClick={() => edit(item)}
            >
              <Pencil />
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
