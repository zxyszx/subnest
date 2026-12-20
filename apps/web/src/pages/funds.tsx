import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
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
import { todayDateOnlyInTimeZone, addDateOnly } from "@/lib/time/date-only";
import {
  fundsResponse,
  savedFundResponse,
  planFunds,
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
    queryFn: ({ signal }) =>
      apiFetch("/api/app/funds", fundsResponse, { signal }),
    refetchOnMount: "always",
  });
  const [next, setNext] = useState(false);
  const [selectedCurrency, setSelectedCurrency] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const loading =
    pending ||
    subscriptions.isPending ||
    settings.isPending ||
    accounts.isPending;
  useRouteReady(loading);
  const today = todayDateOnlyInTimeZone(
    new Date(),
    settings.data?.timezone ?? "UTC",
  );
  const month = addDateOnly(today.slice(0, 7) + "-01", {
    months: next ? 1 : 0,
  }).slice(0, 7);
  const rows = useMemo(
    () =>
      planFunds(
        subscriptions.data ?? [],
        accounts.data?.accounts ?? [],
        today,
        next,
      ),
    [subscriptions.data, accounts.data, today, next],
  );
  const methods = new Map(
    config.paymentMethods.map((item) => [item.value, item]),
  );
  function label(method: string) {
    const item = methods.get(method);
    return item
      ? getConfigItemLabel(item, locale)
      : method || t("funds.unbound");
  }
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  const fmt = (value: number) => number.format(value / scale);
  const totals = new Map<string, { due: number; gap: number }>();
  for (const r of rows) {
    const sum = totals.get(r.currency) ?? { due: 0, gap: 0 };
    sum.due += r.due;
    sum.gap += r.gap ?? 0;
    totals.set(r.currency, sum);
  }
  const filters = [
    { id: "all", title: t("funds.all"), count: rows.length },
    {
      id: "short",
      title: t("funds.short"),
      count: rows.filter((r) => r.gap).length,
    },
    {
      id: "unknown",
      title: t("funds.unknown"),
      count: rows.filter((r) => !r.saved).length,
    },
  ];
  const visible = rows.filter(
    (r) =>
      (!selectedCurrency || r.currency === selectedCurrency) &&
      (filter === "all" || (filter === "short" ? r.gap : !r.saved)) &&
      [label(r.method), r.currency, ...r.terms]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const failed = accounts.isError || settings.isError || subscriptions.isError;
  const columns =
    "grid grid-cols-2 gap-3 px-4 py-3 lg:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))_10rem] lg:items-center";
  const titles = [
    t("funds.method"),
    t("funds.balance"),
    t("funds.pending"),
    t("funds.reserve"),
    t("funds.total"),
  ];
  return (
    <div className="app-page bg-background">
      <Header />
      <main className="app-main sharing-main workspace-list-layout gap-4">
        <WorkspacePageHeading
          className="mb-0"
          title={t("nav.funds")}
          description={t("funds.intro")}
          actions={
            <Button
              disabled={loading || failed}
              onClick={() => setEditor({ add: false })}
            >
              <Plus className="size-4" />
              {t("funds.add")}
            </Button>
          }
        />
        {loading || failed ? (
          <p role="status">{t(failed ? "funds.error" : "funds.loading")}</p>
        ) : (
          <>
            <section className="rounded-xl border bg-card/75 p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Wallet className="size-5 text-primary" />
                  <strong>{month}</strong>
                  <span className="text-sm text-muted-foreground">
                    {rows.length} {t("funds.number")}
                  </span>
                </div>
                <div className="flex gap-1 rounded-lg bg-muted p-1">
                  {[false, true].map((v) => (
                    <Button
                      key={String(v)}
                      size="sm"
                      variant={v === next ? "default" : "ghost"}
                      aria-pressed={v === next}
                      onClick={() => setNext(v)}
                    >
                      {t(v ? "funds.next" : "funds.now")}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                {[...totals].map(([currency, sum]) => (
                  <button
                    type="button"
                    key={currency}
                    onClick={() =>
                      setSelectedCurrency(
                        selectedCurrency === currency ? "" : currency,
                      )
                    }
                    aria-pressed={selectedCurrency === currency}
                    className={cn(
                      "flex min-w-56 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border bg-background/60 px-3 py-2 text-left hover:border-primary",
                      selectedCurrency === currency && "border-primary",
                    )}
                  >
                    <span className="flex items-center gap-3 text-sm">
                      <strong>{currency}</strong>
                      <span className="text-muted-foreground">
                        {t("funds.total")}
                      </span>
                    </span>
                    <strong
                      className={cn(
                        "wrap-anywhere text-xl tabular-nums",
                        sum.gap && "text-primary",
                      )}
                    >
                      {fmt(sum.gap)}
                    </strong>
                    <span className="text-xs text-muted-foreground">
                      {t("funds.pending")} · {fmt(sum.due)}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">
                {next ? t("funds.nextHint") : t("funds.by")} {t("funds.how")}
              </p>
            </section>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative w-full sm:w-72">
                <Search className="absolute top-3 left-3 size-4 text-muted-foreground" />
                <Input
                  className="pl-9"
                  type="search"
                  placeholder={t("funds.search")}
                  aria-label={t("funds.search")}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {filters.map((f) => (
                  <Button
                    key={f.id}
                    size="sm"
                    className="px-2 text-xs sm:text-sm"
                    aria-pressed={filter === f.id}
                    variant={filter === f.id ? "default" : "outline"}
                    onClick={() => setFilter(f.id)}
                  >
                    {f.title} {f.count}
                  </Button>
                ))}
              </div>
            </div>
            <section className="divide-y rounded-xl border bg-card/85 text-sm tabular-nums shadow-sm">
              <div
                className={cn(
                  columns,
                  "hidden text-xs text-muted-foreground lg:grid",
                )}
              >
                {titles.map((title) => (
                  <span key={title}>{title}</span>
                ))}
              </div>
              {!visible.length && (
                <p className="p-8 text-center text-muted-foreground">
                  {t("funds.empty")}
                </p>
              )}
              {visible.map((r) => {
                const icon = methods.get(r.method)?.icon;
                const open = expanded === r.key;
                return (
                  <article key={r.key}>
                    <div className={columns}>
                      <button
                        className="col-span-2 flex min-w-0 items-center gap-2 text-left lg:col-span-1"
                        onClick={() => setExpanded(open ? "" : r.key)}
                        aria-expanded={open}
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-background">
                          {icon ? (
                            <AuthorizedImage
                              src={icon}
                              alt=""
                              className="size-6 object-contain"
                            />
                          ) : (
                            <Wallet className="size-5 text-primary" />
                          )}
                        </span>
                        <span className="min-w-0">
                          <strong className="block truncate">
                            {label(r.method)}
                          </strong>
                          <small className="text-muted-foreground">
                            {r.currency}
                          </small>
                        </span>
                        <ChevronDown
                          className={cn(
                            "size-4 shrink-0",
                            open && "rotate-180",
                          )}
                        />
                      </button>
                      {[r.saved?.balance, r.due, r.saved?.reserve, r.gap].map(
                        (value, i) => (
                          <div key={i} className="wrap-anywhere">
                            <span className="block text-xs text-muted-foreground lg:hidden">
                              {titles[i + 1]}
                            </span>
                            <span
                              className={cn(
                                i === 3 && "font-semibold",
                                i === 3 &&
                                  value != null &&
                                  (value > 0
                                    ? "text-destructive"
                                    : "text-emerald-700 dark:text-emerald-400"),
                              )}
                            >
                              {value == null
                                ? i === 3
                                  ? t("funds.unknown")
                                  : "—"
                                : i === 3 && !value
                                  ? t("funds.enough")
                                  : fmt(value)}
                            </span>
                            {i === 3 && r.first && (
                              <small className="block text-muted-foreground">
                                {t("funds.first")} {r.first.slice(5)}
                              </small>
                            )}
                          </div>
                        ),
                      )}
                      <div className="col-span-2 flex flex-wrap justify-end gap-1 lg:col-span-1">
                        {!r.method ? (
                          <small>{t("funds.missing")}</small>
                        ) : (
                          <>
                            {r.saved && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setEditor({ row: r, add: false })
                                }
                              >
                                {t("funds.edit")}
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant={r.gap ? "default" : "outline"}
                              onClick={() =>
                                setEditor({ row: r, add: !!r.saved })
                              }
                            >
                              <ArrowDownToLine className="size-4" />
                              {t(r.saved ? "funds.deposit" : "funds.record")}
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                    {open && (
                      <div className="space-y-2 bg-muted/50 p-4 text-sm">
                        <div className="flex flex-wrap justify-between gap-2 font-medium">
                          <span>
                            {t("funds.detail")} · {r.currency}
                          </span>
                          {r.after !== null && (
                            <span>
                              {t("funds.after")} {fmt(r.after)}
                            </span>
                          )}
                        </div>
                        {r.prior > 0 && (
                          <p>
                            {t("funds.previous")} {fmt(r.prior)}
                          </p>
                        )}
                        {!r.charges.length && <p>{t("funds.none")}</p>}
                        {r.charges.map((c, i) => (
                          <div
                            key={i}
                            className="flex gap-3 text-muted-foreground"
                          >
                            <span>{c.date}</span>
                            <span className="min-w-0 flex-1 truncate">
                              {c.name} {c.card && " · •••• " + c.card.slice(-4)}
                            </span>
                            <span>{fmt(c.amount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
            {editor && (
              <FundEditor
                editor={editor}
                rows={rows}
                defaultCurrency={settings.data?.defaultCurrency ?? "CNY"}
                close={() => setEditor(null)}
              />
            )}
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
  const [reserve, setReserve] = useState(
    String((row?.saved?.reserve ?? 0) / scale),
  );
  const duplicate =
    !row && rows.some((r) => r.key === fundKey(method, currency) && r.saved);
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t(
              !row
                ? "funds.add"
                : add
                  ? "funds.deposit"
                  : row.saved
                    ? "funds.set"
                    : "funds.record",
            )}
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
              {row.saved &&
                " · " + t("funds.balance") + " " + row.saved.balance / scale}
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
                {[
                  ...new Set([
                    defaultCurrency,
                    ...config.currencies.map((c) => c.value),
                  ]),
                ].map((c) => (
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
              {(
                (row.saved.balance + Math.round(Number(amount) * scale)) /
                scale
              ).toLocaleString(locale, { maximumFractionDigits: 6 })}
            </p>
          )}
          {(duplicate || save.isError) && (
            <p role="alert" className="text-destructive">
              {t(duplicate ? "funds.duplicate" : "funds.failed")}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={save.isPending}
              onClick={close}
            >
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
