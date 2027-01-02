import { useRouter } from "@/lib/router";
import { needsDateReview } from "@/lib/sharing-billing";
import { SharingSeatPicker } from "@/components/sharing-seat-picker";
import { MemberPlatforms } from "@/components/member-platforms";
import { useIsMobileOverlay } from "@/components/ui/mobile-overlay";
import "@/styles/member-directory.css";
import { useWorkspacePagination, WorkspacePagination } from "@/components/workspace-pagination";
import { MemberIdentity, compareNames, buildIdentities, identityKey } from "@/components/member-identity";
import { sharingPlatformLogo } from "@/lib/sharing-platform-logo";
import { lazy, Suspense, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ReceiptText,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  MoreHorizontal,
  Link2,
  Link2Off,
  Trash2,
  RefreshCw,
  Plus,
  Users,
  Pencil,
} from "lucide-react";
import type { SharingAccount, SharingSeat } from "@renewlet/shared/schemas/sharing";
import { Header } from "@/components/header";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { useRouteReady } from "@/components/route-progress";
import { useSharingAccounts } from "@/hooks/use-sharing";
import { useSettingsEnvelope } from "@/hooks/use-settings";
import { useZonedToday } from "@/hooks/use-zoned-today";
import { daysBetweenDateOnly } from "@/lib/time/date-only";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuPortal,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu";

import { SubscriptionLogo } from "@/components/subscription-logo";
import { toast } from "@/components/ui/sonner";
import { copyTextToClipboard } from "@/shared/browser/clipboard";
import { directoryOptions, memberCommand, type Profile } from "@/services/member-service";

const SharingSeatDialog = lazy(() =>
  import("@/components/sharing-account-detail-dialog").then((module) => ({ default: module.SharingSeatDialog })),
);
type Row = { seat: SharingSeat; account: SharingAccount; profile: string; orderKey: string };
type Edit = {
  row: Row;
  mode: "renew" | "edit";
};
const quickFilters = [
  "sharing.memberRecent",
  "sharing.dateReview",
  "dashboard.dueToday",
  "sharing.memberPending",
  "status.paused",
  "sharing.memberOverdue",
] as const;
const emptyProfile = { id: "", label: "", active: false };
function service({ account, seat }: Row) {
  return account.subscription.platformName + " #" + account.accountNumber + " · " + seat.seatNumber;
}
function SeatActions({ list, onEdit }: { list: Row[]; onEdit: (edit: Edit) => void }) {
  const { t } = useI18n();
  const mobile = useIsMobileOverlay();
  const [open, setOpen] = useState("");
  const first = list[0];
  if (!first) return null;
  return (
    <>
      {(["edit", "renew"] as const).map((mode) => {
        if (mode === "edit" && list.length === 1) return null;
        const Icon = mode === "edit" ? Pencil : RefreshCw;
        const label = t(
          mode === "edit" ? "sharing.editSeat" : "sharing.renewSeat",
        );
        const disabled = (row: Row) => mode === "renew" && row.seat.status === "archived";
        if (list.length === 1)
          return (
            <DropdownMenuItem key={mode} disabled={disabled(first)} onSelect={() => onEdit({ row: first, mode })}>
              <Icon />
              {label}
            </DropdownMenuItem>
          );
        const options = list.map((row) => (
          <DropdownMenuItem key={row.seat.id} disabled={disabled(row)} onSelect={() => onEdit({ row, mode })}>
            {service(row)}
          </DropdownMenuItem>
        ));
        if (mobile)
          return (
            <div key={mode}>
              <DropdownMenuItem
                aria-expanded={open === mode}
                onSelect={(e) => {
                  e.preventDefault();
                  setOpen(open === mode ? "" : mode);
                }}
              >
                <Icon />
                {label}
                <span aria-hidden="true" className="ml-auto">
                  {open === mode ? "−" : "+"}
                </span>
              </DropdownMenuItem>
              {open === mode && <div className="ml-6 border-l">{options}</div>}
            </div>
          );
        return (
          <DropdownMenuSub key={mode}>
            <DropdownMenuSubTrigger>
              <Icon />
              {label}
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent className="member-actions" collisionPadding={8} sideOffset={4}>
                {options}
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
        );
      })}
    </>
  );
}
export default function Members() {
  useRouteReady();
  const router = useRouter();
  const { t } = useI18n();
  const today = useZonedToday(useSettingsEnvelope().data?.settings.timezone ?? "UTC");
  const query = useQuery(directoryOptions);
  const accounts = useSharingAccounts();
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [platform, setPlatform] = useState("");
  const [quick, setQuick] = useState<(typeof quickFilters)[number]>();
  const [descending, setDescending] = useState(false);
  const [sort, setSort] = useState("contact");
  const [edit, setEdit] = useState<Edit>();
  const [binding, setBinding] = useState<Profile>();
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [term, setTerm] = useState("");
  const [picking, setPicking] = useState(false);
  const data = query.data;
  const profiles = data?.profiles ?? [];
  const byAccount = new Map(accounts.data?.accounts.map((a) => [a.id, a]));
  const platforms = Array.from(new Set(accounts.data?.accounts.map((a) => a.subscription.platformName))).sort();
  const rows: Row[] = (data?.items ?? [])
    .flatMap((item) => {
      const account = byAccount.get(item.accountId);
      return account ? [{ account, seat: item.seat, profile: item.profile, orderKey: item.orderKey || item.profile }] : [];
    })
    .sort((a, b) => (a.seat.expiresAt || "z").localeCompare(b.seat.expiresAt || "z"));
  const names = new Map(profiles.map((p) => [p.id, p.label]));
  const matches = (r: Row, q: string) =>
    [names.get(r.profile), r.seat.memberName, r.seat.contact, r.seat.notes, r.account.loginAccount, service(r)]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase());
  const occupied = rows.filter((r) => r.seat.memberName && r.seat.status !== "vacant");
  const identities = buildIdentities(occupied);

  const hits = new Set(occupied.filter((r) => matches(r, search)).map(identityKey));
  const searched = occupied.filter((r) => hits.has(identityKey(r)));
  const quickCounts = new Map(quickFilters.map((key) => [key, new Set<string>()]));
  const matched = searched.filter((row) => {
    const { seat, account } = row;
    const joinedAt = seat.joinedAt ?? seat.startDate;
    const flags = {
      "sharing.dateReview": needsDateReview(seat),
      "sharing.memberRecent":
        !!joinedAt && joinedAt <= today && daysBetweenDateOnly(joinedAt, today) < 7,
      "dashboard.dueToday": seat.status === "active" && seat.expiresAt === today,
      "sharing.memberPending": ["pending", "partial", "overdue"].includes(seat.currentReceivable?.status ?? ""),
      "status.paused": seat.status === "paused",
      "sharing.memberOverdue": !!seat.expiresAt && seat.expiresAt < today,
    };
    if (!platform || platform === "__none" || platform === account.subscription.platformName) {
      for (const key of quickFilters) if (flags[key]) quickCounts.get(key)?.add(identityKey(row));
    }
    return !quick || flags[quick];
  });
  const assigned = new Set(occupied.map((r) => r.profile));
  const unassigned = quick
    ? []
    : profiles.filter(
        (p) =>
          !assigned.has(p.id) &&
          [p.label, p.contact].join(" ").toLowerCase().includes(search.trim().toLowerCase()),
      );
  const groups = new Map<string, Row[]>();
  const platformCounts = new Map<string, Set<string>>();
  const all = new Set(unassigned.map((p) => p.id));
  for (const row of matched) {
    const name = row.account.subscription.platformName;
    const show = !platform || platform === name;
    const key = identityKey(row);
    all.add(key);
    const ids = platformCounts.get(name) ?? new Set<string>();
    ids.add(key);
    platformCounts.set(name, ids);
    if (!show) continue;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  if (!platform || platform === "__none") for (const p of unassigned) groups.set(p.id, []);
  const entries = Array.from(groups);
  const contact = (id: string) =>
    identities.get(id)?.values().next().value?.contact?.trim() ||
    profiles.find((p) => p.id === id)?.contact ||
    groups.get(id)?.[0]?.seat.memberName ||
    names.get(id) ||
    "";
  if (sort === "contact") entries.sort(([a], [b]) => compareNames(contact(a), contact(b)));
  if (descending) entries.reverse();
  entries.sort((a, b) => Number(!a[1].length) - Number(!b[1].length));
  const pagination = useWorkspacePagination(
    entries,
    JSON.stringify([search, platform, quick, sort, descending]),
    20,
  );

  function sortIcon(column: string) {
    const Icon = sort !== column ? ArrowUpDown : descending ? ArrowDown : ArrowUp;
    return <Icon className="inline size-3" aria-hidden="true" />;
  }
  function changeSort(next: string) {
    setDescending(sort === next && !descending);
    setSort(next);
  }
  const platformsToShow = ["", ...platforms, ...(unassigned.length || platform === "__none" ? ["__none"] : [])];
  const details = new Map<string, { seats: SharingSeat[] }>();
  if (picking)
    for (const { account, seat } of rows) {
      const detail = details.get(account.id) ?? { seats: [] };
      detail.seats.push(seat);
      details.set(account.id, detail);
    }
  const mutation = useMutation({
    mutationFn: memberCommand,
    gcTime: 0,
    onSuccess: async (result, command) => {
      setBinding(undefined);
      if (result.key) {
        const copied = await copyTextToClipboard(
          new URL("/u#" + result.key, result.origin ?? window.location.origin).href,
        );
        toast[copied.ok ? "success" : "error"](
          t(
            copied.ok
              ? "sharing.copySuccess"
              : command.action === "reset"
                ? "sharing.memberResetCopyFailed"
                : "sharing.copyFailed",
          ),
        );
      } else toast.success(t("sharing.memberSaved"));
      await client.invalidateQueries({ queryKey: ["sharing"] });
    },
    onError: () => toast.error(t("sharing.memberFailed")),
  });
  function bind(p: Profile, row?: Row) {
    setTerm("");
    setBinding(p);
    setSelected(
      Object.fromEntries(
        occupied
          .filter((r) => (p.id ? r.profile === p.id : row && !r.profile && identityKey(r) === identityKey(row)))
          .map((r) => [r.seat.id, r.seat.version ?? ""]),
      ),
    );
  }
  const failed = query.isError || accounts.isError;
  const pending = query.isPending || accounts.isPending;
  return (
    <div className="app-page member-directory">
      <Header />
      <main className="app-main member-main">
        <WorkspacePageHeading
          title={t("sharing.members")}
          actions={
            <Button className="member-add" onClick={() => setPicking(true)}>
              <Plus />
              {t("sharing.addTenant")}
            </Button>
          }
        />
        <section>
          <div className="member-tools">
            <div className="member-search">
              <Search size={16} aria-hidden="true" />
              <Input
                type="search"
                value={search}
                placeholder={t("sharing.memberLookup")}
                aria-label={t("sharing.memberLookup")}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="member-quick">
              {quickFilters.map((key) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={quick === key}
                  onClick={() => {
                    setQuick(quick === key ? undefined : key);
                    if (platform === "__none") setPlatform("");
                  }}
                >
                  {t(key)} <span aria-hidden="true">{quickCounts.get(key)?.size}</span>
                </button>
              ))}
            </div>
          </div>
          <MemberPlatforms
            value={platform}
            onChange={setPlatform}
            items={platformsToShow.map((name) => ({
              name,
              label: name && name !== "__none" ? name : t(name ? "sharing.memberNoSeats" : "sharing.memberAll"),
              count: !name
                ? all.size
                : name === "__none"
                  ? unassigned.length
                  : (platformCounts.get(name)?.size ?? 0),
            }))}
          />
          <div className="member-mobile-sort flex gap-4 text-xs lg:hidden">
            <button onClick={() => changeSort("contact")}>
              {t("sharing.contact")} {sortIcon("contact")}
            </button>
            <button onClick={() => changeSort("expiry")}>
              {t("sharing.memberEnd")} {sortIcon("expiry")}
            </button>
          </div>
          <div className="member-table">
            <table>
              <thead>
                <tr>
                  <th aria-sort={sort === "contact" ? (descending ? "descending" : "ascending") : "none"}>
                    <button onClick={() => changeSort("contact")}>
                      {t("sharing.contact")} {sortIcon("contact")}
                    </button>
                  </th>
                  <th className="member-platform">{t("nav.subscriptions")}</th>
                  <th className="member-seat">{t("sharing.seatNumber")}</th>
                  <th
                    className="expiry-date"
                    aria-sort={sort === "expiry" ? (descending ? "descending" : "ascending") : "none"}
                  >
                    <button onClick={() => changeSort("expiry")}>
                      {t("sharing.memberEnd")} {sortIcon("expiry")}
                    </button>
                  </th>
                  <th className="member-status">{t("sharing.statusColumn")}</th>
                  <th className="member-link">{t("sharing.userLink")}</th>
                  <th>{t("sharing.memberAction")}</th>
                </tr>
              </thead>
              {failed || pending || !entries.length ? (
                <tbody>
                  <tr>
                    <td colSpan={7} className="text-center text-muted-foreground">
                      {t(failed ? "sharing.memberFailed" : pending ? "common.loading" : "sharing.memberEmpty")}
                    </td>
                  </tr>
                </tbody>
              ) : (
                pagination.items.map(([key, list]) => {
                  const first = list[0];
                  const profile = profiles.find((p) => p.id === (first ? first.profile : key));
                  const wechatMatches = profile?.contact && (!profile.contactType || profile.contactType === "wechat")
                    ? profiles.filter(p => p.contact === profile.contact && (!p.contactType || p.contactType === "wechat"))
                    : [];
                  const contacts = Array.from(identities.get(key)?.values() ?? []);
                  const assign = () =>
                    bind(profile ?? { ...emptyProfile, label: first?.seat.memberName ?? "" }, first);
                  const span = Math.max(1, list.length);
                  const allExpired =
                    list.length > 0 && list.every(({ seat }) => seat.expiresAt && seat.expiresAt < today);
                  return (
                    <tbody key={key}>
                      {(first ? list : [null]).map((row, index) => {
                        const seat = row?.seat;

                        const days = seat?.expiresAt ? daysBetweenDateOnly(today, seat.expiresAt) : null;
                        return (
                          <tr key={seat?.id ?? key}>
                            {!index && (
                              <MemberIdentity
                                contacts={
                                  !first && profile?.contact
                                    ? [
                                        {
                                          id: profile.id,
                                          contact: profile.contact,
                                          contactType: profile.contactType || null,
                                        },
                                      ]
                                    : contacts
                                }
                                span={span}
                                fallback={first?.seat.memberName || profile?.label || "—"}
                              />
                            )}
                            {row && seat ? (
                              <>
                                <td className="member-platform">
                                  <div className="flex items-center gap-2">
                                    <SubscriptionLogo
                                      size="xs"
                                      name={row.account.subscription.platformName}
                                      logo={sharingPlatformLogo(
                                        row.account.subscription.platformName,
                                        row.account.subscription.logo,
                                      )}
                                    />
                                    <span className="truncate" title={service(row)}>
                                      {row.account.subscription.platformName}{" "}
                                      <span className="member-number">#{row.account.accountNumber}</span>
                                    </span>
                                  </div>
                                </td>
                                <td className="member-seat">
                                  <span className="lg:hidden">{t("sharing.seatNumber")} </span>
                                  {seat.seatNumber}
                                </td>
                                <td className="expiry-date">
                                  <div className="member-expiry">
                                    {seat.expiresAt || t("sharing.linkLongTerm")}
                                    {needsDateReview(seat) && <span className="text-xs text-destructive">{t("sharing.dateReview")}</span>}
                                    {days !== null && (
                                      <span data-days={days <= 3 ? "urgent" : days <= 7 ? "soon" : "normal"}>
                                        {days < 0
                                          ? t("subscription.card.expiredDays", { days: -days })
                                          : days === 0
                                            ? t("common.today")
                                            : t("sharing.memberLeft", { days })}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="member-status">
                                  {seat.status !== "active" ? (
                                    t(seat.status === "paused" ? "status.paused" : "sharing.memberArchive")
                                  ) : days !== null && days < 0 ? (
                                    <span className="member-expired">{t("sharing.memberExpired")}</span>
                                  ) : (seat.accessStart ?? seat.startDate ?? "") > today ? (
                                    <span>{t("sharing.memberFuture")}<time className="block tabular-nums">{seat.accessStart ?? seat.startDate}</time></span>
                                  ) : seat.leaveAtExpiry ? (
                                    <span className="text-amber-700 dark:text-amber-400">
                                      {t("sharing.leaveAtExpiry")}
                                    </span>
                                  ) : (
                                    <span className="member-active">{t("sharing.active")}</span>
                                  )}
                                </td>
                              </>
                            ) : (
                              <td className="member-unassigned" colSpan={4}>
                                {t("sharing.memberNoSeats")}
                              </td>
                            )}
                            {!index && (
                              <>
                                <td rowSpan={span} className="member-link">
                                  {profile && !profile.revoked ? (
                                    <Button
                                      variant="ghost"
                                      disabled={mutation.isPending}
                                      onClick={() => mutation.mutate({ action: "copy", id: profile.id })}
                                    >
                                      <Link2 />
                                      {t("sharing.memberCopy")}
                                    </Button>
                                  ) : (
                                    <span className="hidden text-muted-foreground lg:inline">—</span>
                                  )}
                                </td>
                                <td rowSpan={span} className="member-menu">
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        className="justify-self-end data-[state=open]:bg-muted"
                                        disabled={mutation.isPending}
                                        aria-label={t("sharing.memberAction")}
                                      >
                                        <MoreHorizontal />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent
                                      align="end"
                                      className="member-actions"
                                      collisionPadding={8}
                                    >
                                      {list.length === 1 && first && (
                                        <DropdownMenuItem onSelect={() => setEdit({ row: first, mode: "edit" })}>
                                          <Pencil />
                                          {t("common.edit")}
                                        </DropdownMenuItem>
                                      )}
                                      {!allExpired && (
                                        <DropdownMenuItem onSelect={assign}>
                                          <Users />
                                          {t("sharing.memberBind")}
                                        </DropdownMenuItem>
                                      )}
                                      {profile && (
                                        <>
                                          {!profile.revoked && (
                                            <DropdownMenuItem
                                              onSelect={() => mutation.mutate({ action: "copy", id: profile.id })}
                                            >
                                              <Link2 />
                                              {t("sharing.memberCopy")}
                                            </DropdownMenuItem>
                                          )}
                                          {profile.active && profile.contact && !wechatMatches.some(p => p.revoked) &&
                                            (wechatMatches.length > 1 || !profile.contactType) && (
                                              <DropdownMenuItem onSelect={() => {
                                                const contact = profile.contact;
                                                if (contact && window.confirm(t("sharing.memberWechatConfirm", { contact, count: wechatMatches.length }))) {
                                                  mutation.mutate({
                                                    action: "confirmWechat", id: profile.id, contact,
                                                    duplicates: wechatMatches.filter(p => p.id !== profile.id).map(p => p.id),
                                                  });
                                                }
                                              }}>
                                                <Users />
                                                {t("sharing.memberWechatKeep")}
                                              </DropdownMenuItem>
                                            )}
                                          {(profile.active || profile.revoked) &&
                                            (["reset", "revoke"] as const)
                                              .filter((action) => !profile.revoked || action === "reset")
                                              .map((action) => (
                                                <DropdownMenuItem
                                                  key={action}
                                                  className={
                                                    action === "revoke"
                                                      ? "text-destructive focus:text-destructive"
                                                      : undefined
                                                  }
                                                  onSelect={() => {
                                                    if (window.confirm(t("sharing.memberConfirm")))
                                                      mutation.mutate({ action, id: profile.id });
                                                  }}
                                                >
                                                  {action === "reset" ? <RefreshCw /> : <Link2Off />}
                                                  {t(
                                                    action === "reset"
                                                      ? "sharing.memberReset"
                                                      : "sharing.memberRevoke",
                                                  )}
                                                </DropdownMenuItem>
                                              ))}
                                        </>
                                      )}
                                      {profile && (
                                        <DropdownMenuItem
                                          disabled={assigned.has(profile.id)}
                                          title={assigned.has(profile.id) ? t("sharing.memberDeleteBlocked") : undefined}
                                          className="text-destructive focus:text-destructive"
                                          onSelect={() => {
                                            if (
                                              window.confirm(
                                                t("sharing.memberDeleteConfirm", {
                                                  name: profile.contact || profile.label,
                                                }),
                                              )
                                            )
                                              mutation.mutate({ action: "delete", id: profile.id });
                                          }}
                                        >
                                          <Trash2 />
                                          {t("sharing.memberDelete")}
                                        </DropdownMenuItem>
                                      )}
                                      <DropdownMenuItem onSelect={() => {
                                        const params = new URLSearchParams();
                                        const ids = profile ? [profile.id] : occupied.filter(row => identityKey(row) === key).map(row => row.orderKey);
                                        for (const id of new Set(ids)) params.append("user_id", id || "unknown");
                                        router.push("/orders?" + params.toString());
                                      }}>
                                        <ReceiptText />{t("sharing.orderUser")}
                                      </DropdownMenuItem>
                                      <SeatActions list={list} onEdit={setEdit} />
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  );
                })
              )}
            </table>
          </div>
          <WorkspacePagination {...pagination} />
        </section>
        {picking && (
          <SharingSeatPicker
            open={!edit}
            onOpenChange={setPicking}
            onPick={({ account, seat }) => setEdit({ mode: "edit", row: { account, seat, orderKey: "", profile: "" } })}
            accounts={(accounts.data?.accounts ?? []).filter((a) => a.status === "active")}
            details={details}
            today={today}
            pending={pending}
            failed={failed}
          />
        )}
        <Suspense fallback={null}>
          {edit && (
              <SharingSeatDialog
                today={today}
                mode={edit.mode}
                open
                account={edit.row.account}
                seat={edit.row.seat}
                onOpenChange={(v) => {
                  if (!v) setEdit(undefined);
                }}
              />
            )}
        </Suspense>
        {binding && (
          <Dialog
            open
            onOpenChange={(v) => {
              if (!v) {
                setBinding(undefined);
              }
            }}
          >
            <DialogContent className="max-h-[85dvh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{t(binding?.id ? "sharing.memberBind" : "sharing.memberAdd")}</DialogTitle>
                <DialogDescription>{t("sharing.memberSelect")}</DialogDescription>
              </DialogHeader>
              {binding && (
                <label>
                  {t("sharing.memberNameLabel")}
                  <Input
                    value={binding.label}
                    onChange={(e) => setBinding({ ...binding, label: e.target.value })}
                  />
                </label>
              )}
              <Input
                aria-label={t("sharing.memberLookup")}
                placeholder={t("sharing.memberLookup")}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
              <div className="max-h-72 divide-y overflow-auto">
                {occupied
                  .filter((r) => !r.profile || r.profile === binding.id)
                  .filter((r) => matches(r, term))
                  .map((row) => (
                    <label key={row.seat.id} className="flex items-center gap-3 py-3 text-sm">
                      <input
                        type="checkbox"
                        checked={!!selected[row.seat.id]}
                        onChange={(e) => {
                          const next = { ...selected };
                          if (e.target.checked) next[row.seat.id] = row.seat.version ?? "";
                          else delete next[row.seat.id];
                          setSelected(next);
                        }}
                      />
                      {row.seat.memberName} · {service(row)} · {row.seat.contact}
                    </label>
                  ))}
              </div>
              {binding && (
                <Button
                  disabled={!binding.label.trim() || mutation.isPending || pending || failed}
                  onClick={() =>
                    mutation.mutate({ action: "bind", label: binding.label, id: binding.id, seats: selected })
                  }
                >
                  {t("common.save")} · {Object.keys(selected).length}
                </Button>
              )}
            </DialogContent>
          </Dialog>
        )}
      </main>
    </div>
  );
}
