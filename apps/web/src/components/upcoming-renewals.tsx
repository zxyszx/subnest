import { sharingPlatformLogo } from "@/lib/sharing-platform-logo";
/**
 * 即将续费/到期列表（侧边栏卡片）。
 *
 * 规则：
 * - 只展示提醒窗口内的 active/trial
 * - 展示续费或一次性固定服务期到期
 * - 最多展示 5 条
 */

import type { SubscriptionCollectionItem } from "@/types/subscription";
import { scale } from "@/lib/funds";
import { cn } from "@/lib/utils";
import { formatDateOnlyMonthDay, type DateOnly } from "@/lib/time/date-only";
import { useI18n } from "@/i18n/I18nProvider";
import { buildUpcomingReminderItems } from "@/modules/subscriptions/domain/upcoming-reminders";
import { Button } from "@/components/ui/button";
import { CalendarClock, RotateCw } from "lucide-react";
import { CalendarAccountIdentity } from "@/components/calendar-account-identity";
import { SharingPaymentSummary } from "@/components/sharing-payment-summary";
import { isManualRenewEligible } from "@renewlet/shared/subscription-renewal";

interface UpcomingRenewalsProps {
  /** 订阅列表（前端 domain 类型）。 */
  subscriptions: SubscriptionCollectionItem[];
  /** Dashboard 页面级账号业务日期。 */
  today: DateOnly | string;
  /** 设置页默认提前提醒天数，用于解析继承型订阅。 */
  notificationReminderDays: number;
  /** 列表上限；弹窗可传入较大的值展示完整提醒集合。 */
  limit?: number;
  /** 首页需要同时追踪已经过期、等待处理的订阅。 */
  includeExpired?: boolean;
  /** 仪表盘固定观察窗口；传入后不读取每条订阅的提醒天数。 */
  windowDays?: number;
  /** 复用订阅列表的续订弹窗。 */
  onRenew?: (id: string) => void;
  /** 仪表盘卡片使用紧凑密度；弹窗保留默认密度。 */
  density?: "default" | "compact";
  deficits?: ReadonlyMap<string, number> | undefined;
  scope?: "all" | "today" | "overdue";
}

/** 即将续费列表组件。 */
export function UpcomingRenewals({
  subscriptions,
  today,
  notificationReminderDays,
  limit = 5,
  includeExpired = false,
  windowDays,
  onRenew,
  density = "default",
  deficits,
  scope = "all",
}: UpcomingRenewalsProps) {
  const { t, formatCurrency, locale } = useI18n();
  const compact = density === "compact";
  const upcoming = buildUpcomingReminderItems({
    subscriptions,
    today,
    notificationReminderDays: windowDays ?? notificationReminderDays,
    includeExpired,
    ignoreSubscriptionReminder: windowDays !== undefined,
  })
    .filter((item) =>
      scope === "today" ? item.daysUntil === 0 : scope === "overdue" ? item.daysUntil < 0 : true,
    )
    .slice(0, limit);

  if (upcoming.length === 0) {
    return (
      <p className={cn("flex flex-1 items-center justify-center py-4 text-center text-sm leading-6 text-muted-foreground", compact ? "min-h-16" : "min-h-40")}>
        {t("upcoming.noneNextTwoWeeks")}
      </p>
    );
  }

  return (
    <div className="min-w-0 divide-y divide-border/60">
      {upcoming.map((item) => {
        const deficit = deficits?.get(item.subscription.id + ":" + item.subscription.nextBillingDate);
        return (
          <div
            key={item.subscription.id}
            className={cn(
              "grid min-h-14 min-w-0 grid-cols-[minmax(0,1fr)_6rem] items-center",
              compact ? "dashboard-renewal-row min-h-26 py-3" : "last:pb-0",
              !compact && "sm:grid-cols-[minmax(0,1fr)_minmax(12rem,14rem)_6rem]",
              "gap-x-3 gap-y-2 py-2.5",
              item.daysUntil < 0 ? "text-destructive" : item.daysUntil <= 7 && "text-warning",
            )}
          >
            <div className="min-w-0">
              <CalendarAccountIdentity
                platformName={item.subscription.name}
                logo={sharingPlatformLogo(item.subscription.name, item.subscription.logo)}
                accountNumber={item.subscription.accountNumber ?? 1}
                size="sm"
                logoContrast={false}
                secondaryText={item.subscription.familySharingLoginAccount?.trim() || item.subscription.noteDomain}
              />
              {item.subscription.paymentMethod || item.subscription.cardLast4 ? (
                <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-2 pl-13 text-xs text-muted-foreground">
                  {item.subscription.paymentMethod || item.subscription.cardLast4 ? (
                    <SharingPaymentSummary
                      paymentMethod={item.subscription.paymentMethod ?? null}
                      cardLast4={item.subscription.cardLast4 ?? null}
                      className="min-w-0 max-w-full shrink text-xs text-muted-foreground"
                    />
                  ) : null}
                </div>
              ) : null}
              {compact && (
                <p
                  data-renewal-details
                  className="mt-1 truncate pl-13 text-xs tabular-nums text-muted-foreground"
                >
                  {formatDateOnlyMonthDay(item.subscription.nextBillingDate, locale)} ·{" "}
                  {formatCurrency(item.subscription.price, item.subscription.currency)}
                </p>
              )}
              {deficit !== undefined && (
                <p className="mt-1 text-xs font-semibold wrap-anywhere text-destructive sm:pl-13">
                  {t("dashboard.fundShort", {
                    amount: new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(
                      deficit / scale,
                    ),
                    currency: item.subscription.currency,
                  })}
                </p>
              )}
            </div>
            {!compact && (
              <div className="order-3 col-span-2 grid min-w-0 grid-cols-[5.5rem_minmax(0,1fr)] items-end gap-3 rounded-md bg-muted/30 px-2 py-1.5 sm:order-0 sm:col-span-1 sm:grid-cols-[5.5rem_minmax(7.75rem,1fr)] sm:bg-transparent sm:p-0">
                <div className={cn("text-left", !compact && "sm:text-right")}>
                  <p className="text-[11px] text-muted-foreground">{t("calendar.nextBilling")}</p>
                  <p className="mt-0.5 whitespace-nowrap text-sm font-medium tabular-nums text-foreground">
                    {formatDateOnlyMonthDay(item.subscription.nextBillingDate, locale)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-muted-foreground">{t("subscription.field.price")}</p>
                  <p className="mt-0.5 whitespace-nowrap text-sm font-semibold tabular-nums text-foreground">
                    {formatCurrency(item.subscription.price, item.subscription.currency)}
                  </p>
                </div>
              </div>
            )}
            <div className="flex w-24 shrink-0 flex-col items-end gap-1.5">
              <span
                className={cn(
                  "whitespace-nowrap text-xs font-semibold tabular-nums",
                  item.daysUntil < 0
                    ? "text-destructive"
                    : item.daysUntil <= 7
                      ? "text-warning"
                      : "text-muted-foreground",
                )}
              >
                {item.daysUntil < 0
                  ? t("subscription.card.expiredDays", {
                      days: Math.abs(item.daysUntil),
                    })
                  : item.daysUntil === 0
                    ? t("upcoming.todayShort")
                    : t("upcoming.daysShort", { days: item.daysUntil })}
              </span>
              {onRenew && isManualRenewEligible(item.subscription) ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11 w-full shrink-0 gap-1.5 px-2"
                  onClick={() => onRenew(item.subscription.id)}
                >
                  <RotateCw className="h-4 w-4" />
                  <span>{t("subscription.renew")}</span>
                </Button>
              ) : item.subscription.autoRenew ? (
                <span
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-muted-foreground"
                  title={t("subscription.autoRenewHelp")}
                >
                  <CalendarClock className="h-4 w-4" aria-hidden="true" />
                  <span>{t("subscription.autoRenew")}</span>
                </span>
              ) : (
                <CalendarClock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
