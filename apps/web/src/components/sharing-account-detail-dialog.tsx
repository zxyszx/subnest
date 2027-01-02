import { ApiError } from "@/lib/api-client";
import { SharingLedgerDialog } from "@/components/sharing-ledger-dialog";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRightLeft, Copy, Eye, EyeOff, KeyRound, Loader2, MessageCircle, MessageSquare, Pencil, ReceiptText, RotateCw, Send, ShoppingBag, TriangleAlert, UserRound } from "lucide-react";
import { useMoveSharingSeat, useSharingAccountDetail, useSharingAccountDetails, useSharingAccounts, useUpdateSharingSeat } from "@/hooks/use-sharing";
import { useSettingsEnvelope } from "@/hooks/use-settings";
import { useManagedCurrencyOptions } from "@/hooks/use-managed-currency-options";
import { useZonedToday } from "@/hooks/use-zoned-today";
import { useCustomConfigState } from "@/contexts/CustomConfigContext";
import { useI18n } from "@/i18n/I18nProvider";
import type { MessageKey } from "@/i18n/messages";
import { SHARING_BILLING_MONTH_PRESETS, sharingExpiryDate, billingDateError } from "@/lib/sharing-billing";
import { contactTypes, draftContactType, inferLegacyContactType, initialSeat, storeRate, type SharingSeatDraft } from "@/lib/sharing-seat-draft";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AccountCopyRow } from "./sharing-account-copy-row";
import { FormField, FormFieldRow } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect, type SearchableSelectOption } from "@/components/ui/searchable-select";
import { JoinReview, BillingPreview } from "./sharing-billing-review";
import { SavedBillSummary, SharingPeriodFields } from "./sharing-period-fields";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";
import { Textarea } from "@/components/ui/textarea";
import type { SharingAccount, SharingSeat, SharingSeatUpdate } from "@renewlet/shared/schemas/sharing";
import { sharingRenewalBillSchema, type SharingRenewalBill } from "@renewlet/shared/schemas/sharing";
import { copyTextToClipboard } from "@/shared/browser/clipboard";
import { sharingService } from "@/services/sharing-service";
import { CurrentReceipt } from "@/components/sharing-current-receipt";
import { divideMoney, moneyStringSchema, subtractMoney } from "@renewlet/shared/money";
import { getDisplayErrorMessage } from "@/lib/display-error";
import { daysBetweenDateOnly, type DateOnly } from "@/lib/time/date-only";
import { matchesSearchableOption } from "@/lib/searchable-options";
export type SharingAccountDetailMode = "account" | "seats";
interface SharingAccountDetailDialogProps {
  account: SharingAccount | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: SharingAccountDetailMode;
  startRenew?: boolean;
  initialAction?: "ledger" | "move" | SharingSeat | null;
  onEditAccount?: () => void;
}
const seatStatuses = ["active", "leaveAtExpiry", "vacant"] as const;
const billingPresetLabelKeys: Record<(typeof SHARING_BILLING_MONTH_PRESETS)[number], MessageKey> = {
  1: "sharing.monthly",
  3: "sharing.quarterly",
  6: "sharing.semiAnnual",
  12: "sharing.annual",
};
const seatStatusLabelKeys: Record<SharingSeat["status"], MessageKey> = {
  active: "sharing.active",
  vacant: "sharing.vacant",
  paused: "sharing.paused",
  archived: "sharing.archived",
};
const contactTypeLabelKeys: Record<(typeof contactTypes)[number], MessageKey> = {
  wechat: "sharing.wechat",
  telegram: "sharing.telegram",
  ns: "sharing.ns",
  xianyu: "sharing.xianyu",
};

function ContactTypeIcon({ type, contact }: { type: string | null | undefined; contact?: string | null }) {
  const { t } = useI18n();
  const resolvedType = type || inferLegacyContactType(contact);
  if (resolvedType === "wechat") return <MessageCircle className="h-4 w-4 shrink-0 text-[#07c160]" aria-label={t("sharing.wechat")} />;
  if (resolvedType === "telegram") return <Send className="h-4 w-4 shrink-0 text-[#229ed9]" aria-label={t("sharing.telegram")} />;
  if (resolvedType === "ns") return <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-xs font-black text-black dark:text-white" aria-label={t("sharing.ns")}>{t("sharing.nsMark")}</span>;
  if (resolvedType === "xianyu") return <ShoppingBag className="h-4 w-4 shrink-0 text-amber-500" aria-label={t("sharing.xianyu")} />;
  return <MessageSquare className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
}
const receivableLabels: Record<NonNullable<SharingSeat["currentReceivable"]>["status"], MessageKey> = {
  pending: "sharing.pending", paid: "sharing.paid", partial: "sharing.ledgerPartial",
  overdue: "sharing.ledgerOverdue", waived: "sharing.ledgerWaived", void: "sharing.ledgerVoided",
};
function statusVariant(status: SharingSeat["status"] | NonNullable<SharingSeat["currentReceivable"]>["status"]) {
  if (status === "active" || status === "paid") return "default" as const;
  if (status === "pending" || status === "partial" || status === "overdue") return "destructive" as const;
  return "secondary" as const;
}
function seatStatusClassName(status: SharingSeat["status"]) {
  return status === "paused" ? "border-warning/40 bg-warning/10 text-warning" : undefined;
}
function matchesTargetAccountOption(option: SearchableSelectOption, search: string) {
  const normalizedSearch = search.trim();
  if (/^\d+$/.test(normalizedSearch)) return option.keywords?.[0] === normalizedSearch;
  return matchesSearchableOption(option, normalizedSearch);
}

export function getSeatExpiryUrgency(today: DateOnly | string, expiresAt: DateOnly | string | null | undefined) {
  if (!expiresAt) return { daysUntilExpiry: null, tone: "default" as const };
  const daysUntilExpiry = daysBetweenDateOnly(today, expiresAt);
  if (daysUntilExpiry < 0) return { daysUntilExpiry, tone: "danger" as const };
  if (daysUntilExpiry <= 7) return { daysUntilExpiry, tone: "warning" as const };
  return { daysUntilExpiry, tone: "default" as const };
}

function SeatExpiry({ expiresAt, today }: { expiresAt: SharingSeat["expiresAt"]; today: DateOnly }) {
  const { t } = useI18n();
  const urgency = getSeatExpiryUrgency(today, expiresAt);
  const toneClassName = urgency.tone === "danger"
    ? "text-destructive"
    : urgency.tone === "warning"
      ? "text-amber-700 dark:text-amber-400"
      : "text-foreground";
  const statusLabel = urgency.daysUntilExpiry === null || urgency.daysUntilExpiry > 7
    ? null
    : urgency.daysUntilExpiry < 0
      ? t("subscription.card.expiredDays", { days: Math.abs(urgency.daysUntilExpiry) })
      : urgency.daysUntilExpiry === 0
        ? t("common.today")
        : t("upcoming.daysShort", { days: urgency.daysUntilExpiry });

  return (
    <div className={`tabular-nums ${toneClassName}`}>
      <div className="font-medium">{expiresAt ?? "-"}</div>
      {statusLabel ? <div className="mt-0.5 text-[11px] font-medium leading-none">{statusLabel}</div> : null}
    </div>
  );
}

export function SharingAccountDetailDialog({ account, open, onOpenChange, mode = "account", startRenew, initialAction, onEditAccount }: SharingAccountDetailDialogProps) {
  const { t, formatCurrency } = useI18n();
  const detailQuery = useSharingAccountDetail(open ? account?.id ?? null : null);
  const settingsQuery = useSettingsEnvelope();
  const today = useZonedToday(settingsQuery.data?.settings.timezone ?? "UTC");
  const [quickFix, setQuickFix] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [ledgerBillId, setLedgerBillId] = useState<string>();
  const [ledgerRevision, setLedgerRevision] = useState(0);
  const [selectedSeat, setSelectedSeat] = useState<SharingSeat | null>(null);
  const [pickSource, setPickSource] = useState(false);
  useEffect(() => {
    if (initialAction === "ledger") setLedgerOpen(true);
    else if (initialAction === "move") setPickSource(true);
    else if (initialAction) setSelectedSeat(initialAction);
  }, [initialAction]);
  const [movingSeat, setMovingSeat] = useState<SharingSeat | null>(null);
  const [targetAccountId, setTargetAccountId] = useState("");
  const [targetSeatId, setTargetSeatId] = useState("");
  const [targetSeatVersion, setTargetSeatVersion] = useState("");
  const movingInFlight = useRef(false);
  const [moveConflict, setMoveConflict] = useState(false);
  const [moveRefreshing, setMoveRefreshing] = useState(false);
  const [seatDialogMode, setSeatDialogMode] = useState<"edit" | "renew">(startRenew ? "renew" : "edit");
  const [password, setPassword] = useState<string | null>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const detail = detailQuery.data;
  const pausedSeatCount = detail?.seats.filter((seat) => seat.status === "paused").length ?? 0;
  const accountsQuery = useSharingAccounts();
  const samePlatformAccounts = (accountsQuery.data?.accounts ?? []).filter((candidate) => (
    candidate.subscription.platformName.toLocaleLowerCase() === account?.subscription.platformName.toLocaleLowerCase()
  ));
  const candidateDetailQueries = useSharingAccountDetails(open && movingSeat ? samePlatformAccounts.map((candidate) => candidate.id) : []);
  const moveSeat = useMoveSharingSeat();
  const candidateDetailsPending = candidateDetailQueries.some((query) => query.isPending);
  const targetAccountOptions = samePlatformAccounts.flatMap((candidate, index) => {
    const candidateSeats = candidateDetailQueries[index]?.data?.seats ?? [];
    const hasTargetSeat = candidateSeats.some((seat) => seat.id !== movingSeat?.id && seat.status !== "archived");
    return hasTargetSeat ? [{
      value: candidate.id,
      label: `${candidate.subscription.platformName} #${candidate.accountNumber} · ${candidate.loginAccount}`,
      keywords: [String(candidate.accountNumber), candidate.loginAccount, candidate.name],
    }] : [];
  });
  const selectedTargetAccountIndex = samePlatformAccounts.findIndex((candidate) => candidate.id === targetAccountId);
  const selectedTargetAccountQuery = selectedTargetAccountIndex >= 0 ? candidateDetailQueries[selectedTargetAccountIndex] : undefined;
  const targetSeatOptions = selectedTargetAccountQuery?.data ? selectedTargetAccountQuery.data.seats
    .filter((seat) => seat.status !== "archived" && seat.id !== movingSeat?.id)
    .map((seat) => ({
      id: seat.id,
      label: `${t("sharing.seatNumber")} ${seat.seatNumber} · ${seat.status === "vacant" ? t("sharing.vacant") : seat.memberName ?? t("sharing.noMember")}`,
    })) : [];
  useEffect(() => {
    setPassword(null);
    setPasswordVisible(false);
    setPasswordLoading(false);
  }, [account?.id, open]);
  useEffect(() => {
    // Feedback from the completed task must not cover the next task's footer.
    if (movingSeat?.id) for (const notification of toast.getHistory()) {
      if ("type" in notification && notification.type === "success") toast.dismiss(notification.id);
    }
    setTargetAccountId("");
    setTargetSeatId("");
    setTargetSeatVersion("");
    setMoveConflict(false);
  }, [movingSeat?.id]);

  const copyValue = async (value: string) => {
    const result = await copyTextToClipboard(value);
    toast[result.ok ? "success" : "error"](t(result.ok ? "sharing.copySuccess" : "sharing.copyFailed"));
  };
  const readPassword = async () => {
    if (!account?.id) return null;
    if (password !== null) return password;
    setPasswordLoading(true);
    try {
      const value = await sharingService.password(account.id);
      setPassword(value);
      return value;
    } catch {
      toast.error(t("sharing.passwordUnavailable"));
      return null;
    } finally {
      setPasswordLoading(false);
    }
  };
  const togglePassword = async () => {
    if (!passwordVisible && password === null) {
      const value = await readPassword();
      if (value === null) return;
    }
    setPasswordVisible((current) => !current);
  };
  const copyAll = async () => {
    if (!detail) return;
    const value = await readPassword();
    if (value === null) return;
    await copyValue(t("sharing.accountCopyTemplate", {
      account: detail.account.loginAccount,
      password: value,
      link: detail.account.verificationLink ?? t("sharing.noVerificationLink"),
    }));
  };

  return (
    <>
      <Dialog open={open && !initialAction} onOpenChange={onOpenChange}>
        <DialogContent
          layout="frame"
          className="workspace-detail-panel sharing-account-panel max-w-5xl gap-3 overflow-hidden p-4 sm:p-5"
          overlayClassName="bg-black/40"
          dismissMode="explicit"
          closeLabel={t("sharing.cancel")}
        >
          <DialogHeader className="shrink-0 border-b pb-3 pr-10 text-left">
            <DialogTitle>{t(mode === "seats" ? "sharing.manageMembers" : "sharing.accountDetails")}</DialogTitle>
            <DialogDescription className="break-all">{account ? <>{account.subscription.name} #{account.accountNumber}<span className="block sm:inline"><span className="hidden sm:inline"> · </span>{account.loginAccount}</span></> : t("sharing.accountSummary")}</DialogDescription>

          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="sharing-section-content sharing-section-family m-0 flex min-h-0 flex-1 flex-col gap-3 overflow-hidden ">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                <h2 className="hidden text-base font-semibold sm:block">{t("subscription.familySharing.title")}</h2>
                {onEditAccount ? <Button type="button" variant="outline" onClick={onEditAccount}><Pencil />{t("sharing.editAccount")}</Button> : null}
              </div>
          {detailQuery.isPending ? (
            <div className="grid min-h-64 place-items-center text-sm text-muted-foreground">{t("common.loading")}</div>
          ) : detailQuery.isError || !detail ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{t("sharing.loadDetailFailed")}</div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain touch-pan-y" data-testid="sharing-account-scroll">
              <section className="shrink-0 overflow-hidden rounded-xl border bg-card" data-testid="sharing-account-credentials">
                <div className="grid sm:grid-cols-2 sm:divide-x">
                  <AccountCopyRow
                    icon={<UserRound />}
                    label={t("sharing.loginAccount")}
                    value={detail.account.loginAccount}
                    copyLabel={t("sharing.copyAccount")}
                    copyValue={detail.account.loginAccount}
                  />
                  <AccountCopyRow
                    icon={<KeyRound />}
                    label={t("sharing.password")}
                    value={detail.account.hasPassword ? (passwordVisible && password !== null ? password : "••••••••") : t("sharing.passwordNotSet")}
                    copyLabel={t("sharing.copyPassword")}
                    getCopyValue={detail.account.hasPassword ? readPassword : undefined}
                    trailing={detail.account.hasPassword ? (
                      <Button type="button" size="icon" variant="ghost" className="min-h-11 min-w-11" disabled={passwordLoading} aria-label={t(passwordVisible ? "subscription.familySharing.hidePassword" : "subscription.familySharing.showPassword")} onClick={() => void togglePassword()}>
                        {passwordLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : passwordVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </Button>
                    ) : undefined}
                  />
                </div>
                <div className="border-t p-3"><Button type="button" variant="outline" className="min-h-11 w-full" disabled={passwordLoading} onClick={() => void copyAll()}><Copy />{t("sharing.copyAll")}</Button></div>
              </section>
              <section className="m-0 shrink-0">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-foreground">{t("sharing.seats")}</h3>
                  <span className="text-xs tabular-nums text-muted-foreground">{detail.account.occupiedSeats} / {detail.account.capacity}</span>
                  <span className="text-xs text-muted-foreground">{t("sharing.vacantSeatsCount", { count: detail.seats.filter(s => s.status === "vacant").length })}</span>
                  <Button type="button" variant="outline" className="ml-auto min-h-11 w-full sm:w-auto" onClick={() => setLedgerOpen(true)}><ReceiptText />{t("sharing.ledgerTitle")}</Button>
                </div>
                {pausedSeatCount > 0 ? (
                  <div className="mb-2 flex items-start gap-2 rounded-md border border-amber-300/70 bg-amber-50 px-3 py-2.5 text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-100" role="status">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{t("sharing.pausedSeatsAlertTitle", { count: pausedSeatCount })}</p>
                      <p className="mt-0.5 text-xs leading-5 text-amber-800 dark:text-amber-200">{t("sharing.pausedSeatsAlertHelp")}</p>
                    </div>
                  </div>
                ) : null}
                <div className="hidden rounded-md border lg:block">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b bg-muted/40 text-xs whitespace-nowrap text-muted-foreground">
                      <tr>
                        <th className="sticky top-0 bg-muted px-3 py-2 font-medium">{t("sharing.seatNumber")}</th>
                        <th className="sticky top-0 bg-muted px-3 py-2 font-medium">{t("sharing.memberName")}</th>
                        <th className="sticky top-0 bg-muted px-3 py-2 font-medium">{t("sharing.status")}</th>
                        <th className="sticky top-0 bg-muted px-3 py-2 font-medium">{t("sharing.monthlyPrice")}</th>
                        <th className="sticky top-0 bg-muted px-3 py-2 font-medium">{t("sharing.expiresAt")}</th>
                        <th className="sticky top-0 bg-muted px-3 py-2 font-medium">{t("sharing.paymentStatus")}</th>
                        <th className="sticky top-0 bg-muted px-3 py-2 text-right font-medium">{t("sharing.actions")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {detail.seats.map((seat) => (
                          <tr key={seat.id} className={seat.status === "paused" ? "border-l-2 border-l-amber-400 bg-amber-50/40 hover:bg-amber-50/70 dark:bg-amber-950/10" : "border-l-2 border-l-primary/35 bg-card hover:bg-muted/30"}>
                          <td className="px-3 py-2"><span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-primary font-semibold tabular-nums text-primary-foreground shadow-sm">{seat.seatNumber}</span></td>
                          <td className="min-w-0 px-3 py-2">
                            <div className="line-clamp-2 wrap-anywhere font-medium text-foreground" title={seat.memberName ?? undefined}>{seat.memberName ?? t("sharing.noMember")}</div>
                            {seat.contact && <button type="button" className="mt-0.5 flex max-w-56 items-center gap-1 truncate text-left text-xs text-muted-foreground hover:text-primary" title={t("sharing.copyContact")} onClick={async () => { const result = await copyTextToClipboard(seat.contact ?? ""); toast[result.ok ? "success" : "error"](result.ok ? t("sharing.copySuccess") : t("sharing.copyFailed")); }}><ContactTypeIcon type={seat.contactType} contact={seat.contact} /><span className="truncate">{seat.contact}</span><Copy className="h-3 w-3 shrink-0" /></button>}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap"><Badge variant={statusVariant(seat.status)} className={seatStatusClassName(seat.status)}>{t(seat.leaveAtExpiry && seat.status==="active" ? (seat.expiresAt && seat.expiresAt < today ? "sharing.memberExpired" : "sharing.leaveAtExpiry") : seatStatusLabelKeys[seat.status])}</Badge></td>
                          <td className="whitespace-nowrap px-3 py-2 tabular-nums">{seat.monthlyPrice && seat.currency ? formatCurrency(Number(seat.monthlyPrice), seat.currency) : "-"}</td>
                          <td className="whitespace-nowrap px-3 py-2"><SeatExpiry expiresAt={seat.expiresAt} today={today} /></td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {seat.currentReceivable ? <Badge variant={statusVariant(seat.currentReceivable.status)}>{t(receivableLabels[seat.currentReceivable.status])}</Badge> : "-"}
                          </td>
                          <td className="px-3 py-2 text-right"><div className="ml-auto grid w-max auto-rows-11 grid-flow-col gap-2 [&>button]:h-full [&>button]:justify-center">
                            {(seat.status === "active" || seat.status === "paused") && seat.memberName ? <Button type="button" size="sm" variant="outline" onClick={() => { setSeatDialogMode("renew"); setSelectedSeat(seat); }}><RotateCw />{t("sharing.renewSeat")}</Button> : null}
                            {seat.memberName && seat.status !== "vacant" && seat.status !== "archived" ? <Button type="button" size="sm" variant="outline" onClick={() => setMovingSeat(seat)}><ArrowRightLeft />{t("sharing.moveSeat")}</Button> : null}
                            <Button type="button" size="sm" variant="outline" className="justify-self-end" onClick={() => { setSeatDialogMode("edit"); setSelectedSeat(seat); }}><Pencil />{t(!seat.memberName || seat.status === "vacant" ? "sharing.addMember" : "sharing.editSeat")}</Button>
                          </div></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="divide-y rounded-md border lg:hidden" data-testid="sharing-seat-mobile-list">
                  {detail.seats.map((seat) => (
                    <article key={seat.id} className={seat.status === "paused" ? "space-y-3 border-l-2 border-l-amber-400 bg-amber-50/40 p-4 dark:bg-amber-950/10" : "space-y-3 border-l-2 border-l-primary/35 bg-card p-4"}>
                      <div className="flex min-h-16 items-start justify-between gap-3">
                        <span aria-label={`${t("sharing.seatNumber")} ${seat.seatNumber}`} className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-semibold tabular-nums ${seat.status === "vacant" ? "bg-muted text-muted-foreground" : "bg-primary text-primary-foreground"}`}>{seat.seatNumber}</span>
                        <div className="min-w-0 flex-1">
                          <div className="wrap-anywhere font-medium text-foreground">{seat.memberName ?? t("sharing.noMember")}</div>
                          {seat.contact && <button type="button" className="flex min-h-11 max-w-full items-center gap-1 text-left text-xs text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title={seat.contact} aria-label={`${t("sharing.copyContact")} ${seat.contact}`} onClick={async () => { const result = await copyTextToClipboard(seat.contact ?? ""); toast[result.ok ? "success" : "error"](result.ok ? t("sharing.copySuccess") : t("sharing.copyFailed")); }}><ContactTypeIcon type={seat.contactType} contact={seat.contact} /><span className="min-w-0 truncate">{seat.contact}</span><Copy className="h-3 w-3 shrink-0" /></button>}
                        </div>
                        <Badge variant={statusVariant(seat.status)} className={seatStatusClassName(seat.status)}>{t(seat.leaveAtExpiry && seat.status==="active" ? (seat.expiresAt && seat.expiresAt < today ? "sharing.memberExpired" : "sharing.leaveAtExpiry") : seatStatusLabelKeys[seat.status])}</Badge>
                      </div>
                      <dl className="grid min-h-12 grid-cols-2 gap-x-4 gap-y-2 text-xs">
                        <div><dt className="text-muted-foreground">{t("sharing.monthlyPrice")}</dt><dd className="mt-0.5 flex flex-wrap items-center gap-2 font-medium tabular-nums text-foreground">{seat.monthlyPrice && seat.currency ? formatCurrency(Number(seat.monthlyPrice), seat.currency) : "-"}{seat.currentReceivable ? <Badge variant={statusVariant(seat.currentReceivable.status)}>{t(receivableLabels[seat.currentReceivable.status])}</Badge> : null}</dd></div>
                        <div><dt className="text-muted-foreground">{t("sharing.expiresAt")}</dt><dd className="mt-0.5"><SeatExpiry expiresAt={seat.expiresAt} today={today} /></dd></div>
                      </dl>
                      <div className="grid min-h-24 auto-rows-11 grid-flow-col gap-2 [&>button]:w-full [&>button]:min-w-0 [&>button]:justify-center [&>button]:whitespace-normal" data-testid="sharing-seat-mobile-actions">
                        {(seat.status === "active" || seat.status === "paused") && seat.memberName ? <Button type="button" className="min-h-11 min-w-0 flex-1 px-2" onClick={() => { setSeatDialogMode("renew"); setSelectedSeat(seat); }}><RotateCw />{t("sharing.renewSeat")}</Button> : null}
                        <Button type="button" className="only:col-span-full min-h-11 px-2" variant="outline" onClick={() => { setSeatDialogMode("edit"); setSelectedSeat(seat); }}><Pencil />{t(!seat.memberName || seat.status === "vacant" ? "sharing.addMember" : "sharing.editSeat")}</Button>
                        {seat.memberName && seat.status !== "vacant" && seat.status !== "archived" ? <Button type="button" className="h-11 w-11 shrink-0" size="icon" variant="outline" aria-label={t("sharing.moveSeat")} title={t("sharing.moveSeat")} onClick={() => setMovingSeat(seat)}><ArrowRightLeft /></Button> : null}
                      </div>
                    </article>
                  ))}
                </div>
              </section>

            </div>
          )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {account && ledgerOpen ? <SharingLedgerDialog quickFix={quickFix} account={account} seats={detail?.seats} initialBillId={ledgerBillId} onClose={() => { if (initialAction === "ledger") onOpenChange(false); setQuickFix(false); setLedgerOpen(false); setLedgerBillId(undefined); setLedgerRevision((value) => value + 1); }} /> : null}
      {account ? <SharingSeatDialog today={today} account={account} seat={selectedSeat} refreshedSeat={detail?.seats.find(item => item.id === selectedSeat?.id)} mode={seatDialogMode} open={Boolean(selectedSeat) && !ledgerOpen} ledgerRevision={ledgerRevision} onOpenChange={(nextOpen) => { if (!nextOpen) { setSelectedSeat(null); if (initialAction && typeof initialAction === "object") onOpenChange(false); } }} onOpenLedger={(billId, fix) => { setQuickFix(Boolean(fix)); setLedgerBillId(billId); setLedgerOpen(true); }} /> : null}
      <Dialog open={pickSource} onOpenChange={next => { setPickSource(next); if (!next) onOpenChange(false); }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>{t("sharing.moveSeat")}</DialogTitle></DialogHeader>
          {detail?.seats.filter(s => s.memberName && s.status !== "vacant" && s.status !== "archived").map(s => (
            <Button key={s.id} variant="outline" className="min-w-0 justify-start" onClick={() => { setPickSource(false); setMovingSeat(s); }}>
              <ArrowRightLeft />{t("sharing.seatNumber")} {s.seatNumber}<span className="truncate">{s.memberName}</span>
            </Button>
          ))}
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(movingSeat)} onOpenChange={(nextOpen) => { if (!nextOpen && !movingInFlight.current) { setMovingSeat(null); if (initialAction === "move") setPickSource(true); } }}>
        <DialogContent layout="frame" className="workspace-detail-panel sharing-move-panel gap-0 p-0" closeLabel={t("sharing.cancel")} dismissMode="explicit">
          <DialogHeader className="shrink-0 border-b px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>{t("sharing.samePlatformMoveSeat")}</DialogTitle>
            <DialogDescription className="wrap-break-word">
              {movingSeat ? `${movingSeat.memberName ?? ""} · ${account?.subscription.platformName ?? ""} #${account?.accountNumber ?? ""} · ${t("sharing.seatNumber")} ${movingSeat.seatNumber}` : ""}
            </DialogDescription>
          </DialogHeader>
          <div data-testid="sharing-move-scroll" className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
            <div className="grid gap-2">
              <Label htmlFor="sharing-target-account">{t("sharing.targetAccount")}</Label>
              <SearchableSelect
                id="sharing-target-account"
                value={targetAccountId}
                onValueChange={(value) => {
                  setTargetAccountId(value);
                  setTargetSeatId("");
                  setTargetSeatVersion("");
                }}
                options={targetAccountOptions}
                filterOption={matchesTargetAccountOption}
                placeholder={t("sharing.selectTargetAccount")}
                searchPlaceholder={t("sharing.searchTargetAccount")}
                emptyMessage={t("sharing.noTargetAccounts")}
                disabled={candidateDetailsPending || targetAccountOptions.length === 0 || moveSeat.isPending}
                className="min-h-11 bg-secondary"
                aria-label={t("sharing.targetAccount")}
              />
              {!candidateDetailsPending && targetAccountOptions.length === 0 ? <p className="text-sm text-muted-foreground">{t("sharing.noTargetSeatsOnPlatform")}</p> : null}
            </div>
            {targetAccountId ? <div className="grid gap-2">
              <Label htmlFor="sharing-target-seat">{t("sharing.targetSeat")}</Label>
              <Select value={targetSeatId} onValueChange={(id) => { setTargetSeatId(id); setTargetSeatVersion(selectedTargetAccountQuery?.data?.seats.find((seat) => seat.id === id)?.version ?? ""); }} disabled={Boolean(selectedTargetAccountQuery?.isPending) || moveSeat.isPending}>
                <SelectTrigger id="sharing-target-seat" className="min-h-11 bg-secondary" aria-label={t("sharing.targetSeat")}><SelectValue placeholder={t("sharing.selectTargetSeat")} /></SelectTrigger>
                <SelectContent mobileTitle={t("sharing.targetSeat")}>
                  {targetSeatOptions.map((option) => <SelectItem key={option.id} value={option.id}>{option.label}</SelectItem>)}
                </SelectContent>
              </Select>
              {!selectedTargetAccountQuery?.isPending && targetSeatOptions.length === 0 ? <p className="text-sm text-muted-foreground">{t("sharing.noTargetSeats")}</p> : null}
            </div> : <p className="text-sm text-muted-foreground">{t("sharing.selectAccountBeforeSeat")}</p>}
            <p className="text-xs leading-5 text-muted-foreground">{t("sharing.moveSeatHint")}</p>
            {moveConflict ? <div role="alert" className="grid gap-2 rounded-lg border border-border bg-secondary/30 p-3">
              <p className="text-sm">{t("sharing.moveConflict")}</p>
              <Button type="button" variant="outline" className="min-h-11" disabled={moveRefreshing} aria-busy={moveRefreshing} onClick={async () => {
                setMoveRefreshing(true);
                try {
                  const results = await Promise.all([detailQuery.refetch(), ...candidateDetailQueries.map((query) => query.refetch())]);
                  if (results.some((result) => result.isError)) throw new Error(t("sharing.loadFailed"));
                  setMovingSeat(null);
                  if (initialAction === "move") onOpenChange(false);
                } catch (error) { toast.error(getDisplayErrorMessage(error, t("sharing.loadFailed"))); }
                finally { setMoveRefreshing(false); }
              }}>{t("sharing.moveRefresh")}</Button>
            </div> : null}
          </div>
          <DialogFooter className="shrink-0 border-t px-4 py-3 sm:px-6">
            <DialogClose asChild><Button type="button" variant="outline" className="min-h-11" disabled={moveSeat.isPending}>{t("sharing.cancel")}</Button></DialogClose>
            <Button
              className="min-h-11"
              type="button"
              disabled={!movingSeat?.version || !targetSeatId || !targetSeatVersion || moveSeat.isPending || moveConflict}
              onClick={async () => {
                if (!movingSeat?.version || !targetSeatId || !targetSeatVersion || movingInFlight.current) return;
                movingInFlight.current = true;
                try {
                  await moveSeat.mutateAsync({ seatId: movingSeat.id, input: { targetSeatId, expectedSourceVersion: movingSeat.version, expectedTargetVersion: targetSeatVersion } });
                  toast.success(t("sharing.moveSeatSuccess"));
                  setMovingSeat(null);
                  if (initialAction === "move") onOpenChange(false);
                } catch (error) {
                  if (error instanceof ApiError && error.status === 409) setMoveConflict(true);
                  toast.error(getDisplayErrorMessage(error, t("sharing.moveSeatFailed")));
                } finally { movingInFlight.current = false; }
              }}
            >
              {moveSeat.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRightLeft className="h-4 w-4" />}
              {t("sharing.confirmMoveSeat")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function SharingSeatDialog({ quickDays, today, account, seat: originalSeat, refreshedSeat, mode, open, ledgerRevision, onOpenChange, onOpenLedger }: { quickDays?: number | undefined; today: DateOnly; account: SharingAccount; seat: SharingSeat | null; refreshedSeat?: SharingSeat | undefined; mode: "edit" | "renew"; open: boolean; ledgerRevision: number; onOpenChange: (open: boolean) => void; onOpenLedger: (billId?: string, fix?: boolean) => void }) {
  const { t, formatCurrency, locale } = useI18n();
  const { config } = useCustomConfigState();
  const seat = mode === "edit" && originalSeat?.currentReceivable && refreshedSeat?.currentReceivable?.id === originalSeat.currentReceivable.id ? refreshedSeat : originalSeat;
  const updateSeat = useUpdateSharingSeat(account.id);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [draft, setDraft] = useState<SharingSeatDraft | null>(null);
  const rateKey = "sharing.rate." + account.id;
  const [rememberRate, setRememberRate] = useState(false);
  const [customBillingOpen, setCustomBillingOpen] = useState(false);
  const [preview, setPreview] = useState<{ key: string; bills: SharingRenewalBill[] | null }>();
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [billConflict, setBillConflict] = useState(false);
  const [receipt, setReceipt] = useState<{ billVersion: string; amount: string }>();
  const receiptRequest = useRef<{ key: string; id: string } | undefined>(undefined);
  const [showErrors, setShowErrors] = useState(false);
  const currencyOptions = useManagedCurrencyOptions({
    currencies: config.currencies,
    includeDisabledCurrent: draft?.currency ?? "CNY",
    locale,
  });

  useEffect(() => {
    if (originalSeat) toast.dismiss("sharing-seat-save");
    const initial = initialSeat(originalSeat, mode, today, account.currency, rateKey, quickDays);
    setRememberRate(false);
    setDraft(initial);
    setCustomBillingOpen(Boolean(initial && !SHARING_BILLING_MONTH_PRESETS.includes((initial.billingMonths ?? 1) as (typeof SHARING_BILLING_MONTH_PRESETS)[number])));
    setShowErrors(false);
    setBillConflict(false);
    setReceipt(undefined);
    setPreview(undefined);
    receiptRequest.current = undefined;
  }, [mode, originalSeat, rateKey, account.currency, today, quickDays]);

  useEffect(() => {
    if (mode !== "edit" || !seat?.currentReceivable || seat === originalSeat) return;
    const bill = seat.currentReceivable;
    setDraft(prev => prev && ({ ...prev, billingAmount: bill.amount, paymentStatus: bill.status === "paid" ? "paid" : "pending" }));
  }, [mode, seat, originalSeat]);

  const seatId = seat?.id;
  const startDate = draft?.startDate;
  const endDate = draft?.expiresAt;
  const previewKey = mode === "renew" && seatId && startDate && endDate && startDate <= endDate
    ? JSON.stringify([seatId, startDate, endDate, ledgerRevision, previewAttempt]) : "";
  useEffect(() => {
    if (!open || !previewKey || !seatId || !startDate || !endDate) return;
    const controller = new AbortController();
    void sharingService.renewalBills(seatId, startDate, endDate, controller.signal).then(
      (bills) => { if (!controller.signal.aborted) setPreview({ key: previewKey, bills }); },
      () => { if (!controller.signal.aborted) setPreview({ key: previewKey, bills: null }); },
    );
    return () => controller.abort();
  }, [open, previewKey, seatId, startDate, endDate]);
  const [periodError, setPeriodError] = useState("");
  useEffect(() => setPeriodError(""), [startDate, endDate, seatId, mode, open]);
  if (!seat || !draft) return null;
  const savedBill = mode === "edit" ? seat.currentReceivable : null;
  const calculatedReceivable = Number(draft.billingAmount || 0);
  const renewalPreview = preview?.key === previewKey ? preview : undefined;
  const renewalBills = renewalPreview?.bills;
  const existingBill = renewalBills?.length === 1 ? renewalBills[0] : undefined;
  const registration = mode === "edit" && (!seat.memberName || seat.status === "vacant");
  const acceptsReceipt = existingBill && Number(existingBill.remainingAmount) > 0;
  const addingReceipt = acceptsReceipt && receipt?.billVersion === existingBill.version;
  const enteringReceipt = !existingBill && (registration || mode === "renew") && draft.status !== "vacant";
  const receivedAmount = addingReceipt ? receipt?.amount ?? "" : enteringReceipt ? draft.receivedAmount ?? "" : "";
  const receiptLimit = existingBill?.remainingAmount ?? draft.billingAmount;
  const invalidReceipt = Boolean(addingReceipt && !receivedAmount) || receivedAmount !== "" && (
    !moneyStringSchema.safeParse(receivedAmount).success ||
    Number(receivedAmount) > Number(receiptLimit) ||
    Boolean(addingReceipt && Number(receivedAmount) <= 0)
  );
  const update = <K extends keyof SharingSeatDraft>(key: K, value: SharingSeatDraft[K]) => setDraft((current) => current ? { ...current, [key]: value } : current);
  const updateBillingMonths = (billingMonths: number) => {
    if (!Number.isInteger(billingMonths) || billingMonths < 1 || billingMonths > 120) return;
    setDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        billingMonths,
        // 本期收费是用户录入的周期总额；切换周期只更新日期和月均折算。
        expiresAt: sharingExpiryDate(current.startDate, billingMonths),
      };
    });
  };
  const billingAmount = existingBill?.amount ?? draft.billingAmount;
  const errors: Partial<Record<"member" | "amount" | "dates", string>> = {};
  if (draft.status !== "vacant") {
    if (!draft.memberName.trim()) errors.member = t("sharing.memberRequired");
    if (!moneyStringSchema.safeParse(billingAmount).success) errors.amount = t("sharing.periodChargeRequired");
    const dateError = billingDateError(seat, draft, mode === "renew");
    if (dateError) errors.dates = t(dateError);
  }
  const validationErrors: typeof errors = showErrors ? errors : {};
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (updateSeat.isPending || invalidReceipt || (previewKey && !renewalBills) || (renewalBills?.length ?? 0) > 1) return;
    setBillConflict(false);
    if (Object.keys(errors).length > 0) {
      setShowErrors(true);
      const fieldId = errors.member ? "sharing-seat-member" : errors.amount ? "sharing-seat-price"
        : !draft.startDate ? "sharing-seat-start" : "sharing-seat-expiry";
      event.currentTarget.querySelector<HTMLElement>(`#${fieldId}`)?.focus();
      toast.error(t("sharing.seatSaveFailed"), { id: "sharing-seat-save", description: Object.values(errors)[0] });
      return;
    }
    setShowErrors(false);
    try {
      const monthlyPrice = billingAmount ? divideMoney(billingAmount, draft.billingMonths) : "";
      const { receivedAmount: enteredAmount, ...input } = draft;
      const requestKey = JSON.stringify([existingBill?.id, existingBill?.version, receivedAmount]);
      if (addingReceipt && receiptRequest.current?.key !== requestKey) {
        receiptRequest.current = { key: requestKey, id: crypto.randomUUID() };
      }
      const correcting = mode === "edit" && seat.currentReceivable && draft.status !== "vacant" &&
        (draft.startDate !== seat.startDate || draft.expiresAt !== seat.expiresAt || draft.billingMonths !== seat.billingMonths);
      // Leave an unchanged legacy identity intact during billing edits.
      const contactType = !registration && input.contact.trim() === seat.contact?.trim() &&
        input.contactType === draftContactType(seat)
        ? seat.contactType || "" : input.contactType || inferLegacyContactType(input.contact) || "";
      await updateSeat.mutateAsync({
        seatId: seat.id,
        input: {
          ...input, contactType, billingAmount, monthlyPrice, ...(seat.version ? { expectedVersion: seat.version } : {}),
          ...(correcting && seat.currentReceivable ? { correctBill: seat.currentReceivable.id } : {}),
          currency: existingBill?.currency ?? draft.currency,
          ...(mode === "renew" ? { renewal: true } : {}),
          ...(existingBill ? { existingBillVersion: existingBill.version } : {}),
          ...(addingReceipt && receiptRequest.current ? { receivedAmount, receiptRequestId: receiptRequest.current.id } : {}),
          ...(enteringReceipt && enteredAmount ? { receivedAmount: enteredAmount } : {}),
        },
      });
      if (registration && rememberRate && draft.status !== "vacant") storeRate(rateKey, draft);
      toast.success(t("sharing.seatSaved"), { id: "sharing-seat-save" });
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError && error.code === "SHARING_DATE_ORDER") {
        setPeriodError(t("sharing.staleBill"));
        return;
      }
      if (error instanceof ApiError && error.code === "SHARING_PERIOD_OVERLAP") {
        const period = error.details as { start?: string; end?: string } | undefined;
        const message = period?.start && period.end ? t("sharing.overlap", { start: period.start, end: period.end }) : t("sharing.ledgerFailed");
        setPeriodError(message);
        toast.error(message, { id: "sharing-seat-save" });
        return;
      }
      if (error instanceof ApiError && error.code === "SHARING_SEAT_CONFLICT") {
        toast.error(t("sharing.staleBill"), { id: "sharing-seat-save" });
        return;
      }
      if (error instanceof ApiError && error.code === "SHARING_MEMBER_CONFLICT") {
        toast.error(t("sharing.memberConflict"), { id: "sharing-seat-save" });
        return;
      }
      if (mode === "renew" && error instanceof ApiError && error.code === "SHARING_SEAT_BILL_CONFLICT") {
        const parsed = sharingRenewalBillSchema.array().safeParse(error.details);
        setBillConflict(true);
        setReceipt(undefined);
        if (parsed.success) setPreview({ key: previewKey, bills: parsed.data });
        else setPreviewAttempt((value) => value + 1);
        return;
      }
      toast.error(t("sharing.seatSaveFailed"), { id: "sharing-seat-save", description: getDisplayErrorMessage(error) });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent layout="frame" overlayClassName="bg-black/40" className="workspace-detail-panel workspace-detail-panel-compact sharing-seat-panel gap-0 overflow-hidden bg-card p-0" dismissMode="explicit" closeLabel={t("sharing.cancel")} onOpenAutoFocus={(event) => { event.preventDefault(); titleRef.current?.focus(); }}>
        <form onSubmit={submit} aria-busy={updateSeat.isPending} className="flex min-h-0 flex-1 flex-col overflow-hidden" autoComplete="off">
          <DialogHeader className="shrink-0 border-b px-4 py-4 pr-14 text-left sm:px-5">
            <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">{t(mode === "renew" ? "sharing.renewSeat" : !seat.memberName || seat.status === "vacant" ? "sharing.addMember" : "sharing.editMember")} #{seat.seatNumber}</DialogTitle>
            <DialogDescription className="break-all">{account.subscription.name} #{account.accountNumber} · {account.loginAccount}{mode === "renew" ? ` · ${t("sharing.renewSeatDescription")}` : ""}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          {previewKey && !renewalPreview ? <p role="status" className="text-sm text-muted-foreground">{t("common.loading")}</p> : null}
          {renewalBills === null ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm"><span>{t("sharing.ledgerLoadFailed")}</span><Button type="button" variant="outline" onClick={() => setPreviewAttempt((value) => value + 1)}>{t("sharing.retryLinks")}</Button></div> : null}
          {billConflict ? <p role="alert" className="text-sm text-destructive">{t("sharing.ledgerFailed")}</p> : null}
          {renewalBills?.length ? (
            <section className="space-y-2 rounded-md border p-3 text-sm">
              <h3 className="font-medium">{t(renewalBills.length > 1 ? "sharing.renewalDuplicateBills" : "sharing.renewalExistingBill")}</h3>
              {renewalBills.map((bill) => (
                <div key={bill.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                  <span>{bill.periodStart} – {bill.periodEnd}</span>
                  <span>{t("sharing.calculatedReceivable")} {formatCurrency(Number(bill.amount), bill.currency)}</span>
                  <span>{t("sharing.collectedRevenue")} {formatCurrency(Number(bill.paidAmount), bill.currency)}</span>
                  <span>{t("sharing.outstandingAmount")} {formatCurrency(Number(bill.remainingAmount), bill.currency)}</span>
                  <Badge variant={statusVariant(bill.status)}>{t(receivableLabels[bill.status])}</Badge>
                  <Button type="button" variant="outline" size="sm" onClick={() => onOpenLedger(bill.id)}>{t("sharing.ledgerTitle")}</Button>
                </div>
              ))}
              {acceptsReceipt ? <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={Boolean(addingReceipt)} onChange={(event) => setReceipt(event.target.checked ? { billVersion: existingBill.version, amount: existingBill.remainingAmount } : undefined)} />{t("sharing.ledgerReceive")}</label> : null}
            </section>
          ) : null}
          {registration ? null : mode === "edit" ? <FormField id="sharing-seat-status" label={t("sharing.status")} description={draft.status === "vacant" ? t("sharing.vacantClearsSeat") : draft.leaveAtExpiry ? t("sharing.leaveAtExpiryHelp", {date:draft.expiresAt}) : draft.status==="paused" ? t("sharing.paused") : undefined}>
            {(field) => <div id={field.id} aria-describedby={field.describedBy} className="grid grid-cols-3 gap-2 [&>button]:min-h-11 [&>button]:min-w-0 [&>button]:px-2 [&>button]:whitespace-normal">
              {seatStatuses.map((choice) => {
                const selected = choice === (draft.leaveAtExpiry ? "leaveAtExpiry" : draft.status);
                return <Button key={choice} type="button" variant={selected ? "default" : "outline"} aria-pressed={selected}
                  onClick={() => setDraft(current => current && ({ ...current, status: choice === "vacant" ? "vacant" : "active", leaveAtExpiry: choice === "leaveAtExpiry" }))}>
                  {t(choice === "leaveAtExpiry" ? "sharing.leaveAtExpiry" : seatStatusLabelKeys[choice])}
                </Button>;
              })}
            </div>}
          </FormField> : <p className="text-sm font-medium">{seat.memberName || `${t("sharing.seatNumber")} #${seat.seatNumber}`}</p>}

          {draft.status !== "vacant" ? <>
          {mode === "edit" ? <section className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold"><UserRound className="h-4 w-4" />{t("sharing.memberDetails")}</div>
            <FormField id="sharing-seat-member" label={t("sharing.memberName")} error={validationErrors.member}>{(field) => <Input className="bg-secondary" id={field.id} name="sharing-member-alias" aria-describedby={field.describedBy} aria-invalid={field.invalid} autoComplete="off" data-1p-ignore="true" data-lpignore="true" data-form-type="other" value={draft.memberName} onChange={(event) => update("memberName", event.target.value)} />}</FormField>
            <FormFieldRow alignAt="sm" rowClassName="sm:grid-cols-2">
              <FormField id="sharing-seat-contact-type" label={t("sharing.contactType")}>{(field) => <Select value={draft.contactType || "wechat"} onValueChange={(value) => update("contactType", value as SharingSeatUpdate["contactType"])}><SelectTrigger className="bg-secondary" id={field.id} aria-describedby={field.describedBy}><SelectValue /></SelectTrigger><SelectContent>{contactTypes.map((type) => <SelectItem key={type} value={type}><span className="flex items-center gap-2"><ContactTypeIcon type={type} />{t(contactTypeLabelKeys[type])}</span></SelectItem>)}</SelectContent></Select>}</FormField>
              <FormField id="sharing-seat-contact" label={t("sharing.contact")}>{(field) => <Input className="bg-secondary" id={field.id} name="sharing-member-contact" aria-describedby={field.describedBy} autoComplete="off" data-1p-ignore="true" data-lpignore="true" data-form-type="other" value={draft.contact} onChange={(event) => update("contact", event.target.value)} />}</FormField>
            </FormFieldRow>
          </section> : null}

          {!registration && <JoinReview today={today} key={seat.id} seat={seat} canEdit={mode === "edit"} busy={updateSeat.isPending}
            onSave={async input => { await updateSeat.mutateAsync({ seatId: seat.id, input }); onOpenChange(false); }} />}
          {savedBill && <SavedBillSummary bill={savedBill} months={seat.billingMonths || 1} />}
          {mode === "edit" && seat.currentReceivable && ["pending", "partial", "overdue"].includes(seat.currentReceivable.status) &&
            <CurrentReceipt key={seat.currentReceivable.id} accountId={account.id} seatId={seat.id} bill={seat.currentReceivable} />}
          {mode === "edit" && seat.currentReceivable ? (
            <div className="flex flex-wrap gap-2">
              {seat.currentReceivable.status !== "waived" && seat.currentReceivable.status !== "void" && <Button type="button" className="min-h-11 grow" onClick={() => onOpenLedger(seat.currentReceivable?.id, true)}>
                <Pencil />{t("sharing.fixAmount")}
              </Button>}
            <Button type="button" variant="outline" className="min-h-11 grow" onClick={() => onOpenLedger(seat.currentReceivable?.id)}>
              <ReceiptText />{t("sharing.ledgerTitle")}
            </Button></div>
          ) : null}
          {mode==="edit" && seat.memberName && draft.contact!==(seat.contact??"") && <p role="alert" className="text-sm text-destructive">{t("sharing.memberUnlink")}</p>}
          <div className="min-w-0 space-y-3 border-t pt-4">
            {mode === "edit" && seat.currentReceivable ? <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">{t("sharing.memberDateHelp")}</p> : null}
            <div className="flex items-center gap-2 text-sm font-semibold"><ReceiptText className="h-4 w-4" />{t(savedBill ? "sharing.correctPeriod" : mode === "renew" ? "sharing.nextPeriod" : "sharing.billingDetails")}</div>
            {!savedBill && <>
            <FormFieldRow alignAt="sm" rowClassName="sm:grid-cols-2">
              <FormField id="sharing-seat-price" label={t("sharing.periodCharge")} error={validationErrors.amount} description={moneyStringSchema.safeParse(draft.billingAmount).success && !existingBill ? `${t("sharing.monthlyEquivalent")} ${formatCurrency(Number(divideMoney(draft.billingAmount, draft.billingMonths)), draft.currency)}` : undefined}>{(field) => <Input className="bg-secondary" id={field.id} aria-describedby={field.describedBy} aria-invalid={field.invalid} type="text" inputMode="decimal" value={existingBill?.amount ?? draft.billingAmount} disabled={Boolean(existingBill)} placeholder={t("sharing.periodChargePlaceholder")} onChange={(event) => update("billingAmount", event.target.value)} />}</FormField>
              <FormField id="sharing-seat-currency" label={t("sharing.currency")}>{(field) => existingBill ? <Input id={field.id} value={existingBill.currency} disabled /> : <SearchableSelect id={field.id} aria-describedby={field.describedBy} value={draft.currency} onValueChange={(value) => update("currency", value)} options={currencyOptions} className="bg-secondary" aria-label={t("sharing.currency")} />}</FormField>
            </FormFieldRow>
            </>}
            <FormField id="sharing-seat-cycle" label={t("sharing.billingCycle")}>
              {(field) => <div id={field.id} aria-describedby={field.describedBy} className="space-y-2">
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 [&>button]:min-h-11 [&>button]:min-w-0 [&>button]:px-2 [&>button]:whitespace-normal">
                  {SHARING_BILLING_MONTH_PRESETS.map((months) => (
                    <Button
                      key={months}
                      type="button"
                      className="min-w-0 px-2"
                      variant={!customBillingOpen && draft.billingMonths === months ? "default" : "outline"}
                      aria-pressed={!customBillingOpen && draft.billingMonths === months}
                      onClick={() => {
                        setCustomBillingOpen(false);
                        updateBillingMonths(months);
                      }}
                    >
                      {t(billingPresetLabelKeys[months])}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    className="min-w-0 px-2"
                    variant={customBillingOpen ? "default" : "outline"}
                    aria-pressed={customBillingOpen}
                    onClick={() => setCustomBillingOpen(true)}
                  >
                    {t("sharing.custom")}
                  </Button>
                </div>
                {customBillingOpen ? (
                  <Input
                    className="bg-secondary sm:max-w-44"
                    aria-label={t("sharing.customMonths")}
                    title={t("sharing.customMonths")}
                    type="number"
                    min={1}
                    max={120}
                    value={SHARING_BILLING_MONTH_PRESETS.includes(draft.billingMonths as (typeof SHARING_BILLING_MONTH_PRESETS)[number]) ? "" : draft.billingMonths}
                    placeholder={t("sharing.customMonths")}
                    onChange={(event) => { if (event.target.value !== "") updateBillingMonths(Number(event.target.value)); }}
                  />
                ) : null}
              </div>}
            </FormField>
          </div><div className="space-y-3">
            <SharingPeriodFields renewal={mode === "renew" || Boolean(seat.joinedAt && draft.startDate > seat.joinedAt)} joinedAt={registration ? undefined : seat.joinedAt ?? seat.startDate} draft={draft} error={errors.dates}
              onDates={(startDate, expiresAt) => setDraft(current => current && ({ ...current, startDate, expiresAt }))} />
            {!existingBill && <BillingPreview seat={seat} draft={draft} renew={mode === "renew"}
              onApply={amount => update("billingAmount", amount)} />}
            {periodError && <p role="alert" className="text-sm text-destructive">{periodError}</p>}
            {registration ? <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={rememberRate} onChange={event => setRememberRate(event.target.checked)} />
              {t("sharing.rememberRate")}
            </label> : null}
            {enteringReceipt ? <div className="grid grid-cols-2 gap-2 border-t pt-4">
              <Button type="button" className="min-h-11" variant={Number(receivedAmount) === 0 ? "default" : "outline"} onClick={() => update("receivedAmount", "")}>{t("sharing.clearPaid")}</Button>
              <Button type="button" className="min-h-11" disabled={!Number(billingAmount) || Boolean(errors.amount)} variant={Number(receivedAmount) > 0 && Number(receivedAmount) === Number(billingAmount) ? "default" : "outline"} onClick={() => update("receivedAmount", billingAmount)}>{t("sharing.fillPaid")}</Button>
            </div> : null}
            {addingReceipt || enteringReceipt ? (
              <FormField id="sharing-seat-received" label={t("sharing.receivedAmount")} error={invalidReceipt ? t("sharing.receivedAmountInvalid") : undefined}>
                {(field) => <Input className="bg-secondary" id={field.id} inputMode="decimal" aria-describedby={field.describedBy} aria-invalid={field.invalid} value={receivedAmount} placeholder="0" onChange={(event) => {
                  const amount = event.target.value;
                  if (addingReceipt && existingBill) setReceipt({ billVersion: existingBill.version, amount });
                  else update("receivedAmount", amount);
                }} />}
              </FormField>
            ) : !existingBill && !(mode === "edit" && seat.currentReceivable) ? (
              <FormField id="sharing-seat-payment" label={t("sharing.paymentStatus")}>{(field) => <Select value={draft.paymentStatus} onValueChange={(value) => update("paymentStatus", value as SharingSeatUpdate["paymentStatus"])}><SelectTrigger className="bg-secondary" id={field.id} aria-describedby={field.describedBy}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pending">{t(mode === "edit" && seat.currentReceivable ? receivableLabels[seat.currentReceivable.status] : "sharing.pending")}</SelectItem><SelectItem value="paid">{t("sharing.paid")}</SelectItem></SelectContent></Select>}</FormField>
            ) : null}
            {addingReceipt && !invalidReceipt && <p role="status" className="rounded-md bg-muted p-3 text-sm font-medium tabular-nums">{t("sharing.balanceDue")} · {formatCurrency(subtractMoney(existingBill.remainingAmount, receivedAmount), existingBill.currency)}</p>}
            {savedBill && draft.billingMonths !== seat.billingMonths && <p className="text-sm font-medium">{t("sharing.monthlyEquivalent")} {formatCurrency(Number(divideMoney(savedBill.amount, draft.billingMonths)), savedBill.currency)}</p>}
            {!existingBill && !savedBill ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-4 py-3 text-sm">
              {enteringReceipt && !invalidReceipt && !errors.amount ? <div className="flex w-full justify-between gap-2 font-medium tabular-nums">
                <span>{t("sharing.balanceDue")}</span>
                <span>{formatCurrency(subtractMoney(calculatedReceivable, receivedAmount), draft.currency)}</span>
              </div> : null}
              <span className="text-muted-foreground">{t("sharing.calculatedReceivable")}</span>
              <strong className="tabular-nums">{formatCurrency(calculatedReceivable, draft.currency)}</strong>
              {(registration || mode === "renew") && !invalidReceipt ? <Badge variant="secondary">{t(Number(receivedAmount) <= 0 ? "sharing.pending" : Number(receivedAmount) < calculatedReceivable ? "sharing.ledgerPartial" : "sharing.paid")}</Badge> : null}
            </div> : null}
          </div>
          </> : null}

          {mode === "edit" ? <FormField id="sharing-seat-notes" label={t("sharing.notes")}>{(field) => <Textarea className="bg-secondary" id={field.id} aria-describedby={field.describedBy} value={draft.notes} onChange={(event) => update("notes", event.target.value)} />}</FormField> : null}
          </div>
          <DialogFooter className="grid shrink-0 grid-cols-2 border-t px-4 py-3 [&_button]:min-h-11 sm:flex sm:px-5">
            <DialogClose asChild><Button type="button" variant="outline">{t("sharing.cancel")}</Button></DialogClose>
            <Button type="submit" className="whitespace-normal" disabled={updateSeat.isPending || draft.status !== "vacant" && invalidReceipt || Boolean(previewKey && !renewalBills) || (renewalBills?.length ?? 0) > 1}>{updateSeat.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{t(updateSeat.isPending ? "sharing.saving" : mode === "edit" ? "sharing.saveSeat" : existingBill ? addingReceipt ? "sharing.renewalReceiveAndExtend" : "sharing.renewalUseExisting" : "sharing.confirmRenewal")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
