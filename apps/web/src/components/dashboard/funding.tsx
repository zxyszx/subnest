import { ChevronDown, ArrowUpRight, CircleCheck, Wallet } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { apiFetch } from "@/lib/api-client";
import { fundsResponse, planFunds, scale } from "@/lib/funds";
import { addDateOnly } from "@/lib/time/date-only";
import type { SubscriptionCollectionItem } from "@/types/subscription";
import Link from "@/components/router-link";
import { SharingPaymentSummary } from "@/components/sharing-payment-summary";

export function useDashboardFunding(
  subscriptions: SubscriptionCollectionItem[],
  today: string,
  days: number,
) {
  const query = useQuery({
    queryKey: ["funds"],
    queryFn: ({ signal }) => apiFetch("/api/app/funds", fundsResponse, { signal }),
    refetchOnMount: "always",
  });
  const forecast = useMemo(() => {
    const deficits = new Map<string, number>();
    const rows = planFunds(
      subscriptions,
      query.data?.accounts ?? [],
      today,
      false,
      addDateOnly(today, { days }),
    );
    const short = rows.filter((row) => row.first);
    for (const row of short) {
      for (const charge of row.charges) {
        if (charge.remaining !== null && charge.remaining < 0) {
          deficits.set(charge.subscription.id + ":" + charge.date, -charge.remaining);
        }
      }
    }
    const unknown = rows.filter((row) => !row.saved && row.charges.length);
    return { rows, deficits, short, unknown };
  }, [subscriptions, today, days, query.data]);
  return { ...forecast, pending: query.isPending, failed: query.isError };
}

export function FundingPanel({ forecast }: { forecast: ReturnType<typeof useDashboardFunding> }) {
  const { t, locale } = useI18n();
  const { short, unknown, pending, failed } = forecast;
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  return (
    <section
      className="dashboard-renewal-panel min-w-0 overflow-hidden rounded-2xl border bg-card shadow-card"
      id="dashboard-funding"
      tabIndex={-1}
    >
      <div className="dashboard-renewal-heading flex min-h-14 items-center justify-between gap-2 border-b bg-muted/30 px-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Wallet className="size-4" />
          {t("dashboard.fundWeek")}
        </h2>
        <Link
          href="/funds"
          className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          {t("nav.funds")}
          <ArrowUpRight className="size-4" />
        </Link>
      </div>
      {pending || failed ? (
        <p role="status" className="p-4 text-sm">
          {t(failed ? "funds.error" : "funds.loading")}
        </p>
      ) : (
        <div className="max-h-80 divide-y overflow-y-auto px-4 text-sm">
          {short.map((row) => {
            const affected = row.charges.filter((c) => c.remaining !== null && c.remaining < 0);
            const first = affected[0];
            if (!first || row.after === null) return null;
            return (
              <details key={row.key} className="group py-4">
                <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <SharingPaymentSummary
                        paymentMethod={row.method}
                        cardLast4={null}
                        className="max-w-full font-semibold"
                      />
                      <p className="truncate text-xs text-muted-foreground" title={first.subscription.name}>
                        {t("funds.first", { date: row.first.slice(5) })} · {first.subscription.name}{" "}
                        {first.subscription.accountNumber ? "#" + first.subscription.accountNumber : ""}
                      </p>
                    </div>
                    <div className="text-right">
                      <strong className="text-base tabular-nums text-destructive">
                        {row.currency} {fmt.format(-row.after / scale)}
                      </strong>
                      <p className="text-xs text-muted-foreground">{t("dashboard.weekGap")}</p>
                    </div>
                  </div>
                  <div
                    className="my-2 flex h-1.5 overflow-hidden rounded-full bg-destructive/30"
                    aria-hidden="true"
                  >
                    <div
                      className="bg-primary"
                      style={{ width: Math.max(0, (100 * (row.saved?.balance ?? 0)) / row.due) + "%" }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs tabular-nums text-muted-foreground">
                    <span>
                      {t("funds.balance")} {fmt.format((row.saved?.balance ?? 0) / scale)} /{" "}
                      {t("funds.pending")} {fmt.format(row.due / scale)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-primary">
                      {t("dashboard.affected", { count: affected.length })}
                      <ChevronDown className="size-4 group-open:rotate-180" />
                    </span>
                  </div>
                </summary>
                <div className="mt-3 divide-y rounded-lg bg-muted/40 px-2">
                  {affected.map((c) => (
                    <div
                      key={c.subscription.id + c.date}
                      className="flex flex-wrap items-baseline justify-between gap-1 py-2 text-xs"
                    >
                      <span className="min-w-0 wrap-anywhere">
                        {c.date.slice(5)} · {c.subscription.name}{" "}
                        {c.subscription.accountNumber ? "#" + c.subscription.accountNumber : ""}
                      </span>
                      <span className="tabular-nums text-destructive">
                        {t("dashboard.fundShort", {
                          amount: fmt.format(-(c.remaining ?? 0) / scale),
                          currency: row.currency,
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            );
          })}
          {!short.length && !unknown.length && (
            <p className="flex items-center gap-2 py-5 text-emerald-700 dark:text-emerald-400">
              <CircleCheck className="size-4" />
              {t("dashboard.noShort")}
            </p>
          )}
          {unknown.map((row) => (
            <div key={row.key} className="flex items-center justify-between gap-2 py-3">
              <SharingPaymentSummary paymentMethod={row.method} cardLast4={null} className="font-medium" />
              <span className="shrink-0 text-xs text-muted-foreground">
                {row.currency} · {t("funds.unrecorded")}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
