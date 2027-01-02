import { useQuery } from "@tanstack/react-query";
import { newszxcnService } from "@/services/newszxcn-service";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { copyTextToClipboard } from "@/shared/browser/clipboard";
import { CYCLE_LABELS, type BillingCycle } from "@/types/subscription";
import { localizedLabel } from "@/i18n/locales";
import { sharingPlatformLogo } from "@/lib/sharing-platform-logo";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CalendarClock, Copy, Mail, ShieldCheck, Settings, Pencil, ArrowRightLeft, History, UsersRound } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import type { SharingAccount, SharingSeat } from "@renewlet/shared/schemas/sharing";
import { SubscriptionLogo } from "@/components/subscription-logo";
import { SharingSeatOccupancy, type SharingSeatTone } from "@/components/sharing-seat-occupancy";
import type { SharingSeatDisplayState } from "@/lib/sharing-seat-state";
import { subscriptionPlatformName } from "@/lib/subscription-platform";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/utils";

/** One account surface across phone, tablet and desktop; management always starts with seats. */
export function SharingAccountCard({ compact, account, nearest, seats, seatStates, seatTones, vacancy, subscriptionExpiryDays, onEdit, onDetails }: {
  compact?: boolean;
  account: SharingAccount;
  seats: SharingSeat[];
  nearest: { expiresAt: string; daysUntilExpiry: number } | null;
  seatStates: SharingSeatDisplayState[];
  seatTones: SharingSeatTone[];
  vacancy: boolean;
  subscriptionExpiryDays: number | null;
  onEdit: () => void;
  onDetails: (action?: number | "move" | "ledger") => void;
}) {
  const { t, formatDateOnly, formatCurrency, locale } = useI18n();
  const platform = subscriptionPlatformName(account.subscription);
  const name = account.subscription.name.trim() || platform;
  const expired = account.subscription.status === "expired" || (subscriptionExpiryDays !== null && subscriptionExpiryDays < 0);
  const dues = Object.entries(account.outstandingAmountByCurrency ?? {}).filter(([, value]) => Number(value) > 0);
  const outstanding = dues.length > 0 || Number(account.outstandingAmount) > 0;
  const dueText = dues.length ? dues.map(([currency, amount]) => formatCurrency(Number(amount), currency)).join(" · ") : formatCurrency(Number(account.outstandingAmount), account.currency);
  const cycle = account.subscription.billingCycle;
  const logo = sharingPlatformLogo(platform, account.subscription.logo);
  const method = account.verificationMode;
  const mailbox = account.mailboxId;
  const folderIds = account.folderIds ?? [];
  const folders = useQuery({
    queryKey: ["sharing", "mailbox-folders", mailbox],
    queryFn: () => newszxcnService.folders(mailbox!),
    enabled: method === "email" && !!mailbox && folderIds.length > 0,
    staleTime: 60000,
    retry: false,
  });
  const folderLabel = folders.data?.items.filter(folder => folderIds.includes(folder.id))
    .map(folder => folder.role === "inbox" ? t("sharing.inboxFolder") : folder.name).join("、");

  const expiryText = nearest ? [
    nearest.daysUntilExpiry < 0 ? t("subscription.card.expiredDays", { days: Math.abs(nearest.daysUntilExpiry) })
      : nearest.daysUntilExpiry === 0 ? t("upcoming.todayShort") : t("upcoming.daysShort", { days: nearest.daysUntilExpiry }),
    formatDateOnly(nearest.expiresAt),
  ].join(" · ") : t("sharing.noMember");
  const overdue = nearest !== null && nearest.daysUntilExpiry < 0;
  const expiring = nearest !== null && nearest.daysUntilExpiry >= 0 && nearest.daysUntilExpiry <= 7;
  const available = seatStates.length === account.capacity ? seatStates.filter((state) => state === "vacant").length : Math.max(0, account.capacity - account.occupiedSeats);
  const health = overdue ? t("sharing.hasOverdue") : outstanding ? t("sharing.hasOutstanding") : expiring ? t("sharing.expiringWithinSevenDays") : vacancy ? t("sharing.vacantSeatsCount", { count: available }) : t("sharing.accountFull");
  return (
    <article data-testid="sharing-mobile-account" className={cn("relative min-w-0 transition-colors", compact
      ? "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2 hover:bg-muted/40 md:grid-cols-[minmax(0,1.2fr)_5rem_minmax(0,1.2fr)_minmax(0,0.8fr)_4rem] md:gap-4 md:px-4"
      : "flex md:min-h-88 w-full flex-col justify-between gap-2 rounded-sm border border-border bg-card px-4 py-3 shadow-sm sm:px-6 hover:border-primary/30")}>
      <button type="button" className="absolute inset-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`${t("sharing.accountDetails")} · ${name} #${account.accountNumber}`} onClick={() => onDetails()} />
      <div className={cn("pointer-events-none min-w-0", !compact && "pr-20 md:pr-16")}>
        <div className="flex min-h-8 items-center gap-2">
          <SubscriptionLogo name={platform} logo={logo} size="xs" className="border-0 bg-transparent shadow-none" />
          <h2 className={cn("truncate font-bold", compact ? "text-sm" : "text-lg")} title={name}>{name}</h2>
          <span className="text-xs font-semibold text-muted-foreground">#{account.accountNumber}</span>
        </div>
        <CopyButton value={account.loginAccount} label={`${t("sharing.copyAccount")} · ${account.loginAccount}`} className="pointer-events-auto relative z-10 h-8 max-w-full justify-start px-0 text-xs font-normal text-muted-foreground hover:bg-transparent hover:text-primary"><span className="min-w-0 truncate">{account.loginAccount}</span></CopyButton>
      </div>
      <div className={cn("pointer-events-none flex flex-wrap items-center gap-2 text-xs font-semibold", compact && "max-md:row-start-2")}>
        <span className={cn("rounded-sm px-2 py-1", expired ? "bg-red-600 text-white" : "bg-primary text-primary-foreground")}>{t(expired ? "expenseService.expired" : "status.active")}</span>
        {!compact && <>
          <span className={cn("inline-flex max-w-full items-center gap-1 rounded-sm px-2 py-1", method === "email" ? "bg-blue-100 text-blue-800" : method === "totp" ? "bg-violet-100 text-violet-800" : "bg-muted text-muted-foreground")}>
            {method === "email" ? <Mail size={13} /> : <ShieldCheck size={13} />}
            {t(method === "email" ? "sharing.emailMethod" : method === "totp" ? "sharing.totpMethod" : "sharing.disabledMethod")}
            {method === "email" && folderLabel && <span className="truncate" title={folderLabel}>{folderLabel}</span>}
          </span>
          {cycle && Object.hasOwn(CYCLE_LABELS, cycle) && <span className="rounded-sm border px-2 py-0.5">{localizedLabel(CYCLE_LABELS[cycle as BillingCycle], locale)}</span>}
        </>}
      </div>
      <div className={cn("pointer-events-auto z-10 flex shrink-0 justify-end text-muted-foreground", compact ? "relative col-start-2 row-start-1 md:col-start-5" : "absolute right-4 top-3 sm:right-6")}>
          <DropdownMenu mobilePresentation="anchored">
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t("sharing.actions")} title={t("sharing.actions")} className="grid size-10 place-items-center rounded-sm hover:bg-muted hover:text-primary md:size-8"><Settings size={16} /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem className="min-h-11 gap-3" onSelect={() => onDetails()}><UsersRound />{t("sharing.editSeat")}</DropdownMenuItem>
              <DropdownMenuItem className="min-h-11 gap-3" disabled={!account.occupiedSeats} onSelect={() => onDetails("move")}><ArrowRightLeft />{t("sharing.moveSeat")}</DropdownMenuItem>
              <DropdownMenuSeparator />

              <DropdownMenuItem className="min-h-11 gap-3" onSelect={() => onDetails("ledger")}><History />{t("sharing.ledgerTitle")}</DropdownMenuItem>
              <DropdownMenuItem className="min-h-11 gap-3" onSelect={async () => {
                const result = await copyTextToClipboard(account.loginAccount);
                toast[result.ok ? "success" : "error"](t(result.ok ? "sharing.copySuccess" : "sharing.copyFailed"));
              }}><Copy />{t("sharing.copyAccount")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <button type="button" className="grid size-10 place-items-center rounded-sm hover:bg-muted hover:text-primary md:size-8" title={t("sharing.editAccount")} aria-label={t("sharing.editAccount")} onClick={onEdit}><Pencil size={16} /></button>
      </div>
      {!compact && <div className="pointer-events-none flex items-center gap-2 text-xs text-muted-foreground">
        <CalendarClock size={15} />{t("sharing.nextBillingDate")}
        <span className={cn("ml-auto font-medium tabular-nums text-foreground", expired && "text-destructive")}>{formatDateOnly(account.nextBillingDate)}</span>
      </div>}
      <div className={cn("min-w-0", compact ? "max-md:col-span-2" : "rounded-sm bg-muted/50 px-3 py-2")}>
        <div data-testid="sharing-card-seats" className="pointer-events-none flex flex-wrap items-center justify-between gap-1">
          <span className="flex items-center gap-2 text-xs text-muted-foreground"><UsersRound size={15} />{t("sharing.seats")} <strong className="tabular-nums text-foreground">{account.occupiedSeats}/{account.capacity}</strong></span>
          <Badge variant="outline" className={cn("text-xs", overdue || outstanding ? "text-destructive" : "text-primary")}>{health}</Badge>
        </div>
        <div className="relative z-10"><SharingSeatOccupancy seats={seats} onSeat={onDetails} onMore={() => onDetails()} occupied={account.occupiedSeats} capacity={account.capacity} seatStates={seatStates} seatTones={seatTones} showCount={false} showStateSummary={false} /></div>
        {!compact && <div className="pointer-events-none grid gap-2 border-t pt-2 text-xs text-muted-foreground">
          <div className="flex justify-between gap-2"><span>{t("sharing.nearestExpiry")}</span><span className={cn("font-medium text-foreground", overdue && "text-destructive")}>{expiryText}</span></div>
          <div className="flex justify-between gap-2"><span className="shrink-0">{t("sharing.outstandingAmount")}</span><span className={cn("break-all text-right font-semibold tabular-nums text-foreground", outstanding && "text-destructive")}>{dueText}</span></div>
        </div>}
      </div>
      {compact ? <span className={cn("pointer-events-none text-right text-xs tabular-nums max-md:col-span-2", overdue && "text-destructive")}>{expiryText}</span> :
        <div className="relative z-10 grid gap-2">
          <Button variant="outline" className="min-h-11 gap-1 px-1 text-xs sm:text-sm md:min-h-9" onClick={() => onDetails()}><UsersRound />{t("sharing.editSeat")}</Button>

        </div>}
    </article>
  );
}
