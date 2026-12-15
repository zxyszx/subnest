import { ApiError } from "@/lib/api-client";
import { SharingLedgerDialog } from "@/components/sharing-ledger-dialog";
import { EmbeddedSharingLinksContext } from "@/components/sharing-links-surface";
import { SharingInboxLinksDialog } from "@/components/sharing-inbox-links-dialog";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRightLeft, Copy, Eye, EyeOff, KeyRound, Link2, Loader2, MessageCircle, MessageSquare, Pencil, ReceiptText, RotateCw, Send, ShoppingBag, TriangleAlert, UserRound } from "lucide-react";

import { useMoveSharingSeat, useSharingAccountDetail, useSharingAccountDetails, useSharingAccounts, useUpdateSharingSeat } from "@/hooks/use-sharing";
import { useSettingsEnvelope } from "@/hooks/use-settings";
import { useManagedCurrencyOptions } from "@/hooks/use-managed-currency-options";
import { useZonedToday } from "@/hooks/use-zoned-today";
import { useCustomConfigState } from "@/contexts/CustomConfigContext";
import { useI18n } from "@/i18n/I18nProvider";
import type { MessageKey } from "@/i18n/messages";
import { SHARING_BILLING_MONTH_PRESETS, sharingExpiryDate } from "@/lib/sharing-billing";
import { contactTypes, inferLegacyContactType, initialSeat, storeRate, type SharingSeatDraft } from "@/lib/sharing-seat-draft";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CopyButton } from "@/components/copy-button";
import { FormField, FormFieldRow } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect, type SearchableSelectOption } from "@/components/ui/searchable-select";
import { DateOnlyPickerField } from "@/components/date-only-picker-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";
import { Textarea } from "@/components/ui/textarea";
import type { SharingAccount, SharingSeat, SharingSeatUpdate } from "@renewlet/shared/schemas/sharing";
import { sharingRenewalBillSchema, type SharingRenewalBill } from "@renewlet/shared/schemas/sharing";
import { copyTextToClipboard } from "@/shared/browser/clipboard";
import { sharingService } from "@/services/sharing-service";
import { useQueryClient } from "@tanstack/react-query";
import { sharingQueryKeys } from "@/hooks/use-sharing";
import type { SharingLedgerBill } from "@renewlet/shared/schemas/sharing";

function CurrentReceipt({ accountId, seatId, bill }: {
  accountId: string; seatId: string; bill: NonNullable<SharingSeat["currentReceivable"]>;
}) {
  const { t, formatCurrency } = useI18n();
  const client = useQueryClient();
  const [preview, setPreview] = useState<{ bill: SharingLedgerBill; requestId: string }>();
  const [pending, setPending] = useState(false);
  const [paid, setPaid] = useState(false);
  const busy = useRef(false);
  async function receive() {
    if (busy.current || paid) return;
    busy.current = true;
    setPending(true);
    try {
      if (!preview) {
        const result = await sharingService.ledger(accountId, 1, undefined, { billId: bill.id });
        const current = result.bills.find(item => item.id === bill.id && item.seatId === seatId);
        if (!current || !["pending", "partial", "overdue"].includes(current.status) || !(Number(current.remainingAmount) > 0)) {
          toast.error(t("sharing.ledgerFailed"));
          return;
        }
        setPreview({ bill: current, requestId: crypto.randomUUID() });
        return;
      }
      await sharingService.ledgerCommand(bill.id, {
        action: "receive", amount: preview.bill.remainingAmount, requestId: preview.requestId,
        expectedVersion: preview.bill.version, reason: t("sharing.fillPaid"), replacementId: "",
      });
      setPaid(true);
      toast.success(t("sharing.ledgerSaved"));
      await Promise.all([client.invalidateQueries({ queryKey: sharingQueryKeys.all }),
        client.invalidateQueries({ queryKey: ["sharing-ledger"] })]);
    } catch (error) {
      toast.error(getDisplayErrorMessage(error, t("sharing.ledgerFailed")));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
    <span>{t("sharing.paymentStatus")} · {t(paid ? "sharing.paid" : receivableLabels[bill.status])}</span>
    {preview && !paid && <p className="w-full tabular-nums">{preview.bill.periodStart} → {preview.bill.periodEnd}
      <strong className="block">{t("sharing.outstandingAmount")} {formatCurrency(Number(preview.bill.remainingAmount), preview.bill.currency)}</strong>
    </p>}
    {preview && !paid && <Button type="button" variant="outline" disabled={pending} onClick={() => setPreview(undefined)}>{t("common.cancel")}</Button>}
    {!paid && <Button type="button" className="min-h-11" disabled={pending} onClick={() => void receive()}>
      {pending ? <Loader2 className="animate-spin" /> : <ReceiptText />}{t(preview ? "sharing.ledgerReceive" : "sharing.fillPaid")}
    </Button>}
  </div>;
}
import { divideMoney, moneyStringSchema } from "@renewlet/shared/money";
import { getDisplayErrorMessage } from "@/lib/display-error";
import { daysBetweenDateOnly, type DateOnly } from "@/lib/time/date-only";
import { matchesSearchableOption } from "@/lib/searchable-options";

export type SharingAccountDetailMode = "account" | "seats";

interface SharingAccountDetailDialogProps {
  account: SharingAccount | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: SharingAccountDetailMode;
  onEditAccount?: () => void;
}

const seatStatuses = ["active", "paused", "vacant"] as const;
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

export function SharingAccountDetailDialog({ account, open, onOpenChange, mode = "account", onEditAccount }: SharingAccountDetailDialogProps) {
  const { t, formatCurrency } = useI18n();
  const detailQuery = useSharingAccountDetail(open ? account?.id ?? null : null);
  const settingsQuery = useSettingsEnvelope();
  const today = useZonedToday(settingsQuery.data?.settings.timezone ?? "UTC");
  const [section, setSection] = useState("family");
  const [linksVisited, setLinksVisited] = useState(false);
  const returnTrigger = useRef<HTMLButtonElement | null>(null);
  function openMemberLinks(trigger: HTMLButtonElement) {
    returnTrigger.current = trigger;
    setLinksVisited(true);
    setSection("links");
  }
  function returnToMembers() {
    setSection("family");
    requestAnimationFrame(() => returnTrigger.current?.focus({ preventScroll: true }));
  }
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [ledgerBillId, setLedgerBillId] = useState<string>();
  const [ledgerRevision, setLedgerRevision] = useState(0);
  useEffect(() => { setSection("family"); setLinksVisited(false); returnTrigger.current = null; }, [account?.id, open]);
  const [selectedSeat, setSelectedSeat] = useState<SharingSeat | null>(null);
  const [movingSeat, setMovingSeat] = useState<SharingSeat | null>(null);
  const [targetAccountId, setTargetAccountId] = useState("");
  const [targetSeatId, setTargetSeatId] = useState("");
  const [targetSeatVersion, setTargetSeatVersion] = useState("");
  const movingInFlight = useRef(false);
  const [moveConflict, setMoveConflict] = useState(false);
  const [moveRefreshing, setMoveRefreshing] = useState(false);
  const [seatDialogMode, setSeatDialogMode] = useState<"edit" | "renew">("edit");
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
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          layout="frame"
          className="workspace-detail-panel sharing-account-panel max-w-5xl gap-3 overflow-hidden p-4 sm:p-5"
          overlayClassName="bg-black/40"
          dismissMode="explicit"
          closeLabel={t("sharing.cancel")}
        >
          <DialogHeader className="shrink-0 pr-10">
            <DialogTitle>{t(mode === "seats" ? "sharing.manageMembers" : "sharing.accountDetails")}</DialogTitle>
            <DialogDescription className="break-all">{account ? `${account.subscription.name} #${account.accountNumber} · ${account.loginAccount}` : t("sharing.accountSummary")}</DialogDescription>

          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {section === "family" ? <h2 className="text-base font-semibold">{t("subscription.familySharing.title")}</h2> : null}
            {section === "links" ? <Button variant="outline" className="mt-3 min-h-11 w-fit shrink-0" onClick={returnToMembers}><ArrowLeft />{t("sharing.seats")}</Button> : null}
            <div hidden={section !== "links"} data-seat-links-scroll className="sharing-section-content sharing-section-links m-0 min-h-0 flex-1 overflow-y-auto overscroll-contain pt-3 ">
              <EmbeddedSharingLinksContext.Provider value={true}>
                {linksVisited && account ? <>
                  <SharingInboxLinksDialog account={detail?.account ?? account} onClose={returnToMembers} />
                </> : null}
              </EmbeddedSharingLinksContext.Provider>
            </div>
            <div hidden={section !== "family"} className="sharing-section-content sharing-section-family m-0 flex min-h-0 flex-1 flex-col gap-3 overflow-hidden ">
              {onEditAccount ? <Button type="button" variant="outline" className="w-fit" onClick={onEditAccount}>{t("sharing.editAccount")}</Button> : null}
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
                <div className="mb-2 flex shrink-0 items-center gap-2">
                  <h3 className="text-sm font-semibold text-foreground">{t("sharing.seats")}</h3>
                  <span className="text-xs tabular-nums text-muted-foreground">{detail.account.occupiedSeats} / {detail.account.capacity}</span>
                  <span className="text-xs text-muted-foreground">{t("sharing.vacantSeatsCount", { count: detail.seats.filter(s => s.status === "vacant").length })}</span>
                </div>
                <div className="mb-2 flex flex-wrap items-center justify-end gap-2">
                  <Button type="button" variant="outline" className="min-h-11 grow sm:grow-0" onClick={event => openMemberLinks(event.currentTarget)}><Link2 />{t("sharing.verificationLinks")}</Button>
                  <Button type="button" variant="outline" className="min-h-11 grow sm:grow-0" onClick={() => setLedgerOpen(true)}><ReceiptText />{t("sharing.ledgerTitle")}</Button>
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
                          <td className="px-3 py-2 whitespace-nowrap"><Badge variant={statusVariant(seat.status)} className={seatStatusClassName(seat.status)}>{t(seatStatusLabelKeys[seat.status])}</Badge></td>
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
                        <Badge variant={statusVariant(seat.status)} className={seatStatusClassName(seat.status)}>{t(seatStatusLabelKeys[seat.status])}</Badge>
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

      {account && ledgerOpen ? <SharingLedgerDialog account={account} seats={detail?.seats} initialBillId={ledgerBillId} onClose={() => { setLedgerOpen(false); setLedgerBillId(undefined); setLedgerRevision((value) => value + 1); }} /> : null}
      {account ? <SharingSeatDialog today={today} account={account} seat={selectedSeat} mode={seatDialogMode} open={Boolean(selectedSeat) && !ledgerOpen} ledgerRevision={ledgerRevision} onOpenChange={(nextOpen) => !nextOpen && setSelectedSeat(null)} onOpenLedger={(billId) => { setLedgerBillId(billId); setLedgerOpen(true); }} /> : null}
      <Dialog open={Boolean(movingSeat)} onOpenChange={(nextOpen) => !nextOpen && !movingInFlight.current && setMovingSeat(null)}>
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

function AccountCopyRow({
  icon,
  label,
  value,
  copyLabel,
  copyValue,
  getCopyValue,
  trailing,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  copyLabel: string;
  copyValue?: string | undefined;
  getCopyValue?: (() => Promise<string | null>) | undefined;
  trailing?: ReactNode;
}) {
  return (
    <div className="grid min-h-14 grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2.5 border-b px-3 py-2 last:border-b-0 lg:border-b-0">
      <div className="flex h-8 w-8 items-center justify-center rounded-md bg-muted text-muted-foreground [&_svg]:h-4 [&_svg]:w-4">{icon}</div>
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-0.5 truncate text-sm font-medium text-foreground" title={value}>{value}</div>
      </div>
      <div className="flex items-center gap-1">
        {trailing}
        {copyValue || getCopyValue ? <CopyButton value={copyValue} getValue={getCopyValue} label={copyLabel} /> : null}
      </div>
    </div>
  );
}


function SharingSeatDialog({ today, account, seat, mode, open, ledgerRevision, onOpenChange, onOpenLedger }: { today: DateOnly; account: SharingAccount; seat: SharingSeat | null; mode: "edit" | "renew"; open: boolean; ledgerRevision: number; onOpenChange: (open: boolean) => void; onOpenLedger: (billId?: string) => void }) {
  const { t, formatCurrency, locale } = useI18n();
  const { config } = useCustomConfigState();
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
    if (seat) toast.dismiss("sharing-seat-save");
    const initial = initialSeat(seat, mode, today, account.currency, rateKey);
    setRememberRate(false);
    setDraft(initial);
    setCustomBillingOpen(Boolean(initial && !SHARING_BILLING_MONTH_PRESETS.includes((initial.billingMonths ?? 1) as (typeof SHARING_BILLING_MONTH_PRESETS)[number])));
    setShowErrors(false);
    setBillConflict(false);
    setReceipt(undefined);
    setPreview(undefined);
    receiptRequest.current = undefined;
  }, [mode, seat, rateKey, account.currency, today]);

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

  const calculatedReceivable = useMemo(() => {
    if (!draft?.billingAmount) return 0;
    return Number(draft.billingAmount);
  }, [draft]);

  if (!seat || !draft) return null;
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
  const updateStartDate = (startDate: string) => setDraft((current) => current ? {
    ...current,
    startDate,
    expiresAt: sharingExpiryDate(startDate, current.billingMonths),
  } : current);
  const billingAmount = existingBill?.amount ?? draft.billingAmount;
  const errors: Partial<Record<"member" | "amount" | "dates", string>> = {};
  if (draft.status !== "vacant") {
    if (!draft.memberName.trim()) errors.member = t("sharing.memberRequired");
    if (!moneyStringSchema.safeParse(billingAmount).success) errors.amount = t("sharing.periodChargeRequired");
    if (!draft.startDate || !draft.expiresAt) errors.dates = t("sharing.datesRequired");
    else if (draft.expiresAt < draft.startDate) errors.dates = t("sharing.dateRangeInvalid");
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
      await updateSeat.mutateAsync({
        seatId: seat.id,
        input: {
          ...input, billingAmount, monthlyPrice, currency: existingBill?.currency ?? draft.currency,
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
          {registration ? null : mode === "edit" ? <FormField id="sharing-seat-status" label={t("sharing.status")} description={draft.status === "vacant" ? t("sharing.vacantClearsSeat") : undefined}>
            {(field) => <div id={field.id} aria-describedby={field.describedBy} className="grid grid-cols-3 gap-2 [&>button]:min-h-11 [&>button]:min-w-0 [&>button]:px-2 [&>button]:whitespace-normal">
              {seatStatuses.map((status) => <Button key={status} type="button" variant={draft.status === status ? "default" : "outline"} aria-pressed={draft.status === status} onClick={() => update("status", status)}>{t(seatStatusLabelKeys[status])}</Button>)}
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

          {mode === "edit" && seat.currentReceivable && ["pending", "partial", "overdue"].includes(seat.currentReceivable.status) &&
            <CurrentReceipt key={seat.currentReceivable.id} accountId={account.id} seatId={seat.id} bill={seat.currentReceivable} />}
          {mode === "edit" && seat.currentReceivable ? (
            <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => onOpenLedger(seat.currentReceivable?.id)}>
              <ReceiptText />{t("sharing.ledgerTitle")}
            </Button>
          ) : null}
          <fieldset disabled={mode === "edit" && Boolean(seat.currentReceivable)} className="min-w-0 space-y-3 border-t pt-4">
            {mode === "edit" && seat.currentReceivable ? <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">{t("sharing.ledgerEditHint")}</p> : null}
            <div className="flex items-center gap-2 text-sm font-semibold"><ReceiptText className="h-4 w-4" />{t("sharing.billingDetails")}</div>
            <FormFieldRow alignAt="sm" rowClassName="sm:grid-cols-2">
              <FormField id="sharing-seat-price" label={t("sharing.periodCharge")} error={validationErrors.amount} description={draft.billingAmount && !existingBill ? `${t("sharing.monthlyEquivalent")} ${formatCurrency(Number(divideMoney(draft.billingAmount, draft.billingMonths)), draft.currency)}` : undefined}>{(field) => <Input className="bg-secondary" id={field.id} aria-describedby={field.describedBy} aria-invalid={field.invalid} type="text" inputMode="decimal" value={existingBill?.amount ?? draft.billingAmount} disabled={Boolean(existingBill)} placeholder={t("sharing.periodChargePlaceholder")} onChange={(event) => update("billingAmount", event.target.value)} />}</FormField>
              <FormField id="sharing-seat-currency" label={t("sharing.currency")}>{(field) => existingBill ? <Input id={field.id} value={existingBill.currency} disabled /> : <SearchableSelect id={field.id} aria-describedby={field.describedBy} value={draft.currency} onValueChange={(value) => update("currency", value)} options={currencyOptions} className="bg-secondary" aria-label={t("sharing.currency")} />}</FormField>
            </FormFieldRow>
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
            <FormFieldRow alignAt="sm" rowClassName="sm:grid-cols-2" errors={[{ id: "sharing-seat-dates-error", message: validationErrors.dates }]}>
              <FormField id="sharing-seat-start" label={t("sharing.startDate")}>{(field) => <DateOnlyPickerField id={field.id} value={draft.startDate || undefined} onChange={(value) => updateStartDate(value ?? "")} placeholder={t("sharing.startDate")} describedBy={field.describedBy} buttonClassName="bg-secondary" />}</FormField>
              <FormField id="sharing-seat-expiry" label={t("sharing.expiresAt")} description={t("sharing.expiryAutoHint")}>{(field) => <DateOnlyPickerField id={field.id} value={draft.expiresAt || undefined} onChange={(value) => update("expiresAt", value ?? "")} placeholder={t("sharing.expiresAt")} describedBy={field.describedBy} defaultMonth={draft.startDate || undefined} buttonClassName="bg-secondary" />}</FormField>
            </FormFieldRow>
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
            ) : !existingBill && !(mode === "edit" && seat.currentReceivable && ["pending", "partial", "overdue"].includes(seat.currentReceivable.status)) ? (
              <FormField id="sharing-seat-payment" label={t("sharing.paymentStatus")}>{(field) => <Select value={draft.paymentStatus} onValueChange={(value) => update("paymentStatus", value as SharingSeatUpdate["paymentStatus"])}><SelectTrigger className="bg-secondary" id={field.id} aria-describedby={field.describedBy}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pending">{t(mode === "edit" && seat.currentReceivable ? receivableLabels[seat.currentReceivable.status] : "sharing.pending")}</SelectItem><SelectItem value="paid">{t("sharing.paid")}</SelectItem></SelectContent></Select>}</FormField>
            ) : null}
            {!existingBill ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-4 py-3 text-sm">
              {enteringReceipt && !invalidReceipt && !errors.amount ? <div className="flex w-full justify-between gap-2 font-medium tabular-nums">
                <span>{t("sharing.balanceDue")}</span>
                <span>{formatCurrency(calculatedReceivable - Number(receivedAmount), draft.currency)}</span>
              </div> : null}
              <span className="text-muted-foreground">{t("sharing.calculatedReceivable")}</span>
              <strong className="tabular-nums">{formatCurrency(calculatedReceivable, draft.currency)}</strong>
              {(registration || mode === "renew") && !invalidReceipt ? <Badge variant="secondary">{t(Number(receivedAmount) <= 0 ? "sharing.pending" : Number(receivedAmount) < calculatedReceivable ? "sharing.ledgerPartial" : "sharing.paid")}</Badge> : null}
            </div> : null}
          </fieldset>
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
