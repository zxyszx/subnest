/**
 * 仪表盘首页（/）。
 *
 * 经营总览与手动续费入口：
 * - 财务摘要：月均支出/合租月收入/合租月净利润
 * - 需要处理的订阅续费
 * - 需要处理的车友续费与收费
 *
 */

import type { SubscriptionCollectionItem } from "@/types/subscription";
import type { SharingAccount } from "@renewlet/shared/schemas/sharing";
import {
  Switcher,
  memberRows,
  Members,
  Accounts,
  SubscriptionInsights,
  Timeline,
  Distribution,
} from "@/components/dashboard/insights";
import { FundingPanel, useDashboardFunding } from "@/components/dashboard/funding";
import { Header } from "@/components/header";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { StatCard } from "@/components/ui/stat-card";
import { UpcomingRenewals } from "@/components/upcoming-renewals";
import { SharingUpcomingRenewals } from "@/components/sharing-upcoming-renewals";
import { DashboardPageSkeleton } from "@/components/loading-skeleton";
import { QueryErrorState } from "@/components/query-error-state";
import { CreditCard, CircleDollarSign, ReceiptText, CalendarClock, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useReportExchangeRates } from "@/hooks/use-report-exchange-rates";
import { useSubscriptionAnalytics, useSubscriptionFacets } from "@/hooks/use-subscriptions";
import { useSettings } from "@/hooks/use-settings";
import { useDashboardStats } from "@/modules/subscriptions/application/use-dashboard-stats";
import { useSubscriptionCrud } from "@/modules/subscriptions/application/use-subscription-crud";
import { useI18n } from "@/i18n/I18nProvider";
import { DEFAULT_NOTIFICATION_REMINDER_DAYS } from "@/types/subscription";
import { useZonedToday } from "@/hooks/use-zoned-today";
import { formatCompactCurrencyAmount } from "@/lib/currency";
import { useRouteReady } from "@/components/route-progress";
import { useSharingAccountDetails, useSharingAccounts } from "@/hooks/use-sharing";
import { sharingMonthlyRevenue, sharingUpcomingSeatRenewals } from "@/lib/sharing-financials";
import { buildUpcomingReminderItems } from "@/modules/subscriptions/domain/upcoming-reminders";
import { lazy, Suspense, useMemo, useState } from "react";
import { OperationsPanel } from "@/components/dashboard/operations-panels";
import { buildOperationsOverview } from "@/modules/subscriptions/domain/operations-overview";
import Link from "@/components/router-link";
import { DeferredRenewSubscriptionDialog } from "@/components/renew-subscription-dialog-loader";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
const Ledger = lazy(() =>
  import("@/components/sharing-ledger-dialog").then((m) => ({ default: m.SharingLedgerDialog })),
);
const SharingAccountDetailDialog = lazy(() =>
  import("@/components/sharing-account-detail-dialog").then((module) => ({
    default: module.SharingAccountDetailDialog,
  })),
);

const EMPTY_SUBSCRIPTIONS: SubscriptionCollectionItem[] = [];
const EMPTY_ACCOUNTS: SharingAccount[] = [];

/** 仪表盘页面组件。 */
export default function Index() {
  const [tab, setTab] = useState(0);
  const [initialUnpaid, setInitialUnpaid] = useState(false);
  const [range, setRange] = useState(1);
  const days = [0, 7, 30][range] ?? 7;
  const [direct, setDirect] = useState<{
    row: ReturnType<typeof memberRows>[number];
    action: "edit" | "renew" | "ledger";
  } | null>(null);
  const [subscriptionRenewalsOpen, setSubscriptionRenewalsOpen] = useState(false);
  const [renewalScope, setRenewalScope] = useState<"all" | "today" | "overdue">("all");
  const openSubscriptionRenewals = (scope: "all" | "today" | "overdue" = "all") => {
    setRenewalScope(scope);
    setSubscriptionRenewalsOpen(true);
  };
  const [memberRenewalsOpen, setMemberRenewalsOpen] = useState(false);
  const [selectedSharingAccount, setSelectedSharingAccount] = useState<SharingAccount | null>(null);
  const subscriptionsQuery = useSubscriptionAnalytics();
  const subscriptions = subscriptionsQuery.data ?? EMPTY_SUBSCRIPTIONS;
  const facetsQuery = useSubscriptionFacets();
  const settingsQuery = useSettings();
  const sharingQuery = useSharingAccounts();
  useRouteReady(subscriptionsQuery.isPending || settingsQuery.isPending || sharingQuery.isPending);
  const settings = settingsQuery.data;
  const { t, locale, formatDateTime } = useI18n();
  const exchangeRateProvider = settings?.exchangeRateProvider;
  const { convert, loading: ratesLoading } = useReportExchangeRates(exchangeRateProvider);
  const defaultCurrency = settings?.defaultCurrency ?? "CNY";
  const sharingAccounts = sharingQuery.data?.accounts ?? EMPTY_ACCOUNTS;
  const sharingDetailQueries = useSharingAccountDetails(sharingAccounts.map((account) => account.id));
  const sharingIncome = sharingAccounts.reduce(
    (total, account) => total + sharingMonthlyRevenue(account, defaultCurrency, convert),
    0,
  );
  const timeZone = settings?.timezone ?? "UTC";
  const inheritedReminderDays = settings?.notificationReminderDays ?? DEFAULT_NOTIFICATION_REMINDER_DAYS;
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
  const members = memberRows(
    sharingDetailQueries.flatMap((q) => (q.data ? [q.data] : [])),
    today,
  );
  const sharingRenewals = sharingUpcomingSeatRenewals(
    sharingDetailQueries.flatMap((query) => (query.data ? [query.data] : [])),
    today,
    days,
    true,
  );
  const sharingRenewalsPending = sharingDetailQueries.some((query) => query.isPending);
  const subscriptionRenewals = buildUpcomingReminderItems({
    subscriptions,
    today,
    notificationReminderDays: days,
    includeExpired: true,
    ignoreSubscriptionReminder: true,
  });
  const detailsIncomplete = sharingDetailQueries.some((query) => query.isError);
  const overview = useMemo(
    () => buildOperationsOverview(sharingAccounts, subscriptions, defaultCurrency, convert, today),
    [sharingAccounts, subscriptions, defaultCurrency, convert, today],
  );
  const netIncome = sharingIncome - totalMonthly;
  const formatAmount = (value: number) => formatCompactCurrencyAmount(value, defaultCurrency, locale);

  // 只有页面主数据还没有首屏结果时才展示骨架屏。
  // 汇率刷新期间保留已有内容，并在统计卡片副标题里提示加载状态，避免整页闪回 loading。
  if (subscriptionsQuery.isPending || settingsQuery.isPending || sharingQuery.isPending) {
    return (
      <div className="app-page bg-background">
        <Header onAddSubscription={handleAddSubscription} availableTags={availableTags} />
        <main className="app-main mx-auto max-w-[120rem]">
          <DashboardPageSkeleton withPageShell={false} />
        </main>
      </div>
    );
  }

  if (subscriptionsQuery.error || sharingQuery.error) {
    return (
      <div className="app-page bg-background">
        <Header onAddSubscription={handleAddSubscription} availableTags={availableTags} />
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
      <Header onAddSubscription={handleAddSubscription} availableTags={availableTags} />

      <main className="app-main mx-auto max-w-[120rem]" data-testid="operations-dashboard">
        <WorkspacePageHeading
          title={t("dashboard.overview")}
          description={t("dashboard.overviewHint")}
          actions={
            <span className="dashboard-period flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm text-muted-foreground">
              <CalendarClock className="h-4 w-4" />
              {formatDateTime(new Date(today + "T12:00:00"), {
                year: "numeric",
                month: "long",
                day: "numeric",
                weekday: "short",
              })}
            </span>
          }
        />
        <div className="mb-5 flex flex-wrap justify-between gap-3">
          <Switcher
            labels={[
              t("dashboard.homeTab"),
              t("dashboard.peopleTab") + " " + (sharingRenewalsPending ? "…" : members.length),
              t("dashboard.subTab") + " " + subscriptions.length,
              t("dashboard.fundTab") +
                " " +
                (forecast.pending || forecast.failed ? "—" : forecast.rows.length),
            ]}
            value={tab}
            onChange={(n) => {
              setInitialUnpaid(false);
              setTab(n);
            }}
          />
          <Switcher
            labels={[
              t("dashboard.now"),
              t("dashboard.dayWindow", { count: 7 }),
              t("dashboard.dayWindow", { count: 30 }),
            ]}
            value={range}
            onChange={setRange}
          />
        </div>
        {detailsIncomplete && (
          <p className="mt-3 text-sm text-destructive" role="status">
            {t("dashboard.detailsIncomplete")}
          </p>
        )}

        {tab === 1 ? (
          <div className="grid gap-4">
            {sharingRenewalsPending ? (
              <p>{t("common.loading")}</p>
            ) : (
              <Members
                today={today}
                initialUnpaid={initialUnpaid}
                rows={members}
                days={days}
                open={(row, action) => setDirect({ row, action })}
              />
            )}
          </div>
        ) : tab === 2 ? (
          <div className="grid gap-4">
            <SubscriptionInsights
              subscriptions={subscriptions}
              days={days}
              today={today}
              forecast={forecast}
              currency={defaultCurrency}
              convert={convert}
              renew={handleRenewSubscription}
            />
          </div>
        ) : tab === 3 ? (
          <div className="grid gap-4">
            <Accounts forecast={forecast} />
          </div>
        ) : (
          <>
            <div className="mb-5 shrink-0">
              <OperationsPanel
                fundingCount={forecast.pending || forecast.failed ? undefined : forecast.short.length}
                todayCount={subscriptionRenewals.filter((item) => item.daysUntil === 0).length}
                upcomingCount={subscriptionRenewals.length}
                overdueCount={subscriptionRenewals.filter((item) => item.daysUntil < 0).length}
                memberCount={sharingRenewals.length}
                onSubscriptions={openSubscriptionRenewals}
                onMembers={() => setMemberRenewalsOpen(true)}
              />
            </div>
            <div
              data-testid="dashboard-renewal-workspace"
              className="grid min-h-0 min-w-0 gap-4 text-card-foreground lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-start"
            >
              <section
                className="dashboard-renewal-panel flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card"
                id="dashboard-subscription-renewals"
              >
                <div className="dashboard-renewal-heading flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/30 px-4">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <CalendarClock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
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
              <div className="grid min-w-0 gap-4">
                <FundingPanel forecast={forecast} />
                <section
                  id="dashboard-member-renewals"
                  className="dashboard-renewal-panel flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card"
                >
                  <div className="dashboard-renewal-heading flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/30 px-4">
                    <h2 className="flex items-center gap-2 text-sm font-semibold">
                      <UsersRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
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
                      emptyText={t("dashboard.noPeople")}
                      items={sharingRenewals}
                      pending={sharingRenewalsPending}
                      limit={5}
                      showFooter={false}
                      density="compact"
                      onManageAccount={setSelectedSharingAccount}
                    />
                  </div>
                </section>
                {members.some((m) => m.unpaid) && (
                  <button
                    type="button"
                    className="flex min-h-14 cursor-pointer items-center justify-between rounded-xl border bg-card px-4 text-sm font-medium hover:bg-muted"
                    onClick={() => {
                      setInitialUnpaid(true);
                      setTab(1);
                    }}
                  >
                    <span className="inline-flex items-center gap-2">
                      <ReceiptText className="size-4" />
                      {t("dashboard.dueBills")}
                    </span>
                    <strong className="text-primary">{members.filter((m) => m.unpaid).length} →</strong>
                  </button>
                )}
              </div>
            </div>
            <div
              className="workspace-summary mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4"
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
            <div className="mt-5 grid gap-4">
              {!forecast.pending && !forecast.failed && <Timeline rows={forecast.rows} />}
              <div className="grid gap-4 lg:grid-cols-2">
                <Distribution
                  title={t("dashboard.sharedCosts") + " · " + defaultCurrency}
                  pairs={overview.platforms.map((p) => [p.name, p.cost])}
                  format={formatAmount}
                />
                <Distribution
                  title={t("dashboard.incomeRanks") + " · " + defaultCurrency}
                  pairs={overview.platforms.map((p) => [p.name, p.revenue])}
                  format={formatAmount}
                />
              </div>
            </div>
          </>
        )}
      </main>

      {direct && (
        <Suspense fallback={null}>
          {direct.action === "ledger" ? (
            <Ledger
              account={direct.row.account}
              initialBillId={direct.row.seat.currentReceivable?.id}
              seats={[direct.row.seat]}
              onClose={() => setDirect(null)}
            />
          ) : (
            <SharingAccountDetailDialog
              account={direct.row.account}
              initialAction={direct.row.seat}
              startRenew={direct.action === "renew"}
              mode="seats"
              open
              onOpenChange={(v) => {
                if (!v) setDirect(null);
              }}
            />
          )}
        </Suspense>
      )}
      <Dialog open={subscriptionRenewalsOpen} onOpenChange={setSubscriptionRenewalsOpen}>
        <DialogContent className="max-w-2xl bg-card" closeLabel={t("common.close")}>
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
            <DialogDescription>{t("dashboard.subscriptionRenewalDialogDescription")}</DialogDescription>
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
        <DialogContent className="max-w-2xl bg-card" closeLabel={t("common.close")}>
          <DialogHeader>
            <DialogTitle>
              {days === 7 ? t("dashboard.memberRenewalDialogTitle") : t("dashboard.memberRenewals")}
            </DialogTitle>
            <DialogDescription>{t("dashboard.memberRenewalDialogDescription")}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60dvh] overflow-y-auto pr-1">
            <SharingUpcomingRenewals
              emptyText={t("dashboard.noPeople")}
              items={sharingRenewals}
              pending={sharingRenewalsPending}
              limit={sharingRenewals.length}
              showFooter={false}
              onManageAccount={(account) => {
                setMemberRenewalsOpen(false);
                setSelectedSharingAccount(account);
              }}
            />
          </div>
        </DialogContent>
      </Dialog>

      {selectedSharingAccount ? (
        <Suspense fallback={null}>
          <SharingAccountDetailDialog
            account={selectedSharingAccount}
            mode="seats"
            open
            onOpenChange={(open) => !open && setSelectedSharingAccount(null)}
          />
        </Suspense>
      ) : null}

      <DeferredRenewSubscriptionDialog
        subscription={subscriptionCrud.renewingSubscription}
        loadingPreview={subscriptionCrud.renewingCollectionItem}
        open={subscriptionCrud.renewDialogOpen}
        today={today}
        submitting={subscriptionCrud.renewSubmitting}
        error={subscriptionCrud.renewError instanceof Error ? subscriptionCrud.renewError.message : null}
        restoreFocusRef={subscriptionCrud.renewRestoreFocusRef}
        onOpenChange={subscriptionCrud.handleRenewDialogOpenChange}
        onSubmit={subscriptionCrud.handleSubmitRenewSubscription}
        loading={subscriptionCrud.renewDetailPending}
      />
    </div>
  );
}
