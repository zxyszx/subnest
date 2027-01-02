import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpDown,
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CirclePlus,
  CircleX,
  Clock,
  ExternalLink,
  Plus,
  X,
} from "lucide-react";
import { subtractMoney, compareMoney } from "@renewlet/shared/money";
import { Header } from "@/components/header";
import { useRouteReady } from "@/components/route-progress";

import { useSettingsEnvelope } from "@/hooks/use-settings";
import { useZonedToday } from "@/hooks/use-zoned-today";
import { useI18n } from "@/i18n/I18nProvider";
import type { MessageKey } from "@/i18n/messages";
import { useRouter, useSearchParams } from "@/lib/router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useWorkspacePagination, WorkspacePagination } from "@/components/workspace-pagination";
import { SharingLedgerDialog } from "@/components/sharing-ledger-dialog";
import { AddOrder } from "@/components/add-order";
import { orderOptions, cycles, cycleOf, kinds, statuses, orderTime } from "@/services/order-service";
import "@/styles/orders.css";

type Sort = "createdAt" | "paid" | "status" | "remainingAmount";
function Filter({
  label,
  value,
  choices,
  onChange,
}: {
  label: MessageKey;
  value: string;
  choices: Record<string, MessageKey>;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  return (
    <label className="inline-flex h-9 items-center gap-2 rounded-md border border-dashed bg-card px-3 text-sm font-medium">
      <CirclePlus size={15} />
      <select
        aria-label={t(label)}
        className="cursor-pointer appearance-none bg-card"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{t(label)}</option>
        {Object.entries(choices).map(([id, key]) => (
          <option key={id} value={id}>
            {t(key)}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function Orders() {
  useRouteReady();
  const { t, formatCurrency, locale } = useI18n();
  const zone = useSettingsEnvelope().data?.settings.timezone ?? "UTC";
  const today = useZonedToday(zone);
  const params = useSearchParams();
  const router = useRouter();
  const users = params.getAll("user_id");

  const query = useQuery(orderOptions(users));
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [cycle, setCycle] = useState("");
  const [status, setStatus] = useState("");
  const [size, setSize] = useState(20);
  const [selected, setSelected] = useState("");
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useState<{ key: Sort; desc: boolean }>({ key: "createdAt", desc: true });
  const scoped = useMemo(
    () =>
      query.data?.orders.map((o) => ({
        ...o,
        type: o.kind || ("legacy" as const),
        cycle: cycleOf(o),
        paid: subtractMoney(o.paidAmount, o.refundAmount),
        search: [o.id, o.memberName, o.memberContact, o.plan, o.periodStart, o.periodEnd].join(" ").toLowerCase(),
      })) ?? [],
    [query.data],
  );
  const needle = search.trim().toLowerCase();
  const filtered = scoped
    .filter(
      (o) =>
        (!kind || o.type === kind) &&
        (!cycle || String(o.cycle) === cycle) &&
        (!status || status === o.status) &&
        o.search.includes(needle),
    )
    .sort((a, b) => {
      const key = sort.key;
      const diff =
        key === "status"
          ? a.status.localeCompare(b.status)
          : key === "createdAt"
            ? Date.parse(a.createdAt || "1970-01-01") - Date.parse(b.createdAt || "1970-01-01")
            : a.currency.localeCompare(b.currency) || compareMoney(a[key], b[key]);
      return (diff || a.id.localeCompare(b.id)) * (sort.desc ? -1 : 1);
    });
  const pagination = useWorkspacePagination(
    filtered,
    JSON.stringify([users, search, kind, cycle, status, size, sort]),
    size,
  );
  const detail = scoped.find((o) => o.id === selected);
  const failed = query.isError;
  const pending = query.isPending;
  function heading(key: Sort, label: MessageKey) {
    const Icon = sort.key !== key ? ArrowUpDown : sort.desc ? ArrowDown : ArrowUp;
    return (
      <th aria-sort={sort.key !== key ? "none" : sort.desc ? "descending" : "ascending"}>
        <button
          className="inline-flex items-center gap-1"
          onClick={() => setSort({ key, desc: key !== sort.key || !sort.desc })}
        >
          {t(label)}
          <Icon size={14} />
        </button>
      </th>
    );
  }
  return (
    <div className="app-page">
      <Header />
      <main className="app-main orders-main">
        <h1 className="text-2xl font-bold tracking-tight">{t("sharing.orders")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("sharing.orderHelp")}</p>
        <div className="my-4 flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setAdding(true)}>
            <Plus />
            {t("sharing.orderAdd")}
          </Button>
          <Input
            className="min-w-0 max-w-full sm:w-72"
            aria-label={t("sharing.orderSearch")}
            placeholder={t("sharing.orderSearch")}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Filter label="sharing.orderType" choices={kinds} value={kind} onChange={setKind} />
          <Filter label="sharing.orderCycle" choices={cycles} value={cycle} onChange={setCycle} />
          <Filter label="sharing.orderStatus" choices={statuses} value={status} onChange={setStatus} />
          {!!users.length && (
            <span className="max-w-full truncate rounded-md bg-secondary px-3 py-2 text-xs">
              {t("sharing.orderUser")} · {scoped[0]?.memberContact || scoped[0]?.memberName || "—"}
            </span>
          )}
          {users.length || kind || cycle || status || search ? (
            <Button
              variant="ghost"
              onClick={() => {
                setSearch("");
                setCycle("");
                setKind("");
                setStatus("");
                if (users.length) router.replace("/orders");
              }}
            >
              {t("sharing.orderReset")}
              <X />
            </Button>
          ) : null}
        </div>
        <div className="overflow-hidden rounded-lg border bg-card">
          <table className="orders-table w-full text-left text-sm">
            <thead>
              <tr>
                <th>{t("sharing.orderId")}</th>
                <th>{t("sharing.orderType")}</th>
                <th>{t("sharing.orderPlan")}</th>
                <th>{t("sharing.orderCycle")}</th>
                {heading("paid", "sharing.orderPaid")}
                {heading("status", "sharing.orderStatus")}
                <th>{t("sharing.orderMember")}</th>
                {heading("remainingAmount", "sharing.balanceDue")}
                {heading("createdAt", "sharing.orderCreated")}
              </tr>
            </thead>
            <tbody>
              {pagination.items.map((o) => {
                const Icon = o.status === "paid" ? CircleCheck : o.status === "void" ? CircleX : Clock;
                return (
                  <tr key={o.id}>
                    <td>
                      <button
                        type="button"
                        className="inline-flex min-h-9 items-center gap-2 font-mono hover:underline"
                        title={o.id}
                        aria-label={t("sharing.orderDetail") + " " + o.id}
                        onClick={() => setSelected(o.id)}
                      >
                        {o.id.slice(0, 3)}…{o.id.slice(-3)}
                        <ExternalLink size={15} className="text-muted-foreground" />
                      </button>
                    </td>
                    <td>
                      <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium">{t(kinds[o.type])}</span>
                    </td>
                    <td className="font-semibold">
                      {o.plan}{" "}
                      <small className="font-normal text-muted-foreground">
                        {t("sharing.seatNumber")} {o.seatNumber || "—"}
                      </small>
                    </td>
                    <td title={o.periodStart + " → " + o.periodEnd}>
                      <span className="rounded-md bg-muted px-2 py-1 text-xs">{t(cycles[o.cycle])}</span>
                    </td>
                    <td data-label={t("sharing.orderPaid")}>{formatCurrency(o.paid, o.currency)}</td>
                    <td>
                      <span className="inline-flex items-center gap-2 font-medium">
                        <Icon
                          size={15}
                          className={
                            o.status === "paid"
                              ? "text-emerald-500"
                              : o.status === "void" || o.status === "overdue"
                                ? "text-destructive"
                                : "text-amber-500"
                          }
                        />
                        {t(statuses[o.status])}
                      </span>
                    </td>
                    <td title={o.memberName}>{o.memberContact || o.memberName || "—"}</td>
                    <td data-label={t("sharing.balanceDue")}>{formatCurrency(o.remainingAmount, o.currency)}</td>
                    <td className="text-muted-foreground">{orderTime(o.createdAt, locale, zone)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {failed ? (
            <div role="alert" className="p-6 text-center">
              {t("sharing.ledgerLoadFailed")}{" "}
              <Button
                variant="outline"
                onClick={() => {
                  void query.refetch();
                }}
              >
                {t("sharing.retryLinks")}
              </Button>
            </div>
          ) : pending || !filtered.length ? (
            <p role="status" className="p-10 text-center text-muted-foreground">
              {t(pending ? "common.loading" : "sharing.orderEmpty")}
            </p>
          ) : null}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <label>
            {t("sharing.orderSize")}{" "}
            <select
              value={size}
              className="rounded-md border bg-card p-2"
              onChange={(e) => setSize(Number(e.target.value))}
            >
              {[20, 50, 100].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <WorkspacePagination {...pagination} />
        </div>
        {detail && <SharingLedgerDialog order={detail} timeZone={zone} onClose={() => setSelected("")} />}
        {adding && <AddOrder today={today} close={() => setAdding(false)} />}
      </main>
    </div>
  );
}
