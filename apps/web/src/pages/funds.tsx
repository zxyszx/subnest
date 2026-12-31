import { FundDetails, UnboundList } from "@/components/fund-subscriptions";
import { useFundSubscriptionEdit } from "@/components/fund-subscription-edit";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  CircleHelp,
  CircleCheck,
  Link2Off,
  CalendarDays,
  Wallet,
  Plus,
  Search,
  ArrowDownToLine,
} from "lucide-react";
import { Header } from "@/components/header";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { useRouteReady } from "@/components/route-progress";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { AuthorizedImage } from "@/components/authorized-image";
import { useCustomConfigState } from "@/contexts/CustomConfigContext";
import { getConfigItemLabel } from "@/types/config";
import { useI18n } from "@/i18n/I18nProvider";
import { useSettings } from "@/hooks/use-settings";
import { useSubscriptionAnalytics } from "@/hooks/use-subscriptions";
import { useSearchParams } from "react-router";
import { useZonedToday } from "@/hooks/use-zoned-today";
import { addDateOnly } from "@/lib/time/date-only";
import {
  fundsResponse,
  savedFundResponse,
  planFunds,
  summarizeFunds,
  unboundSubscriptions,
  scale,
  fundKey,
  type FundRow,
} from "@/lib/funds";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const fundsKey = ["funds"] as const;
type Editor = { row?: FundRow; add: boolean };
const selectStyle = "h-10 rounded-md border bg-background px-3 text-sm";

export default function Funds() {
  const { t, locale } = useI18n();
  const { config, pending } = useCustomConfigState();
  const subscriptions = useSubscriptionAnalytics();
  const settings = useSettings();
  const accounts = useQuery({
    queryKey: fundsKey,
    queryFn: ({ signal }) => apiFetch("/api/app/funds", fundsResponse, { signal }),
    refetchOnMount: "always",
  });
  const [params, setParams] = useSearchParams();
  const week = params.get("period") === "week";
  const next = params.get("period") === "next";
  const period = week ? "week" : next ? "next" : "month";
  const requested = params.get("filter");
  const filter = requested && ["short", "unknown", "audit"].includes(requested) ? requested : "all";
  function setFilter(value: string) {
    const url = new URLSearchParams(params);
    if (value === "all") url.delete("filter");
    else url.set("filter", value);
    setParams(url, { replace: true });
  }
  const [selectedCurrency, setSelectedCurrency] = useState("");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const loading = pending || subscriptions.isPending || settings.isPending || accounts.isPending;
  useRouteReady(loading);
  const today = useZonedToday(settings.data?.timezone ?? "UTC");
  const through = week ? addDateOnly(today, { days: 7 }) : undefined;
  const month = addDateOnly(today.slice(0, 7) + "-01", {
    months: next ? 1 : 0,
  }).slice(0, 7);
  const rows = useMemo(
    () => planFunds(subscriptions.data ?? [], accounts.data?.accounts ?? [], today, next, through),
    [subscriptions.data, accounts.data, today, next, through],
  );
  const methods = new Map(config.paymentMethods.map((item) => [item.value, item]));
  function label(method: string) {
    const item = methods.get(method);
    return item ? getConfigItemLabel(item, locale) : method || t("funds.unbound");
  }
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  const fmt = (value: number) => number.format(value / scale);
  const { editSubscription, editDialog } = useFundSubscriptionEdit();
  const [showAll, setShowAll] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const missing = useMemo(() => unboundSubscriptions(subscriptions.data ?? []), [subscriptions.data]);
  // Dashboard alerts concern failed coverage, while regular plans include reserve-only gaps.
  const focused = week && filter === "short";
  const needsTopUp = (r: FundRow) => week ? Boolean(r.first) : Boolean(r.gap);
  const short = rows.filter(needsTopUp);
  const totals = summarizeFunds(focused ? short : rows);
  const reserveOnly = week && !focused && rows.some(r => r.gap && !r.first);
  const review = focused ? [] : rows.filter((r) => !r.saved && r.charges.length);

  const currencies = [...new Set(rows.map((r) => r.currency))].sort();
  const currency = currencies.includes(selectedCurrency) ? selectedCurrency : "";
  const query = search.trim().toLowerCase();
  const matches = (s: FundRow["linked"][number]) =>
    [
      s.name,
      s.platformName,
      s.familySharingLoginAccount,
      s.noteDomain,
      s.cardLast4,
      s.accountNumber && "#" + s.accountNumber,
      s.currency,
    ]
      .join(" ")
      .toLowerCase()
      .includes(query);
  const audit = filter === "audit";
  const scoped = audit
    ? rows
    : rows.filter(
        (r) =>
          (!currency || currency === r.currency) &&
          (!query ||
            [label(r.method), r.currency, r.method].join(" ").toLowerCase().includes(query) ||
            r.linked.some(matches)),
      );
  const filters = [
    { id: "all", title: t("funds.all"), items: scoped },
    { id: "short", title: t("funds.short"), items: scoped.filter(needsTopUp) },
    { id: "unknown", title: t("funds.unrecorded"), items: scoped.filter((r) => !r.saved) },
  ];
  const visible = filters.find((f) => f.id === filter)?.items ?? [];
  const failed = accounts.isError || settings.isError || subscriptions.isError;
  function reset(value = "all") {
    setFilter(value);
    setSelectedCurrency("");
    setSearch("");
    setExpanded("");
  }
  function pickCurrency(value: string) {
    setSelectedCurrency(value);
    setExpanded("");
  }
  const cols =
    "grid grid-cols-[1fr_1fr_1.15fr] items-start gap-x-2 gap-y-3 px-3 py-3 sm:px-4 md:items-center md:gap-x-3 md:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_9.5rem] lg:grid-cols-[minmax(0,1.7fr)_repeat(3,minmax(0,1fr))_11rem] lg:gap-x-6 lg:px-5";
  return (
    <div className="app-page bg-background">
      <Header />
      <main className="app-main sharing-main workspace-list-layout gap-4 tabular-nums">
        <WorkspacePageHeading
          className="mb-0!"
          title={t("nav.funds")}
          description={
            !loading &&
            !failed && (
              <>
                {t("funds.accountCount", { count: rows.length })} ·{" "}
                {t("funds.currencyCount", { count: currencies.length })}
              </>
            )
          }
          actions={
            <Button disabled={loading || failed} onClick={() => setEditor({ add: false })}>
              <Plus />
              {t("funds.add")}
            </Button>
          }
        />
        {loading || failed ? (
          <p role="status">{t(failed ? "funds.error" : "funds.loading")}</p>
        ) : (
          <>
            {!audit && (
              <section
                className="min-w-0 rounded-xl border bg-card/90 shadow-sm"
                aria-label={t(week ? "dashboard.withinSevenDays" : "funds.summary")}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-5 sm:py-3">
                  <div className="flex items-center gap-1 sm:gap-2">
                    <CalendarDays className="hidden size-4 text-primary min-[360px]:block" />
                    <strong className="text-sm sm:text-base">
                      {through ? today + " – " + through : t("funds.dateTitle", { year: month.slice(0, 4), month: Number(month.slice(5)) })}
                    </strong>
                    <button
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                      onClick={() => setShowInfo(!showInfo)}
                      aria-label={t("funds.calc")}
                      aria-expanded={showInfo}
                    >
                      <CircleHelp className="size-4" />
                    </button>
                  </div>
                  <div className="flex gap-1 rounded-lg bg-secondary p-1">
                    {(["week", "month", "next"] as const).map((v) => (
                      <Button
                        key={String(v)}
                        size="sm"
                        className="h-9 px-2 sm:h-8 sm:px-4"
                        variant={v === period ? "default" : "ghost"}
                        aria-pressed={v === period}
                        onClick={() => {
                          setParams(v === "month" ? {} : { period: v }, { replace: true });
                          setExpanded(null);
                          setShowAll(false);
                        }}
                      >
                        {t(v === "week" ? "dashboard.withinSevenDays" : v === "next" ? "funds.next" : "funds.now")}
                      </Button>
                    ))}
                  </div>
                </div>
                {(showInfo || next) && (
                  <div className="px-4 pb-3 text-xs leading-5 text-muted-foreground sm:px-5">
                    {next && t("funds.nextHint")}{" "}
                    {showInfo && (
                      <>
                        {t("funds.intro")} {t("funds.by")} {t("funds.how")}
                      </>
                    )}
                  </div>
                )}
                {totals.length > 0 && (
                  <div className="flex flex-wrap gap-3 px-3 pb-3 sm:px-5 sm:pb-4">
                    {short.slice(0, 2).map((r) => (
                      <button
                        key={r.key}
                        type="button"
                        onClick={() => setEditor({ row: r, add: true })}
                        className="group flex min-w-0 flex-[1_1_16rem] cursor-pointer flex-col gap-2 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-left transition-colors hover:border-destructive/60"
                      >
                        <span className="flex w-full items-center justify-between gap-2 text-sm">
                          <strong className="truncate">{label(r.method)}</strong>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {r.first ? t("funds.first", { date: r.first.slice(5) }) : t("funds.reserveOnly")}
                          </span>
                        </span>
                        <span className="flex w-full flex-wrap items-baseline justify-between gap-2">
                          <span className="text-sm font-medium text-destructive">
                            {r.currency}{" "}
                            <b className="text-2xl tracking-tight wrap-anywhere">{fmt(r.gap ?? 0)}</b>
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs font-medium group-hover:underline">
                            {t("funds.total")} <ArrowDownToLine className="size-4" />
                          </span>
                        </span>
                      </button>
                    ))}
                    {review.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          reset("unknown");
                        }}
                        className="flex min-w-0 flex-[1_1_16rem] cursor-pointer flex-col justify-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-left hover:border-amber-500"
                      >
                        <strong className="text-sm text-amber-800 dark:text-amber-300">
                          {t("funds.missingCount", { count: review.length })} →
                        </strong>
                        <span className="text-xs leading-5 text-muted-foreground">{t("funds.review")}</span>
                      </button>
                    )}
                    {reserveOnly && (
                      <span className="self-center text-sm text-muted-foreground">
                        {t("funds.reserveOnly")} · {t("funds.accountCount", { count: rows.filter(r => r.gap && !r.first).length })}
                      </span>
                    )}
                    {!short.length && !review.length && !reserveOnly && (
                      <span className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
                        <CircleCheck className="size-4" />
                        {t("funds.ready")}
                      </span>
                    )}
                  </div>
                )}
                {!totals.length && (
                  <p className="px-5 pb-3 text-sm text-muted-foreground">{t("funds.noDue")}</p>
                )}
                {totals.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between border-t px-3 sm:px-5">
                    <button
                      type="button"
                      className="flex min-h-10 cursor-pointer items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary"
                      aria-expanded={showAll}
                      onClick={() => setShowAll(!showAll)}
                    >
                      {t("funds.breakdown")} <ChevronDown className={cn("size-4", showAll && "rotate-180")} />
                    </button>
                    {short.length > 2 && (
                      <Button
                        size="sm"
                        variant="link"
                        onClick={() => {
                          reset("short");
                        }}
                      >
                        {t("funds.seeShort", { count: short.length })}
                      </Button>
                    )}
                  </div>
                )}
                {!!totals.length && showAll && (
                  <div className="grid grid-cols-2 gap-2 px-3 pb-3 sm:px-5 sm:pb-4 lg:grid-cols-[repeat(auto-fit,minmax(21%,1fr))]">
                    {totals.map((sum) => (
                      <button
                        key={sum.currency}
                        type="button"
                        aria-pressed={currency === sum.currency}
                        onClick={() => {
                          reset();
                          if (currency !== sum.currency) pickCurrency(sum.currency);
                        }}
                        className={cn(
                          "flex min-w-0 cursor-pointer flex-col rounded-lg border border-border/70 bg-background/50 px-2.5 py-3 text-left transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary sm:px-4",
                          totals.length === 1 && "col-span-2 lg:col-span-1",
                          currency === sum.currency && "border-primary bg-primary/10",
                        )}
                      >
                        <span className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm wrap-anywhere">
                          <strong className="tracking-wide">{sum.currency}</strong>
                          <span className="text-xs text-muted-foreground">
                            {t("funds.pending")}{" "}
                            <span className="font-medium text-foreground">{fmt(sum.due)}</span>
                            {sum.prior > 0 && (
                              <span className="block">
                                {t("funds.previous")} {fmt(sum.prior)}
                              </span>
                            )}
                          </span>
                        </span>
                        <span className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 sm:mt-2">
                          {sum.gap > 0 ? (
                            <>
                              <strong className="text-lg font-semibold tracking-tight wrap-anywhere text-destructive sm:text-xl">
                                {fmt(sum.gap)}
                              </strong>
                              <span className="text-xs text-muted-foreground">{t("funds.total")}</span>
                            </>
                          ) : !sum.unknown ? (
                            <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                              <CircleCheck className="size-4" />
                              {t("funds.ready")}
                            </span>
                          ) : null}
                          {sum.unknown > 0 && (
                            <span className="text-xs font-medium text-primary">
                              {t("funds.missingCount", { count: sum.unknown })}
                            </span>
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex w-full min-w-0 items-center gap-2 lg:w-auto lg:flex-1">
                <div className="relative min-w-0 flex-1 lg:max-w-72">
                  <Search className="absolute top-3 left-3 size-4 text-muted-foreground" />
                  <Input
                    className="pl-9 placeholder:text-sm"
                    type="search"
                    placeholder={t(audit ? "funds.auditSearch" : "funds.quickSearch")}
                    aria-label={t(audit ? "funds.auditSearch" : "funds.search")}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                {!audit && (
                  <Select value={currency || "all"} onValueChange={(v) => pickCurrency(v === "all" ? "" : v)}>
                    <SelectTrigger
                      aria-label={t("funds.currency")}
                      className="h-10 w-26 shrink-0 px-2 sm:w-32 sm:px-3"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t("funds.allCurrencies")}</SelectItem>
                      {currencies.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              <div className="flex w-full flex-wrap items-center gap-1.5 lg:w-auto">
                {filters.map((f) => (
                  <Button
                    key={f.id}
                    size="sm"
                    className="min-h-10 flex-1 gap-1.5 px-2 text-xs sm:px-3 sm:text-sm lg:flex-none"
                    variant={filter === f.id ? "default" : "ghost"}
                    aria-pressed={filter === f.id}
                    onClick={() => {
                      if (audit) reset(f.id);
                      else setFilter(f.id);
                      setExpanded(null);
                    }}
                  >
                    {f.title}
                    <span className="text-xs opacity-80">{f.items.length}</span>
                  </Button>
                ))}
                <Button
                  size="sm"
                  className={cn(
                    "min-h-10 flex-1 gap-1.5 px-2 text-xs sm:ml-1 sm:px-3 sm:text-sm lg:flex-none",
                    missing.length > 0 && !audit && "border-primary/40 text-primary",
                  )}
                  variant={audit ? "default" : "outline"}
                  aria-pressed={audit}
                  onClick={() => {
                    reset(audit ? "all" : "audit");
                  }}
                >
                  {missing.length ? <Link2Off /> : <CircleCheck />}
                  {t(missing.length ? "funds.audit" : "funds.auditOk")}
                  {missing.length > 0 && <span className="text-xs">{missing.length}</span>}
                </Button>
              </div>
            </div>
            <section
              className={cn(
                "min-w-0 text-sm",
                audit || !visible.length
                  ? "rounded-xl border bg-card shadow-sm"
                  : "max-md:space-y-3 md:divide-y md:divide-border/70 md:rounded-xl md:border md:bg-card md:shadow-sm",
              )}
            >
              {audit ? (
                missing.length ? (
                  <UnboundList today={today} items={missing.filter(matches)} edit={editSubscription} />
                ) : (
                  <p className="p-8 text-center">{t("funds.auditEmpty")}</p>
                )
              ) : (
                <>
                  <div
                    className={cn(
                      cols,
                      "hidden rounded-t-xl bg-muted/40 py-2.5 text-right text-xs font-medium text-muted-foreground md:grid",
                    )}
                  >
                    <span className="text-left">{t("funds.method")}</span>
                    <span>{t("funds.balance")}</span>
                    <span>{t("funds.pending")}</span>
                    <span>{t("funds.total")}</span>
                    <span>{t("funds.actions")}</span>
                  </div>
                  {!visible.length && (
                    <div className="flex flex-col items-center gap-2 p-7 text-center text-muted-foreground">
                      {rows.length ? t("funds.empty") : t("funds.noAccount")}
                      {(filter !== "all" || currency || query) && (
                        <Button variant="link" onClick={() => reset()}>
                          {t("funds.reset")}
                        </Button>
                      )}
                    </div>
                  )}
                  {visible.map((r) => {
                    const icon = methods.get(r.method)?.icon,
                      open = expanded === null ? focused && visible[0] === r : expanded === r.key;
                    return (
                      <article
                        key={r.key}
                        className={cn(
                          "transition-colors md:hover:bg-muted/25 max-md:rounded-xl max-md:border max-md:bg-card max-md:shadow-sm",
                          open && "bg-muted/20",
                        )}
                      >
                        <div className={cols}>
                          <button
                            type="button"
                            className="col-span-3 flex min-h-11 min-w-0 cursor-pointer items-center gap-3 text-left hover:text-primary md:col-span-1"
                            aria-expanded={open}
                            onClick={() => setExpanded(open ? "" : r.key)}
                          >
                            <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border/50 bg-background">
                              {icon ? (
                                <AuthorizedImage src={icon} alt="" className="size-6 object-contain" />
                              ) : (
                                <Wallet className="size-5 text-primary" />
                              )}
                            </span>
                            <span className="min-w-0">
                              <span className="flex items-center gap-2">
                                <strong className="truncate" title={label(r.method)}>
                                  {label(r.method)}
                                </strong>
                                <ChevronDown
                                  className={cn(
                                    "size-3.5 shrink-0 text-muted-foreground transition-transform",
                                    open && "rotate-180",
                                  )}
                                />
                              </span>
                              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                                {r.currency} ·{" "}
                                {r.linked.length
                                  ? t("funds.linkCount", { count: r.linked.length })
                                  : t("funds.full")}
                              </span>
                            </span>
                          </button>
                          <div className="min-w-0 wrap-anywhere md:text-right">
                            <span className="mb-1 block text-xs text-muted-foreground md:hidden">
                              {t("funds.balance")}
                            </span>
                            {r.saved ? fmt(r.saved.balance) : "—"}
                            {r.coverage !== null && (
                              <span
                                role="progressbar"
                                aria-valuenow={r.coverage}
                                aria-label={t("funds.coverage")}
                                title={t("funds.coverage") + " " + r.coverage + "%"}
                                className="mt-1.5 block h-1 w-20 max-w-full overflow-hidden rounded-full bg-muted md:ml-auto"
                              >
                                <span
                                  className={cn(
                                    "block h-full rounded-full",
                                    r.gap ? "bg-destructive" : "bg-emerald-500",
                                  )}
                                  style={{ width: r.coverage + "%" }}
                                />
                              </span>
                            )}
                            {!!r.saved?.reserve && (
                              <span className="block text-xs text-muted-foreground">
                                {t("funds.reserve")} {fmt(r.saved.reserve)}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 text-right wrap-anywhere">
                            <span className="mb-1 block text-xs text-muted-foreground md:hidden">
                              {t("funds.pending")}
                            </span>
                            {r.due ? fmt(r.due) : <span className="text-muted-foreground">—</span>}
                            {!!r.prior && (
                              <span className="block text-xs text-muted-foreground">
                                {t("funds.previous")} {fmt(r.prior)}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 text-right wrap-anywhere">
                            <span className="mb-1 block text-xs text-muted-foreground md:hidden">
                              {t("funds.total")}
                            </span>
                            {r.gap === null ? (
                              <span className="text-xs text-muted-foreground">{t("funds.unrecorded")}</span>
                            ) : r.gap ? (
                              <>
                                <strong className="text-base text-destructive">{fmt(r.gap)}</strong>
                                <span className="block text-xs text-muted-foreground">
                                  {r.first
                                    ? t("funds.first", { date: r.first.slice(5) })
                                    : t("funds.reserveOnly")}
                                </span>
                              </>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                                <CircleCheck className="size-3.5" />
                                {t("funds.enough")}
                              </span>
                            )}
                          </div>
                          <div className="col-span-3 flex flex-wrap justify-end gap-2 md:col-span-1 md:gap-1">
                            {r.saved && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="min-h-11 px-3 md:min-h-9 md:px-2"
                                onClick={() => setEditor({ row: r, add: false })}
                              >
                                {t("funds.edit")}
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant={r.gap ? "default" : "outline"}
                              className="min-h-11 px-3 md:min-h-9 md:px-2"
                              onClick={() => setEditor({ row: r, add: !!r.saved })}
                            >
                              <ArrowDownToLine />
                              {t(r.saved ? "funds.deposit" : "funds.record")}
                            </Button>
                          </div>
                        </div>
                        {open && <FundDetails chargesOnly={focused} row={r} month={month} fmt={fmt} edit={editSubscription} />}
                      </article>
                    );
                  })}
                </>
              )}
            </section>
            {editor && (
              <FundEditor
                editor={editor}
                rows={rows}
                defaultCurrency={settings.data?.defaultCurrency ?? "CNY"}
                close={() => setEditor(null)}
              />
            )}
            {editDialog}
          </>
        )}
      </main>
    </div>
  );
}
function FundEditor({
  editor,
  rows,
  defaultCurrency,
  close,
}: {
  editor: Editor;
  rows: FundRow[];
  defaultCurrency: string;
  close: () => void;
}) {
  const { config } = useCustomConfigState();
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const { row, add } = editor;
  const [method, setMethod] = useState(row?.method ?? "");
  const [currency, setCurrency] = useState(row?.currency ?? defaultCurrency);
  const [amount, setAmount] = useState(
    add
      ? row?.gap
        ? String(row.gap / scale)
        : ""
      : row?.saved
        ? String(Math.max(0, row.saved.balance) / scale)
        : "",
  );
  const [reserve, setReserve] = useState(String((row?.saved?.reserve ?? 0) / scale));
  const suggested = add && row?.after != null ? (Math.round(Number(reserve) * scale) - row.after) / scale : 0;
  const duplicate = !row && rows.some((r) => r.key === fundKey(method, currency) && r.saved);
  const save = useMutation({
    mutationFn: () =>
      apiFetch("/api/app/funds", savedFundResponse, {
        method: "PUT",
        body: JSON.stringify({
          method,
          currency,
          amount,
          reserve,
          add,
          revision: row?.saved?.revision ?? 0,
        }),
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: fundsKey });
      close();
    },
    onError: () => client.invalidateQueries({ queryKey: fundsKey }),
  });
  const item = config.paymentMethods.find((m) => m.value === method);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
    >
      <DialogContent closeLabel={t("common.close")}>
        <DialogHeader>
          <DialogTitle>
            {t(!row ? "funds.add" : add ? "funds.deposit" : row.saved ? "funds.set" : "funds.record")}
          </DialogTitle>
          <DialogDescription>{t("funds.hint")}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (!save.isPending && !duplicate) save.mutate();
          }}
        >
          {row ? (
            <div className="rounded-lg bg-muted p-3 font-semibold">
              {item ? getConfigItemLabel(item, locale) : method} · {currency}{" "}
              {row.saved && " · " + t("funds.balance") + " " + row.saved.balance / scale}
            </div>
          ) : (
            <div className="flex gap-2">
              <select
                className={cn(selectStyle, "min-w-0 flex-1")}
                aria-label={t("funds.method")}
                required
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                <option value="">{t("funds.select")}</option>
                {config.paymentMethods.map((m) => (
                  <option key={m.value} value={m.value}>
                    {getConfigItemLabel(m, locale)}
                  </option>
                ))}
              </select>
              <select
                className={selectStyle}
                aria-label={t("funds.currency")}
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                {[...new Set([defaultCurrency, ...config.currencies.map((c) => c.value)])].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
          )}
          <label className="grid gap-2">
            {t(add ? "funds.amount" : "funds.balance")}
            <Input
              required
              type="number"
              min={add ? 0.000001 : 0}
              max={1000000000}
              step="0.000001"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          {suggested > 0 && suggested <= 1e9 && (
            <Button
              className="justify-self-start"
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAmount(String(suggested))}
            >
              {t("funds.fill")} · {suggested} {currency}
            </Button>
          )}
          <label className="grid gap-2">
            {t("funds.reserve")}
            <Input
              required
              type="number"
              min="0"
              max={1000000000}
              step="0.000001"
              value={reserve}
              onChange={(e) => setReserve(e.target.value)}
            />
          </label>
          {add && row?.saved && (
            <p>
              {t("funds.adjusted")} · {currency}{" "}
              {((row.saved.balance + Math.round(Number(amount) * scale)) / scale).toLocaleString(locale, {
                maximumFractionDigits: 6,
              })}
            </p>
          )}
          {(duplicate || save.isError) && (
            <p role="alert" className="text-destructive">
              {t(duplicate ? "funds.duplicate" : "funds.failed")}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={duplicate || save.isPending}>
              {t("funds.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
