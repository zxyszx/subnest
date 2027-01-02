import { sharingPlatformLogo } from "@/lib/sharing-platform-logo";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/I18nProvider";
import type { SharingUpcomingSeatRenewal } from "@/lib/sharing-financials";
import { formatDateOnlyMonthDay } from "@/lib/time/date-only";
import { cn } from "@/lib/utils";
import { ArrowRight, RefreshCw, Users } from "lucide-react";
import { CalendarAccountIdentity } from "@/components/calendar-account-identity";

interface SharingUpcomingRenewalsProps {
  items: readonly SharingUpcomingSeatRenewal[];
  pending?: boolean;
  limit?: number;
  showFooter?: boolean;
  /** 仪表盘卡片使用紧凑密度；弹窗保留默认密度。 */
  emptyText?: string;
  density?: "default" | "compact";
  onRenew: (item: SharingUpcomingSeatRenewal) => void;
  onViewAll?: () => void;
}

export function SharingUpcomingRenewals({ items, emptyText, pending = false, limit = 5, showFooter = true, density = "default", onRenew, onViewAll }: SharingUpcomingRenewalsProps) {
  const { t, locale, formatCurrency } = useI18n();
  const visibleItems = items.slice(0, limit);
  const compact = density === "compact";

  if (pending) {
    return (
      <div className="grid gap-3" aria-label={t("common.loading")}>
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="h-18 animate-pulse rounded-lg bg-secondary" />
        ))}
      </div>
    );
  }

  if (visibleItems.length === 0) {
    return (
      <p className={cn("flex flex-1 items-center justify-center py-4 text-center text-sm leading-6 text-muted-foreground", compact ? "min-h-16" : "min-h-40")}>
        {emptyText ?? t("sharing.upcomingDialogEmpty")}
      </p>
    );
  }

  return (
    <div className="min-w-0 divide-y divide-border/60">
      {visibleItems.map(({ account, seat, daysUntilExpiry }) => (
        <div
          key={seat.id}
          className={cn(
            "grid min-h-14 min-w-0 items-center",
            compact
              ? "dashboard-renewal-row min-h-26 grid-cols-[minmax(0,1fr)_6rem] py-3"
              : "grid-cols-[minmax(0,1fr)_auto] first:pt-0 last:pb-0 sm:grid-cols-[minmax(8rem,1fr)_7rem_6rem]",
            "gap-x-3 gap-y-2 py-2.5",
            daysUntilExpiry < 0
              ? "text-destructive"
              : daysUntilExpiry <= 7 && "text-warning",
          )}
        >
          <div className="min-w-0">
            <CalendarAccountIdentity
              platformName={account.subscription.name}
              logo={sharingPlatformLogo(account.subscription.platformName || account.subscription.name, account.subscription.logo)}
              accountNumber={account.accountNumber}
              size="sm"
              logoContrast={false}
              secondaryText={account.loginAccount}
            />
            {compact ? (
              <>
                <p className="mt-0.5 truncate pl-13 text-xs text-muted-foreground">
                  <span>{seat.memberName}</span> · {t("sharing.seatNumber")} #{seat.seatNumber}
                </p>
                <p data-renewal-details className="mt-1 truncate pl-13 text-xs tabular-nums text-muted-foreground">
                  {formatDateOnlyMonthDay(seat.expiresAt!, locale)} · {seat.currentReceivable
                    ? formatCurrency(seat.currentReceivable.amount, seat.currentReceivable.currency)
                    : seat.monthlyPrice && seat.currency
                      ? formatCurrency(Number(seat.monthlyPrice) * (seat.billingMonths ?? 1), seat.currency)
                      : "-"}
                </p>
              </>
            ) : (
              <>
                <p className="mt-1 truncate pl-11 text-xs text-foreground">{seat.memberName}</p>
                <p className="truncate pl-11 text-xs text-muted-foreground">
                  {t("sharing.seatNumber")} #{seat.seatNumber} · {t("upcoming.expiresOn", { date: formatDateOnlyMonthDay(seat.expiresAt!, locale) })}
                </p>
              </>
            )}
          </div>
          {!compact && <div className="order-3 col-span-2 min-w-0 rounded-md bg-muted/30 px-2 py-1.5 text-right sm:order-0 sm:col-span-1 sm:bg-transparent sm:p-0">
            <div className="text-right">
              <p className="text-[11px] text-muted-foreground">{t("subscription.field.price")}</p>
              <p className="mt-0.5 truncate whitespace-nowrap text-right text-sm font-semibold tabular-nums text-foreground">
                {seat.currentReceivable && seat.currency
                  ? formatCurrency(seat.currentReceivable.amount, seat.currentReceivable.currency)
                  : seat.monthlyPrice && seat.currency
                    ? formatCurrency(Number(seat.monthlyPrice) * (seat.billingMonths ?? 1), seat.currency)
                    : "-"}
              </p>
            </div>
          </div>}
          <div className="flex min-w-24 flex-col items-end gap-1">
            <span className={cn("whitespace-nowrap text-xs font-semibold tabular-nums", daysUntilExpiry < 0 ? "text-destructive" : daysUntilExpiry <= 7 ? "text-warning" : "text-muted-foreground")}>
              {daysUntilExpiry < 0
                ? t("subscription.card.expiredDays", { days: Math.abs(daysUntilExpiry) })
                : daysUntilExpiry === 0
                  ? t("upcoming.todayShort")
                  : t("upcoming.daysShort", { days: daysUntilExpiry })}
            </span>
            <Button type="button" variant="outline" size="sm" className={cn("shrink-0 gap-1.5", compact && "h-11 w-full px-2")} onClick={() => onRenew({ account, seat, daysUntilExpiry })}>
              <RefreshCw className="h-4 w-4" />{t("subscription.renew")}
            </Button>
          </div>
        </div>
      ))}
      {showFooter && onViewAll ? <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" className="min-h-11 gap-2 text-muted-foreground hover:text-foreground" onClick={onViewAll}>
          <Users className="h-4 w-4" />
          {t("dashboard.viewAll", { count: items.length })}
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div> : null}
    </div>
  );
}
