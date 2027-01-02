/**
 * 仪表盘首页（/）。
 *
 * 续费提醒与手动续费入口：
 * - 财务摘要：月均支出/合租月收入/合租月净利润
 * - 需要处理的订阅续费
 * - 需要处理的车友续费与收费
 *
 */

import type { SubscriptionCollectionItem } from "@/types/subscription";
import type { SharingAccount } from "@renewlet/shared/schemas/sharing";
import { useDashboardFunding } from "@/components/dashboard/funding";
import { Header } from "@/components/header";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { StatCard } from "@/components/ui/stat-card";
import { UpcomingRenewals } from "@/components/upcoming-renewals";
import { SharingUpcomingRenewals } from "@/components/sharing-upcoming-renewals";
import { DashboardPageSkeleton } from "@/components/loading-skeleton";
import { QueryErrorState } from "@/components/query-error-state";
import {
  CreditCard,
  CircleDollarSign,
  ReceiptText,
  CalendarClock,
  Clock,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useReportExchangeRates } from "@/hooks/use-report-exchange-rates";
import {
  useSubscriptionAnalytics,
  useSubscriptionFacets,
} from "@/hooks/use-subscriptions";
import { useSettings } from "@/hooks/use-settings";
import { useDashboardStats } from "@/modules/subscriptions/application/use-dashboard-stats";
import { useSubscriptionCrud } from "@/modules/subscriptions/application/use-subscription-crud";
import { useI18n } from "@/i18n/I18nProvider";
import { DEFAULT_NOTIFICATION_REMINDER_DAYS } from "@/types/subscription";
import { useZonedToday } from "@/hooks/use-zoned-today";
import { formatCompactCurrencyAmount } from "@/lib/currency";
import { useRouteReady } from "@/components/route-progress";
import {
  useSharingAccountDetails,
  useSharingAccounts,
} from "@/hooks/use-sharing";
import {
  sharingMonthlyRevenue,
  sharingUpcomingSeatRenewals,
} from "@/lib/sharing-financials";
import { buildUpcomingReminderItems } from "@/modules/subscriptions/domain/upcoming-reminders";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { PlatformOccupancy, OperationsPanel } from "@/components/dashboard/operations-panels";
import { buildOperationsOverview } from "@/modules/subscriptions/domain/operations-overview";
import Link from "@/components/router-link";
import { DeferredRenewSubscriptionDialog } from "@/components/renew-subscription-dialog-loader";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
const SharingAccountDetailDialog = lazy(() =>
  import("@/components/sharing-account-detail-dialog").then((module) => ({
    default: module.SharingAccountDetailDialog,
  })),
);

function DashboardClock({ timeZone }: { timeZone: string }) {
  const [now, setNow] = useState(() => new Date());
  const formatter = useMemo(
    () =>
      new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hourCycle: "h23",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
    [timeZone],
  );
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return (
    <time
      dateTime={now.toISOString()}
      title={timeZone}
      className="dashboard-period inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-lg font-semibold tabular-nums"
    >
      <Clock className="size-4 text-primary" aria-hidden="true" />
      {formatter.format(now)}
    </time>
  );
}

const EMPTY_SUBSCRIPTIONS: SubscriptionCollectionItem[] = [];
const EMPTY_ACCOUNTS: SharingAccount[] = [];

/** 仪表盘页面组件。 */
export default function Index() {
  const days = 7;
  const [subscriptionRenewalsOpen, setSubscriptionRenewalsOpen] =
    useState(false);
  const [renewalScope, setRenewalScope] = useState<"all" | "today" | "overdue">(
    "all",
  );
  const openSubscriptionRenewals = (
    scope: "all" | "today" | "overdue" = "all",
  ) => {
    setRenewalScope(scope);
    setSubscriptionRenewalsOpen(true);
  };
  const [memberRenewalsOpen, setMemberRenewalsOpen] = useState(false);
  const [selected, setSelected] = useState<
    import("@/lib/sharing-financials").SharingUpcomingSeatRenewal | null
  >(null);
  const subscriptionsQuery = useSubscriptionAnalytics();
  const subscriptions = subscriptionsQuery.data ?? EMPTY_SUBSCRIPTIONS;
  const facetsQuery = useSubscriptionFacets();
  const settingsQuery = useSettings();
  const sharingQuery = useSharingAccounts();
  useRouteReady(
    subscriptionsQuery.isPending ||
      settingsQuery.isPending ||
      sharingQuery.isPending,
  );
  const settings = settingsQuery.data;
  const { t, locale } = useI18n();
  const exchangeRateProvider = settings?.exchangeRateProvider;
  const { convert, loading: ratesLoading } =
    useReportExchangeRates(exchangeRateProvider);
  const defaultCurrency = settings?.defaultCurrency ?? "CNY";
  const sharingAccounts = sharingQuery.data?.accounts ?? EMPTY_ACCOUNTS;
  const sharingDetailQueries = useSharingAccountDetails(
    sharingAccounts.map((account) => account.id),
  );
  const sharingIncome = sharingAccounts.reduce(
    (total, account) =>
      total + sharingMonthlyRevenue(account, defaultCurrency, convert),
    0,
  );
  const timeZone = settings?.timezone ?? "UTC";
  const inheritedReminderDays =
    settings?.notificationReminderDays ?? DEFAULT_NOTIFICATION_REMINDER_DAYS;
  const availableTags = facetsQuery.data?.tags ?? [];
  // 页面级 today 是 Dashboard 全部日期派生的单一时钟，账号午夜到达时卡片、统计和提醒一起刷新。
  const today = useZonedToday(timeZone);
  const { totalMonthly, totalDaily } = useDashboardStats(
    subscriptions,
    defaultCurrency,
    convert,
    today,
    inheritedReminderDays,
  );
  const forecast = useDashboardFunding(subscriptions, today, days);
  const subscriptionCrud = useSubscriptionCrud(subscriptions);
  const { handleAddSubscription, handleRenewSubscription } = subscriptionCrud;
  const sharingRenewals = sharingUpcomingSeatRenewals(
    sharingDetailQueries.flatMap((query) => (query.data ? [query.data] : [])),
    today,
    days,
    true,
  );
  const sharingRenewalsPending = sharingDetailQueries.some(
    (query) => query.isPending,
  );
  const subscriptionRenewals = buildUpcomingReminderItems({
    subscriptions,
    today,
    notificationReminderDays: days,
    includeExpired: true,
    ignoreSubscriptionReminder: true,
  });
  const detailsIncomplete = sharingDetailQueries.some((query) => query.isError);
  const overview = useMemo(
    () =>
      buildOperationsOverview(
        sharingAccounts,
        subscriptions,
        defaultCurrency,
        convert,
        today,
      ),
    [sharingAccounts, subscriptions, defaultCurrency, convert, today],
  );
  const netIncome = sharingIncome - totalMonthly;
  const formatAmount = (value: number) =>
    formatCompactCurrencyAmount(value, defaultCurrency, locale);

  // 只有页面主数据还没有首屏结果时才展示骨架屏。
  // 汇率刷新期间保留已有内容，并在统计卡片副标题里提示加载状态，避免整页闪回 loading。
  if (
    subscriptionsQuery.isPending ||
    settingsQuery.isPending ||
    sharingQuery.isPending
  ) {
    return (
      <div className="app-page bg-background">
        <Header
          onAddSubscription={handleAddSubscription}
          availableTags={availableTags}
        />
        <main className="app-main mx-auto max-w-[120rem]">
          <DashboardPageSkeleton withPageShell={false} />
        </main>
      </div>
    );
  }

  if (subscriptionsQuery.error || sharingQuery.error) {
    return (
      <div className="app-page bg-background">
        <Header
          onAddSubscription={handleAddSubscription}
          availableTags={availableTags}
        />
        <main className="app-main mx-auto max-w-[120rem]">
          <QueryErrorState
            error={subscriptionsQuery.error ?? sharingQuery.error}
            onRetry={() => {
              void subscriptionsQuery.refetch();
              void sharingQuery.refetch();
            }}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="app-page bg-background">
      <Header
        onAddSubscription={handleAddSubscription}
        availableTags={availableTags}
      />

      <main
        className="app-main mx-auto max-w-[120rem]"
        data-testid="operations-dashboard"
      >
        <WorkspacePageHeading
          title={t("nav.dashboard")}
          description={t("dashboard.overviewHint")}
          actions={<DashboardClock timeZone={timeZone} />}
        />
        {detailsIncomplete && (
          <p className="mt-3 text-sm text-destructive" role="status">
            {t("dashboard.detailsIncomplete")}
          </p>
        )}

        <div
          className="workspace-summary mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4"
          data-testid="dashboard-stat-grid"
        >
          <StatCard
            data-testid="dashboard-stat-sharing-income"
            title={t("dashboard.averageIncome")}
            value={formatAmount(sharingIncome)}
            icon={<CircleDollarSign />}
            variant="primary"
            density="dashboard"
          />
          <StatCard
            data-testid="dashboard-stat-monthly-spend"
            title={t("dashboard.monthlySpend")}
            value={formatAmount(totalMonthly)}
            subtitle={t("dashboard.monthlySpendSubtitle", {
              amount: formatAmount(totalDaily),
              rates: ratesLoading
                ? t("dashboard.ratesLoading")
                : t("dashboard.realTimeRates", { currency: defaultCurrency }),
            })}
            icon={<CreditCard />}
            density="dashboard"
          />
          <StatCard
            data-testid="dashboard-stat-sharing-profit"
            title={t("dashboard.averageNetIncome")}
            value={formatAmount(netIncome)}
            icon={<ReceiptText />}
            variant={netIncome >= 0 ? "primary" : "warning"}
            density="dashboard"
          />
          <Link
            href="/sharing?status=available"
            className="min-w-0 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <StatCard
              data-testid="dashboard-stat-vacancies"
              title={t("dashboard.vacancies")}
              value={overview.vacancies}
              subtitle={t("dashboard.capacity", {
                used: overview.occupied,
                total: overview.capacity,
              })}
              icon={<UsersRound />}
              density="dashboard"
            />
          </Link>
        </div>
        <div className="mb-5 shrink-0">
          <OperationsPanel
            todayCount={
              subscriptionRenewals.filter((item) => item.daysUntil === 0).length
            }
            upcomingCount={subscriptionRenewals.length}
            overdueCount={
              subscriptionRenewals.filter((item) => item.daysUntil < 0).length
            }
            memberCount={sharingRenewals.length}
            onSubscriptions={openSubscriptionRenewals}
            onMembers={() => setMemberRenewalsOpen(true)}
          />
        </div>
        <div
          data-testid="dashboard-renewal-workspace"
          className="grid min-h-0 min-w-0 gap-4 text-card-foreground lg:grid-cols-2 lg:items-start"
        >
          <div className="contents lg:grid lg:min-w-0 lg:gap-4">
          <section
            className="dashboard-renewal-panel flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card"
            id="dashboard-subscription-renewals"
          >
            <div className="dashboard-renewal-heading flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/30 px-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <CalendarClock
                  className="h-4 w-4 text-muted-foreground"
                  aria-hidden="true"
                />
                {t("dashboard.subscriptionRenewals")}
              </h2>
              <Button
                variant="ghost"
                size="sm"
                className="h-11 px-2 text-xs text-muted-foreground"
                onClick={() => openSubscriptionRenewals()}
              >
                {t("dashboard.viewAll", { count: subscriptionRenewals.length })}
              </Button>
            </div>
            <div className="flex flex-1 flex-col px-4">
              {(forecast.failed || forecast.shortCount > 0) && (
                <Link
                  href={forecast.failed ? "/funds" : "/funds?period=week&filter=short"}
                  className="flex min-h-11 items-center border-b text-sm font-medium text-destructive hover:underline"
                >
                  {forecast.failed
                    ? t("dashboard.fundError")
                    : t("dashboard.fundTask", {
                        count: forecast.shortCount,
                      })}{" "}
                  →
                </Link>
              )}
              <UpcomingRenewals
                deficits={forecast.failed ? undefined : forecast.deficits}
                subscriptions={subscriptions}
                today={today}
                notificationReminderDays={inheritedReminderDays}
                includeExpired
                windowDays={days}
                limit={5}
                onRenew={handleRenewSubscription}
                density="compact"
              />
            </div>
          </section>
            {overview.platforms.length > 0 && subscriptionRenewals.length < 3 && (
              <PlatformOccupancy platforms={overview.platforms} />
            )}
          </div>
          <section
            id="dashboard-member-renewals"
            className="dashboard-renewal-panel flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card"
          >
            <div className="dashboard-renewal-heading flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/30 px-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <UsersRound
                  className="h-4 w-4 text-muted-foreground"
                  aria-hidden="true"
                />
                {t("dashboard.memberRenewals")}
              </h2>
              <Button
                variant="ghost"
                size="sm"
                className="h-11 px-2 text-xs text-muted-foreground"
                onClick={() => setMemberRenewalsOpen(true)}
              >
                {t("dashboard.viewAll", { count: sharingRenewals.length })}
              </Button>
            </div>
            <div className="flex flex-1 flex-col px-4">
              <SharingUpcomingRenewals
                items={sharingRenewals}
                pending={sharingRenewalsPending}
                limit={5}
                showFooter={false}
                density="compact"
                onRenew={setSelected}
              />
            </div>
          </section>
        </div>
      </main>

      <Dialog
        open={subscriptionRenewalsOpen}
        onOpenChange={setSubscriptionRenewalsOpen}
      >
        <DialogContent
          className="max-w-2xl bg-card"
          closeLabel={t("common.close")}
        >
          <DialogHeader>
            <DialogTitle>
              {t(
                renewalScope === "today"
                  ? "dashboard.dueToday"
                  : renewalScope === "overdue"
                    ? "dashboard.overdue"
                    : "dashboard.subscriptionRenewals",
              )}
            </DialogTitle>
            <DialogDescription>
              {t("dashboard.subscriptionRenewalDialogDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60dvh] overflow-y-auto px-1 pb-2 pt-2 scrollbar-gutter-stable sm:pr-4">
            <UpcomingRenewals
              deficits={forecast.failed ? undefined : forecast.deficits}
              subscriptions={subscriptions}
              today={today}
              notificationReminderDays={inheritedReminderDays}
              includeExpired
              scope={renewalScope}
              windowDays={days}
              limit={subscriptions.length}
              onRenew={(id) => {
                setSubscriptionRenewalsOpen(false);
                handleRenewSubscription(id);
              }}
            />
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={memberRenewalsOpen} onOpenChange={setMemberRenewalsOpen}>
        <DialogContent
          className="max-w-2xl bg-card"
          closeLabel={t("common.close")}
        >
          <DialogHeader>
            <DialogTitle>{t("dashboard.memberRenewalDialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("dashboard.memberRenewalDialogDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60dvh] overflow-y-auto pr-1">
            <SharingUpcomingRenewals
              items={sharingRenewals}
              pending={sharingRenewalsPending}
              limit={sharingRenewals.length}
              showFooter={false}
              onRenew={(item) => {
                setMemberRenewalsOpen(false);
                setSelected(item);
              }}
            />
          </div>
        </DialogContent>
      </Dialog>

      {selected ? (
        <Suspense fallback={null}>
          <SharingAccountDetailDialog
            account={selected.account}
            initialAction={selected.seat}
            startRenew
            mode="seats"
            open
            onOpenChange={(open) => !open && setSelected(null)}
          />
        </Suspense>
      ) : null}

      <DeferredRenewSubscriptionDialog
        subscription={subscriptionCrud.renewingSubscription}
        loadingPreview={subscriptionCrud.renewingCollectionItem}
        open={subscriptionCrud.renewDialogOpen}
        today={today}
        submitting={subscriptionCrud.renewSubmitting}
        error={
          subscriptionCrud.renewError instanceof Error
            ? subscriptionCrud.renewError.message
            : null
        }
        restoreFocusRef={subscriptionCrud.renewRestoreFocusRef}
        onOpenChange={subscriptionCrud.handleRenewDialogOpenChange}
        onSubmit={subscriptionCrud.handleSubmitRenewSubscription}
        loading={subscriptionCrud.renewDetailPending}
      />
    </div>
  );
}
