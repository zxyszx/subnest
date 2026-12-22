import { useState, type ReactNode } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SharingPaymentSummary } from "@/components/sharing-payment-summary";
import Link from "@/components/router-link";
import { cn } from "@/lib/utils";
import { subscriptionPlatformName } from "@/lib/subscription-platform";
import { toMonthlyAmount, isOneTimeBuyout } from "@/lib/subscription-billing";
import { isEffectivelyActiveSubscription } from "@/modules/subscriptions/domain/subscription-status";
import { isManualRenewEligible } from "@renewlet/shared/subscription-renewal";
import { addDateOnly, daysBetweenDateOnly, type DateOnly } from "@/lib/time/date-only";
import { scale, type FundRow } from "@/lib/funds";
import type { SharingAccountDetail, SharingSeat } from "@renewlet/shared/schemas/sharing";
import type { SubscriptionCollectionItem } from "@/types/subscription";
import type { useDashboardFunding } from "./funding";

const card = "min-w-0 rounded-xl border bg-card p-4 shadow-sm";
const grid = "grid gap-4 lg:grid-cols-2";
const colors = ["var(--primary)", "172 65% 38%", "218 68% 58%", "36 90% 52%", "280 55% 60%", "210 12% 60%"];

export function Switcher({
  labels,
  value,
  onChange,
}: {
  labels: string[];
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex min-w-0 flex-wrap gap-1 rounded-xl bg-muted/70 p-1">
      {labels.map((label, i) => (
        <Button
          type="button"
          className="min-h-10 px-2 text-xs sm:px-3 sm:text-sm"
          key={i}
          variant={value === i ? "default" : "ghost"}
          aria-pressed={value === i}
          onClick={() => onChange(i)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}

function Metrics({ items }: { items: [string, number | string][] }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {items.map(([label, n]) => (
        <div key={label} className={card}>
          <div className="text-xs text-muted-foreground">{label}</div>
          <strong className="mt-2 block text-2xl tabular-nums">{n}</strong>
        </div>
      ))}
    </div>
  );
}

function breakdown(pairs: [string, number][], other: string) {
  const totals = new Map<string, number>();
  for (const [label, n] of pairs) if (n > 0) totals.set(label, (totals.get(label) ?? 0) + n);
  const sorted = [...totals].sort((a, b) => b[1] - a[1]);
  if (sorted.length > 6) sorted.push([other, sorted.splice(5).reduce((sum, [, v]) => sum + v, 0)]);
  return sorted;
}

export function Distribution({
  title,
  pairs,
  format,
  ring = false,
}: {
  title: string;
  pairs: [string, number][];
  format?: (v: number) => string;
  ring?: boolean;
}) {
  const { t } = useI18n();
  const rows = breakdown(pairs, t("dashboard.otherGroup"));
  const total = rows.reduce((sum, [, v]) => sum + v, 0);

  const gradient = rows
    .map(([, value], i) => {
      const start = (rows.slice(0, i).reduce((sum, [, n]) => sum + n, 0) * 100) / total;
      const offset = start + (value / total) * 100;
      return "hsl(" + colors[i] + ") " + start + "% " + offset + "%";
    })
    .join(",");
  return (
    <section className={card}>
      <h2 className="mb-4 font-semibold">{title}</h2>
      {!rows.length ? (
        <p className="py-4 text-sm text-muted-foreground">{t("dashboard.none")}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-6">
          {ring && (
            <div
              aria-hidden="true"
              className="mx-auto grid size-28 place-items-center rounded-full"
              style={{ background: "conic-gradient(" + gradient + ")" }}
            >
              <div className="size-20 rounded-full bg-card" />
            </div>
          )}
          <div className="min-w-0 flex-[1_1_12rem] space-y-3">
            {rows.map(([label, n], i) => (
              <div key={i} className="flex items-center gap-3 text-xs tabular-nums">
                {ring && (
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ background: "hsl(" + colors[i] + ")" }}
                  />
                )}
                <span className="min-w-0 flex-1 truncate" title={label}>
                  {label}
                </span>
                {!ring && (
                  <div className="h-2 w-1/3 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: (n / (rows[0]?.[1] || 1)) * 100 + "%" }}
                    />
                  </div>
                )}
                <b>{format ? format(n) : n}</b>
                {ring && (
                  <span className="w-12 text-right text-muted-foreground">
                    {((100 * n) / total).toFixed(1)}%
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function List({ children }: { children: ReactNode[] }) {
  const { t } = useI18n();
  const [limit, setLimit] = useState(30);
  return (
    <div className="divide-y">
      {children.length ? (
        children.slice(0, limit)
      ) : (
        <p className="py-5 text-center text-muted-foreground">{t("dashboard.none")}</p>
      )}
      {children.length > limit && (
        <Button className="my-3 w-full" variant="ghost" onClick={() => setLimit(limit + 30)}>
          {t("dashboard.moreRows", { count: children.length - limit })}
        </Button>
      )}
    </div>
  );
}

export function memberRows(details: SharingAccountDetail[], today: DateOnly) {
  return details
    .flatMap(({ account, seats }) =>
      seats
        .filter((s) => s.memberName && (s.status === "active" || s.status === "paused"))
        .map((seat) => ({
          account,
          seat,
          days: seat.expiresAt ? daysBetweenDateOnly(today, seat.expiresAt) : Infinity,
          unpaid: ["partial", "pending", "overdue"].includes(seat.currentReceivable?.status ?? ""),
        })),
    )
    .sort(
      (a, b) =>
        a.days - b.days ||
        a.account.accountNumber - b.account.accountNumber ||
        a.seat.seatNumber - b.seat.seatNumber,
    );
}
type Member = ReturnType<typeof memberRows>[number];
export function Members({
  today,
  initialUnpaid,
  rows,
  days,
  open,
}: {
  today: DateOnly;
  initialUnpaid: boolean;
  rows: Member[];
  days: number;
  open: (r: Member, action: "edit" | "renew" | "ledger") => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(initialUnpaid ? 4 : 0);
  const [desc, setDesc] = useState(false);
  const counts = [
    rows,
    rows.filter((r) => r.days < 0),
    rows.filter((r) => r.days === 0),
    rows.filter((r) => r.days >= 0 && r.days <= days),
    rows.filter((r) => r.unpaid),
  ];
  const daily = Array.from({ length: days + 1 }, (_, day) => ({
    date: addDateOnly(today, { days: day }),
    count: rows.filter((r) => r.days === day).length,
  }));
  const peak = Math.max(1, ...daily.map((d) => d.count));
  const result = (counts[filter] ?? []).filter(({ seat, account }) =>
    [
      seat.memberName,
      seat.contact,
      account.name,
      account.subscription.name,
      "#" + account.accountNumber,
      account.loginAccount,
    ]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  if (desc) result.reverse();
  const labels = [
    t("dashboard.every"),
    t("dashboard.late"),
    t("dashboard.now"),
    t("dashboard.inRange"),
    t("dashboard.notPaid"),
  ];
  const billLabel = (s: SharingSeat) =>
    s.currentReceivable
      ? {
          paid: t("dashboard.paid"),
          partial: t("dashboard.partialBill"),
          pending: t("dashboard.notPaid"),
          overdue: t("dashboard.late"),
          void: t("dashboard.closedBill"),
          waived: t("dashboard.closedBill"),
        }[s.currentReceivable.status]
      : "—";
  return (
    <>
      <Metrics items={counts.slice(1).map((group, i) => [labels[i + 1]!, group.length])} />
      <div className="grid gap-4 xl:grid-cols-3">
        <Distribution
          title={t("dashboard.platformMembers")}
          pairs={rows.map((r) => [subscriptionPlatformName(r.account.subscription), 1])}
        />
        <Distribution
          ring
          title={t("dashboard.paymentMix")}
          pairs={rows.map((r) => [billLabel(r.seat), 1])}
        />
        <section className={card}>
          <h2 className="font-semibold">{t("dashboard.expiryChart")}</h2>
          <div className="mt-4 flex h-28 items-end gap-1 border-b">
            {daily.map((d) => (
              <div
                key={d.date}
                className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                title={d.date + " · " + d.count}
                aria-label={d.date + " · " + d.count}
              >
                {days <= 7 && d.count > 0 && <span className="text-xs">{d.count}</span>}
                <div
                  className="w-full max-w-8 rounded-t bg-primary"
                  style={{
                    height: (d.count ? (90 * d.count) / peak : 2) + "px",
                    opacity: d.count ? 1 : 0.15,
                  }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-muted-foreground">
            <span>{today}</span>
            {days > 0 && <span>{daily.at(-1)?.date}</span>}
          </div>
        </section>
      </div>
      <section className={card}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Input
            className="max-w-xs"
            type="search"
            placeholder={t("dashboard.findPeople")}
            aria-label={t("dashboard.findPeople")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Switcher
            labels={labels.map((l, i) => l + " " + counts[i]?.length)}
            value={filter}
            onChange={setFilter}
          />
          <Button variant="ghost" onClick={() => setDesc(!desc)}>
            {t("dashboard.expiry")} {desc ? "↓" : "↑"}
          </Button>
        </div>
        <List>
          {result.map((r) => (
            <div key={r.seat.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <button
                className="min-w-40 flex-1 cursor-pointer text-left hover:text-primary"
                onClick={() => open(r, "edit")}
              >
                <strong className="block wrap-anywhere">{r.seat.memberName}</strong>
                <span className="text-xs text-muted-foreground">
                  {r.account.subscription.name} #{r.account.accountNumber} ·{" "}
                  {t("dashboard.position", { count: r.seat.seatNumber })}
                </span>
              </button>
              <span
                className={cn(
                  "w-24 tabular-nums",
                  r.days < 0 ? "text-destructive" : r.days <= days ? "text-primary" : "",
                )}
              >
                {r.seat.expiresAt || "—"}
              </span>
              <span className="w-24">{billLabel(r.seat)}</span>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => open(r, "edit")}>
                  {t("common.edit")}
                </Button>
                {r.unpaid && (
                  <Button variant="outline" onClick={() => open(r, "ledger")}>
                    {t("dashboard.collect")}
                  </Button>
                )}
                <Button onClick={() => open(r, "renew")}>{t("sharing.renewSeat")}</Button>
              </div>
            </div>
          ))}
        </List>
      </section>
    </>
  );
}

type Forecast = ReturnType<typeof useDashboardFunding>;
export function Timeline({ rows }: { rows: FundRow[] }) {
  const { t, locale } = useI18n();
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  const events = rows
    .flatMap((row) => row.charges.map((c) => ({ ...c, row })))
    .sort((a, b) => a.date.localeCompare(b.date));
  const groups = new Map<string, typeof events>();
  for (const e of events) {
    const group = groups.get(e.date) ?? [];
    group.push(e);
    groups.set(e.date, group);
  }
  return (
    <section className={card}>
      <h2 className="font-semibold">{t("dashboard.timeline")}</h2>
      {!groups.size && <p className="mt-3 text-sm text-muted-foreground">{t("dashboard.none")}</p>}
      <div className="mt-3 flex max-h-72 gap-3 overflow-auto pb-2">
        {[...groups].map(([date, items]) => (
          <div key={date} className="min-w-52 flex-1">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span
                className={cn(
                  "size-2 rounded-full",
                  items.some((c) => c.remaining !== null && c.remaining < 0)
                    ? "bg-destructive"
                    : "bg-primary",
                )}
              />
              {date.slice(5)}
              <span className="h-px flex-1 bg-border" />
            </div>
            {items.map((c) => (
              <details key={c.subscription.id} className="mt-2 rounded-lg bg-muted/60 p-2 text-xs">
                <summary className="cursor-pointer">
                  <b>
                    {c.subscription.name}{" "}
                    {c.subscription.accountNumber ? "#" + c.subscription.accountNumber : ""}
                  </b>
                  <span
                    className={cn(
                      "mt-1 block tabular-nums",
                      c.remaining !== null && c.remaining < 0 && "text-destructive",
                    )}
                  >
                    {c.row.currency} {fmt.format(c.amount / scale)}
                  </span>
                </summary>
                <div className="mt-2">
                  <SharingPaymentSummary paymentMethod={c.row.method} cardLast4={null} />
                  <p>
                    {c.remaining === null
                      ? t("funds.unrecorded")
                      : t("funds.remainder") + " " + fmt.format(c.remaining / scale)}
                  </p>
                </div>
              </details>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

export function Accounts({ forecast }: { forecast: Forecast }) {
  const { t, locale } = useI18n();
  const [filter, setFilter] = useState(0);
  if (forecast.failed || forecast.pending)
    return <p>{t(forecast.failed ? "funds.error" : "funds.loading")}</p>;
  const { rows, short, deficits } = forecast;
  const groups = [rows, short, rows.filter((r) => r.saved && !r.first), rows.filter((r) => !r.saved)];
  const fmt = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(n / scale);
  const labels = [t("dashboard.every"), t("dashboard.fundTask"), t("funds.ready"), t("funds.unrecorded")];
  return (
    <>
      <Metrics
        items={[
          [labels[1]!, short.length],
          [labels[2]!, groups[2]!.length],
          [labels[3]!, groups[3]!.length],
          [t("dashboard.impacted"), deficits.size],
        ]}
      />
      <Timeline rows={rows} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Switcher labels={labels} value={filter} onChange={setFilter} />
        <Link className="text-sm text-primary" href="/funds">
          {t("nav.funds")} →
        </Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {groups[filter]?.map((r) => (
          <details key={r.key} className={card}>
            <summary className="cursor-pointer list-none">
              <div className="flex items-center justify-between gap-2">
                <SharingPaymentSummary paymentMethod={r.method} cardLast4={null} className="font-semibold" />
                <b>{r.currency}</b>
              </div>
              <p className="mt-3 text-xl font-semibold tabular-nums">
                {r.saved ? fmt(r.saved.balance) : t("funds.unrecorded")}
              </p>
              <div className="my-3 h-2 rounded-full bg-muted">
                {r.saved && (
                  <div
                    className={cn("h-full rounded-full", r.first ? "bg-destructive" : "bg-emerald-500")}
                    style={{
                      width:
                        (r.due ? Math.max(0, Math.min(100, (100 * r.saved.balance) / r.due)) : 100) + "%",
                    }}
                  />
                )}
              </div>
              <div className="flex flex-wrap justify-between gap-2 text-xs">
                <span>
                  {t("funds.pending")} {fmt(r.due)}
                </span>
                <span className="text-primary">
                  {t("dashboard.showCharges", { count: r.charges.length })} ⌄
                </span>
              </div>
              {r.first && (
                <p className="mt-2 text-sm text-destructive">
                  {t("funds.first", { date: r.first.slice(5) })} · {t("dashboard.weekGap")}{" "}
                  {fmt(-(r.after ?? 0))}
                </p>
              )}
            </summary>
            {!r.charges.length && <p className="pt-3 text-xs">{t("funds.noDue")}</p>}
            {r.charges.map((c) => (
              <div
                className="mt-3 flex flex-wrap justify-between gap-1 border-t pt-2 text-xs"
                key={c.date + c.subscription.id}
              >
                <span>
                  {c.date.slice(5)} · {c.subscription.name}
                </span>
                <span className={cn(c.remaining !== null && c.remaining < 0 && "text-destructive")}>
                  −{fmt(c.amount)} · {t("funds.remainder")} {c.remaining === null ? "—" : fmt(c.remaining)}
                </span>
              </div>
            ))}
          </details>
        ))}
      </div>
      {!groups[filter]?.length && <p>{t("dashboard.none")}</p>}
    </>
  );
}

export function SubscriptionInsights({
  subscriptions,
  today,
  days,
  forecast,
  currency,
  convert,
  renew,
}: {
  subscriptions: SubscriptionCollectionItem[];
  today: DateOnly;
  days: number;
  forecast: Forecast;
  currency: string;
  convert: (amount: string | number, from: string, to: string) => number;
  renew: (id: string) => void;
}) {
  const { t, formatCurrency } = useI18n();
  const [filter, setFilter] = useState(0);
  const [search, setSearch] = useState("");
  const active = subscriptions.filter(
    (s) => isEffectivelyActiveSubscription(s, today) && !isOneTimeBuyout(s),
  );
  const costs = active.map((s) => ({
    s,
    value: toMonthlyAmount(
      convert(s.price, s.currency, currency),
      s.billingCycle,
      s.customDays,
      s.customCycleUnit,
      s.oneTimeTermCount,
      s.oneTimeTermUnit,
    ),
  }));
  const due = subscriptions
    .filter(
      (s) =>
        !isOneTimeBuyout(s) &&
        ["active", "trial", "expired"].includes(s.status) &&
        daysBetweenDateOnly(today, s.nextBillingDate) <= days,
    )
    .sort((a, b) => a.nextBillingDate.localeCompare(b.nextBillingDate));
  const short = (s: SubscriptionCollectionItem) =>
    !forecast.failed && forecast.deficits.has(s.id + ":" + s.nextBillingDate);
  const groups = [
    due,
    due.filter((s) => s.autoRenew),
    due.filter(isManualRenewEligible),
    due.filter(short),
    due.filter((s) => s.nextBillingDate < today),
  ];
  const labels = [
    t("dashboard.every"),
    t("subscription.autoRenew"),
    t("dashboard.manual"),
    t("dashboard.insufficient"),
    t("dashboard.overdue"),
  ];
  const filtered = groups[filter]!.filter((s) =>
    [s.name, s.familySharingLoginAccount, s.paymentMethod, s.cardLast4]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <Metrics
        items={groups
          .slice(1)
          .map((g, i) => [labels[i + 1]!, i === 2 && (forecast.pending || forecast.failed) ? "—" : g.length])}
      />
      <div className={grid}>
        <Distribution
          title={t("dashboard.monthRanks") + " · " + currency}
          pairs={costs.map(({ s, value }) => [subscriptionPlatformName(s), value])}
          format={(v) => formatCurrency(v, currency)}
        />
        <Distribution
          ring
          title={t("dashboard.methodShare")}
          pairs={costs.map(({ s, value }) => [s.paymentMethod || t("funds.unbound"), value])}
          format={(v) => formatCurrency(v, currency)}
        />
      </div>
      <section className={card}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Input
            type="search"
            className="max-w-xs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("funds.quickSearch")}
            aria-label={t("funds.quickSearch")}
          />
          <Switcher labels={labels} value={filter} onChange={setFilter} />
        </div>
        <List>
          {filtered.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-36 flex-1">
                <strong className="block wrap-anywhere">
                  {s.name} {s.accountNumber ? "#" + s.accountNumber : ""}
                </strong>
                <SharingPaymentSummary
                  paymentMethod={s.paymentMethod ?? null}
                  cardLast4={s.cardLast4 ?? null}
                  className="max-w-full text-xs text-muted-foreground"
                />
              </div>
              <span className="tabular-nums">{formatCurrency(s.price, s.currency)}</span>
              <span className={cn(s.nextBillingDate < today && "text-destructive")}>{s.nextBillingDate}</span>
              {short(s) && <b className="text-xs text-destructive">{t("dashboard.insufficient")}</b>}
              {isManualRenewEligible(s) ? (
                <Button variant="outline" onClick={() => renew(s.id)}>
                  {t("subscription.renew")}
                </Button>
              ) : s.autoRenew ? (
                <span className="text-xs">{t("subscription.autoRenew")}</span>
              ) : null}
            </div>
          ))}
        </List>
      </section>
    </>
  );
}
