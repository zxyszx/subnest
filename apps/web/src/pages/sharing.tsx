import { lazy, Suspense, useState } from "react";
import { useSearchParams } from "@/lib/router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpDown, CalendarClock, ListFilter, LayoutGrid, List, Search, Plus, UsersRound } from "lucide-react";

import { SharingAccountCard } from "@/components/sharing-account-card";
import { Header } from "@/components/header";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { sharingSeatExpiryTone, type SharingSeatTone } from "@/components/sharing-seat-occupancy";
import { toast } from "@/components/ui/sonner";
import { EditSubscriptionDialog } from "@/components/edit-subscription-dialog";
import { SubscriptionLogo } from "@/components/subscription-logo";
import Link from "@/components/router-link";
import { useRouteReady } from "@/components/route-progress";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { sharingQueryKeys, useSharingAccountDetails, useSharingAccounts } from "@/hooks/use-sharing";
import { useSubscriptionDetail, useUpdateSubscription } from "@/hooks/use-subscriptions";
import { useExchangeRates } from "@/hooks/use-exchange-rates";
import { useSettingsEnvelope } from "@/hooks/use-settings";
import { useZonedToday } from "@/hooks/use-zoned-today";
import { useCustomConfigState } from "@/contexts/CustomConfigContext";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/utils";
import { daysBetweenDateOnly } from "@/lib/time/date-only";
import { sharingAccountMatchesExpiry, sharingSubscriptionExpiryDays, sharingMonthlyProfit, sharingMonthlyRevenue, sharingNearestSeatExpiry, sharingUpcomingSeatRenewals, sortSharingAccountsByNearestSeatExpiry } from "@/lib/sharing-financials";
import { sharingAccountHasVacancy, sharingSeatDisplayState, type SharingSeatDisplayState } from "@/lib/sharing-seat-state";
import { subscriptionPlatformName, UNBOUND_PLATFORM_VALUE } from "@/lib/subscription-platform";
import { sharingService } from "@/services/sharing-service";
import type { SharingAccount, SharingSeat } from "@renewlet/shared/schemas/sharing";
const TenantEditor = lazy(() => import("@/components/sharing-account-detail-dialog").then(module => ({ default: module.SharingSeatDialog })));
const SharingAccountDetailDialog = lazy(() => import("@/components/sharing-account-detail-dialog").then((module) => ({
  default: module.SharingAccountDetailDialog,
})));


type SharingFilter = "all" | "active" | "expired" | "paused" | "available" | "full" | "expiring" | "overdue" | "outstanding";
type SharingSortField = "expiry" | "latest" | "platform" | "account" | "vacancies" | "revenue" | "profit";

export default function Sharing() {
  const searchParams = useSearchParams();
  const { t, formatDateOnly } = useI18n();
  const { pending: customConfigPending } = useCustomConfigState();
  const accountsQuery = useSharingAccounts();
  const settingsQuery = useSettingsEnvelope();
  const defaultCurrency = settingsQuery.data?.settings.defaultCurrency ?? "CNY";
  const today = useZonedToday(settingsQuery.data?.settings.timezone ?? "UTC");
  const { convert } = useExchangeRates(settingsQuery.data?.settings.exchangeRateProvider);
  const [initialAction, setInitialAction] = useState<"ledger" | "move" | "links" | SharingSeat | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<SharingAccount | null>(null);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [picking, setPicking] = useState(false);
  const [tenant, setTenant] = useState<{ account: SharingAccount; seat: SharingSeat } | null>(null);
  const [editingSubscriptionId, setEditingSubscriptionId] = useState<string | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState<string | null>(() => {
    const platform = searchParams.get("platform");
    return platform === UNBOUND_PLATFORM_VALUE ? "" : platform;
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [accountFilter, setAccountFilter] = useState<SharingFilter>(() => {
    const status = searchParams.get("status");
    return status && ["active", "expired", "paused", "available", "full", "expiring", "overdue", "outstanding"].includes(status) ? status as SharingFilter : "all";
  });
  const [sortField, setSortField] = useState<SharingSortField>("expiry");
  const [renewalsOpen, setRenewalsOpen] = useState(false);
  const editingSubscriptionQuery = useSubscriptionDetail(editingSubscriptionId, Boolean(editingSubscriptionId));
  const updateSubscription = useUpdateSubscription();
  const queryClient = useQueryClient();
  useRouteReady();

  const accounts = accountsQuery.data?.accounts ?? [];
  const platformOptions = Array.from(accounts.reduce((platforms, account) => {
    const platformName = subscriptionPlatformName(account.subscription);
    const platform = platforms.get(platformName) ?? {
      name: platformName,
      logo: account.subscription.logo,
      accounts: [] as { id: string; accountNumber: number }[],
    };
    platform.accounts.push({ id: account.subscription.id, accountNumber: account.accountNumber });
    platforms.set(platformName, platform);
    return platforms;
  }, new Map<string, {
    name: string;
    logo: string | null;
    accounts: { id: string; accountNumber: number }[];
  }>()).values());
  const normalizedSearch = searchQuery.trim().toLocaleLowerCase();
  const platformAccounts = accounts
    .filter((account) => selectedPlatform === null || subscriptionPlatformName(account.subscription) === selectedPlatform)
    .sort((left, right) => left.accountNumber - right.accountNumber || left.name.localeCompare(right.name));
  const accountDetailQueries = useSharingAccountDetails(platformAccounts.map((account) => account.id));
  const accountDetails = new Map(platformAccounts.flatMap((account, index) => {
    const detail = accountDetailQueries[index]?.data;
    return detail ? [[account.id, detail] as const] : [];
  }));
  const searchedAccounts = platformAccounts.filter((account) => {
    if (!normalizedSearch) return true;
    if (/^\d+$/.test(normalizedSearch)) return String(account.accountNumber) === normalizedSearch;
    const platformName = subscriptionPlatformName(account.subscription).toLocaleLowerCase();
    const detail = accountDetails.get(account.id);
    return account.subscription.name.toLocaleLowerCase().includes(normalizedSearch)
      || platformName.includes(normalizedSearch)
      || account.loginAccount.toLocaleLowerCase().includes(normalizedSearch)
      || `${platformName}${account.accountNumber}`.includes(normalizedSearch.replaceAll(" ", ""))
      || Boolean(detail?.seats.some((seat) => seat.memberName?.toLocaleLowerCase().includes(normalizedSearch) || seat.contact?.toLocaleLowerCase().includes(normalizedSearch)));
  });
  function hasVacancy(account: SharingAccount) {
    const detail = accountDetails.get(account.id);
    return detail ? sharingAccountHasVacancy(detail.seats, today) : account.occupiedSeats < account.capacity;
  }
  const availableCount = searchedAccounts.filter(hasVacancy).length;
  const filteredAccounts = searchedAccounts.filter((account) => {
    if (accountFilter === "all") return true;
    const detail = accountDetails.get(account.id);
    if (accountFilter === "paused") return detail?.seats.some(seat => seat.status === "paused");
    if (accountFilter === "active" || accountFilter === "expired") {
      const expired = account.subscription.status === "expired" || (sharingSubscriptionExpiryDays(account, today) ?? 0) < 0;
      return accountFilter === "expired" ? expired : !expired;
    }
    if (accountFilter === "available") return hasVacancy(account);
    if (accountFilter === "full") return !hasVacancy(account);
    if (accountFilter === "outstanding") return Number(account.outstandingAmount) > 0;
    return sharingAccountMatchesExpiry(account, detail, today, accountFilter === "overdue" ? "overdue" : "expiring");
  });
  const visibleAccounts = sortField === "expiry" || sortField === "latest"
    ? sortSharingAccountsByNearestSeatExpiry(filteredAccounts, accountDetails, today, sortField === "expiry" ? "asc" : "desc")
    : [...filteredAccounts].sort((left, right) => {
        if (sortField === "platform") return subscriptionPlatformName(left.subscription).localeCompare(subscriptionPlatformName(right.subscription)) || left.accountNumber - right.accountNumber;
        const comparison = sortField === "account"
          ? left.accountNumber - right.accountNumber
          : sortField === "vacancies"
            ? (right.capacity - right.occupiedSeats) - (left.capacity - left.occupiedSeats)
            : sortField === "revenue"
              ? sharingMonthlyRevenue(left, defaultCurrency, convert) - sharingMonthlyRevenue(right, defaultCurrency, convert)
              : sharingMonthlyProfit(left, defaultCurrency, convert) - sharingMonthlyProfit(right, defaultCurrency, convert);
        return comparison || left.accountNumber - right.accountNumber;
      });
  const upcomingSeatRenewals = sharingUpcomingSeatRenewals(
    visibleAccounts.flatMap((account) => { const detail = accountDetails.get(account.id); return detail ? [detail] : []; }),
    today,
  );
  const renewalDetailsPending = accountDetailQueries.some((query) => query.isPending);
  const occupiedSeats = visibleAccounts.reduce((total, account) => total + account.occupiedSeats, 0);
  const capacity = visibleAccounts.reduce((total, account) => total + account.capacity, 0);
  const vacancies = picking ? visibleAccounts.flatMap(account =>
    accountDetails.get(account.id)?.seats.filter(seat => seat.status === "vacant" && !seat.memberName).map(seat => ({ account, seat })) ?? []
  ) : [];


  const saveFamilySharing = (changes: Parameters<typeof updateSubscription.mutate>[0]["changes"]) => {
    if (!editingSubscriptionId) return;
    updateSubscription.mutate(
      { id: editingSubscriptionId, changes },
      {
        onSuccess: async () => {
          await queryClient.invalidateQueries({ queryKey: sharingQueryKeys.all, refetchType: "active" });
          setEditingSubscriptionId(null);
        },
      },
    );
  };

  const seatTones = (account: SharingAccount): SharingSeatTone[] => {
    if (!accountDetails.has(account.id)) return Array.from({ length: account.capacity }, (_, index) => index < account.occupiedSeats ? "normal" : "vacant");
    const seatsByNumber = new Map(accountDetails.get(account.id)?.seats.map((seat) => [seat.seatNumber, seat]));
    return Array.from({ length: account.capacity }, (_, index) => {
      const seat = seatsByNumber.get(index + 1);
      if (!seat || !seat.memberName || seat.status === "vacant" || seat.status === "archived") return "vacant";
      if (!seat.expiresAt) return "normal";
      return sharingSeatExpiryTone(daysBetweenDateOnly(today, seat.expiresAt));
    });
  };

  const seatStates = (account: SharingAccount): SharingSeatDisplayState[] => {
    if (!accountDetails.has(account.id)) return Array.from({ length: account.capacity }, (_, index) => index < account.occupiedSeats ? "active" : "vacant");
    const seatsByNumber = new Map(accountDetails.get(account.id)?.seats.map((seat) => [seat.seatNumber, seat]));
    return Array.from({ length: account.capacity }, (_, index) => sharingSeatDisplayState(seatsByNumber.get(index + 1), today));
  };

  const sharingFilterControls = (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] gap-2 sm:w-56">
      <Select value={selectedPlatform === null ? "all" : "p:" + selectedPlatform}
        onValueChange={value => setSelectedPlatform(value === "all" ? null : value.slice(2))}>
        <SelectTrigger className="h-11 min-w-0 gap-0 px-1 text-xs sm:px-2 sm:text-sm md:h-10 [&>span]:truncate" aria-label={t("sharing.platformFilter")}><SelectValue /></SelectTrigger>
        <SelectContent mobileTitle={t("sharing.platformFilter")}>
          <SelectItem value="all">{t("sharing.allPlatforms")}</SelectItem>
          {platformOptions.map(platform => <SelectItem key={platform.name} value={"p:" + platform.name}>{platform.name}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={accountFilter} onValueChange={(value) => setAccountFilter(value as SharingFilter)}>
        <SelectTrigger aria-label={t("sharing.accountStatusFilter")} title={t("sharing.accountStatusFilter")}
          className={cn("size-11 justify-center p-0 md:size-10 [&>svg:last-child]:hidden", accountFilter !== "all" && "border-primary bg-primary/10 text-primary")}>
          <ListFilter className="size-4" /><span className="sr-only"><SelectValue /></span>
        </SelectTrigger>
        <SelectContent mobileTitle={t("sharing.accountStatusFilter")}>
          <SelectItem value="all">{t("sharing.allStatus")}</SelectItem>
          <SelectItem value="available">{t("sharing.hasVacancies")}</SelectItem>
          <SelectItem value="full">{t("sharing.accountFull")}</SelectItem>
          <SelectItem value="active">{t("status.active")}</SelectItem>
          <SelectItem value="expired">{t("expenseService.expired")}</SelectItem>
          <SelectItem value="paused">{t("status.paused")}</SelectItem>
          <SelectItem value="expiring">{t("sharing.expiringWithinSevenDays")}</SelectItem>
          <SelectItem value="overdue">{t("sharing.hasOverdue")}</SelectItem>
          <SelectItem value="outstanding">{t("sharing.hasOutstanding")}</SelectItem>
        </SelectContent>
      </Select>
      <Select value={sortField} onValueChange={(value) => setSortField(value as SharingSortField)}>
        <SelectTrigger aria-label={t("subscriptions.sort.label")} title={t("subscriptions.sort.label")}
          className={cn("size-11 justify-center p-0 md:size-10 [&>svg:last-child]:hidden", sortField !== "expiry" && "border-primary bg-primary/10 text-primary")}>
          <ArrowUpDown className="size-4" /><span className="sr-only"><SelectValue /></span>
        </SelectTrigger>
        <SelectContent mobileTitle={t("subscriptions.sort.label")}>
          <SelectItem value="expiry">{t("sharing.nearestExpiry")}</SelectItem>
          <SelectItem value="latest">{t("subscriptions.sort.renewalDesc")}</SelectItem>
          <SelectItem value="platform">{t("subscription.field.platformName")}</SelectItem>
          <SelectItem value="account">{t("sharing.accountNumberSort")}</SelectItem>
          <SelectItem value="vacancies">{t("sharing.vacantSeatsSort")}</SelectItem>
          <SelectItem value="revenue">{t("sharing.monthlyRevenue")}</SelectItem>
          <SelectItem value="profit">{t("sharing.monthlyProfit")}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <div className="app-page bg-background">
      <Header />
      <main className="app-main sharing-main mx-auto grid grid-cols-[minmax(0,76rem)] content-start justify-center gap-4 2xl:grid-cols-[minmax(0,94rem)]">
        <WorkspacePageHeading className="mb-0" title={t("sharing.title")} description={
          <span className="text-xs tabular-nums sm:text-sm">
            {t("sharing.accounts")} <strong>{visibleAccounts.length}</strong> · {t("sharing.occupiedSeats")} <strong>{occupiedSeats}/{capacity}</strong> · {t("sharing.availableSeats")} <strong>{capacity - occupiedSeats}</strong>
          </span>
        } />
        <div className="flex min-w-0 flex-wrap items-center gap-2 xl:gap-3" data-testid="sharing-actions">
          <div className="flex gap-1">
            {([["grid", LayoutGrid, "sharing.gridView"], ["list", List, "sharing.listView"]] as const).map(([mode, Icon, key]) =>
              <Button key={mode} type="button" size="icon" className="size-11 md:size-10" variant={view === mode ? "default" : "outline"}
                aria-label={t(key)} title={t(key)} aria-pressed={view === mode} onClick={() => setView(mode)}><Icon /></Button>)}
          </div>
          <label className="relative min-w-0 flex-[1_0_calc(100%-6.25rem)] sm:flex-1 sm:max-w-52 sm:min-w-36">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input type="search" aria-label={t("sharing.memberSearch")} value={searchQuery}
              placeholder={t("sharing.memberSearch")} onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => { if (e.key === "Escape" && !e.nativeEvent.isComposing) setSearchQuery(""); }}
              className="h-11 w-full min-w-0 rounded-md border border-input bg-background pl-9 pr-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10 md:text-sm" />
          </label>
          <Button type="button" className="h-11 grow sm:grow-0 md:h-10" onClick={() => setPicking(true)}><Plus />{t("sharing.addTenant")}</Button>
          <Button type="button" variant="outline" className="relative h-11 grow sm:grow-0 md:h-10" aria-label={t("sharing.openUpcomingRenewals")} title={t("sharing.upcomingRenewals")} onClick={() => setRenewalsOpen(true)}>
            <CalendarClock />{t("subscription.field.reminder")}
            {upcomingSeatRenewals.length > 0 && <span className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-red-600 px-1 text-xs leading-5 text-white">{upcomingSeatRenewals.length}</span>}
          </Button>
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:ml-auto sm:w-auto lg:gap-3" data-testid="desktop-sharing-toolbar">
            {sharingFilterControls}
            <div className="hidden gap-2 lg:flex">
              {(["available", "full"] as const).map(status => {
                const available = status === "available";
                const label = t(available ? "sharing.hasVacancies" : "sharing.accountFull");
                return <Button key={status} type="button" aria-pressed={accountFilter === status} aria-label={label}
                  className="h-10 gap-2 px-2 xl:px-3" variant={accountFilter === status ? "default" : "outline"}
                  onClick={() => setAccountFilter(accountFilter === status ? "all" : status)}>
                  <span className={cn("size-2 rounded-full", available ? "bg-emerald-500" : "bg-red-500")} />{label}
                  <span className="bg-current/10 px-1.5 tabular-nums">{available ? availableCount : searchedAccounts.length - availableCount}</span>
                </Button>;
              })}
            </div>
          </div>
        </div>
        <Dialog open={picking && !tenant} onOpenChange={setPicking}>
          <DialogContent className="max-w-lg bg-card" closeLabel={t("common.close")}>
            <DialogHeader><DialogTitle>{t("sharing.addTenant")}</DialogTitle><DialogDescription>{t("sharing.pickSeat")}</DialogDescription></DialogHeader>
            <div className="grid max-h-[60dvh] min-w-0 gap-2 overflow-y-auto">
              {vacancies.map(({ account, seat }) =>
                <Button key={seat.id} variant="outline" className="h-auto min-h-14 min-w-0 justify-between py-2 text-left" onClick={() => { setTenant({ account, seat }); }}>
                  <span className="min-w-0"><span className="block truncate">{subscriptionPlatformName(account.subscription)} #{account.accountNumber}</span>
                    <span className="block truncate text-xs text-muted-foreground">{account.loginAccount}</span></span>
                  <span className="shrink-0">{t("sharing.seatNumber")} #{seat.seatNumber}</span>
                </Button>)}
              {renewalDetailsPending && <p role="status">{t("common.loading")}</p>}
              {accountDetailQueries.some(q => q.isError) ? <p role="alert">{t("sharing.loadFailed")}</p> :
                !renewalDetailsPending && !vacancies.length && <p className="py-5 text-center text-muted-foreground">{t("sharing.noVacancies")}</p>}
            </div>
          </DialogContent>
        </Dialog>
        {tenant && <Suspense fallback={null}><TenantEditor open={!selectedAccount} mode="edit" today={today} account={tenant.account} seat={tenant.seat}
          ledgerRevision={0} onOpenChange={open => { if (!open) setTenant(null); }} onOpenLedger={() => { setInitialAction("ledger"); setSelectedAccount(tenant.account); }} /></Suspense>}

        {accountsQuery.isError ? (
          <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive sm:mt-6">{t("sharing.loadFailed")}</div>
        ) : accounts.length === 0 && !accountsQuery.isPending ? (
          <section className="mt-4 flex min-h-72 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 px-6 py-12 text-center sm:mt-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 text-primary"><UsersRound className="h-6 w-6" /></div>
            <h3 className="mt-4 text-base font-semibold text-foreground">{t("sharing.emptyTitle")}</h3>
            <p className="mt-2 max-w-lg text-sm leading-6 text-muted-foreground">{t("sharing.emptyDescription")}</p>
            <Button asChild variant="outline" className="mt-5"><Link href="/subscriptions">{t("sharing.goToSubscriptions")}</Link></Button>
          </section>
        ) : (
          <section className={cn("grid min-w-0 grid-cols-1 items-stretch", view === "grid" ? "gap-4 md:grid-cols-2 xl:grid-cols-3" : "sharing-list divide-y divide-border rounded-lg border border-border bg-card")} aria-label={t("sharing.accounts")}>
            {view === "list" && visibleAccounts.length > 0 && <div className="hidden items-center gap-4 bg-muted/50 px-4 py-3 text-xs font-semibold md:grid md:grid-cols-[minmax(0,1.2fr)_5rem_minmax(0,1.2fr)_minmax(0,0.8fr)_4rem]">
              <span>{t("sharing.accounts")}</span><span>{t("sharing.accountStatusFilter")}</span><span>{t("sharing.seats")}</span><span className="text-right">{t("sharing.nearestExpiry")}</span><span className="text-right">{t("sharing.operationColumn")}</span>
            </div>}
            {accountsQuery.isPending ? <div className="col-span-full rounded-2xl border bg-card p-10 text-center text-sm text-muted-foreground" role="status">{t("common.loading")}</div> : visibleAccounts.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed bg-card p-10 text-center">
                <p className="text-sm text-muted-foreground">{t("sharing.noSearchResults")}</p>
                <Button variant="outline" className="mt-4 min-h-11" onClick={() => { setSearchQuery(""); setSelectedPlatform(null); setAccountFilter("all"); }}>{t("subscriptions.clearFilters")}</Button>
              </div>
            ) : visibleAccounts.map((account) => (
              <SharingAccountCard compact={view === "list"} key={account.id} account={account}
                nearest={sharingNearestSeatExpiry(accountDetails.get(account.id), today)}
                seats={accountDetails.get(account.id)?.seats ?? []} seatStates={seatStates(account)} seatTones={seatTones(account)}
                vacancy={hasVacancy(account)}
                subscriptionExpiryDays={sharingSubscriptionExpiryDays(account, today)}
                onEdit={() => setEditingSubscriptionId(account.subscription.id)}
                onDetails={(action) => {
                  const seat = accountDetails.get(account.id)?.seats.find(s => s.seatNumber === action && s.status !== "archived");
                  setInitialAction(typeof action === "string" ? action : seat ?? null);
                  setSelectedAccount(account);
                }} />
            ))}
          </section>
        )}
        {selectedAccount ? (
          <Suspense fallback={null}>
            <SharingAccountDetailDialog account={selectedAccount} mode="seats" initialAction={initialAction} open={!editingSubscriptionId} onOpenChange={(open) => { if (!open) { setSelectedAccount(null); setInitialAction(null); } }} onEditAccount={() => { setEditingSubscriptionId(selectedAccount.subscription.id); }} />
          </Suspense>
        ) : null}
        <EditSubscriptionDialog
          scope="family-sharing"
          subscription={editingSubscriptionQuery.data ?? null}
          loadingPreview={null}
          open={Boolean(editingSubscriptionId)}
          onOpenChange={(open) => !open && setEditingSubscriptionId(null)}
          onSave={saveFamilySharing}
          platformSuggestions={platformOptions}
          loading={customConfigPending || editingSubscriptionQuery.isPending || editingSubscriptionQuery.isFetching}
        />
        <Dialog open={renewalsOpen && !selectedAccount} onOpenChange={setRenewalsOpen}>
          <DialogContent className="sharing-reminders max-w-2xl bg-card" closeLabel={t("common.close")}>
            <DialogHeader>
              <DialogTitle>{t("sharing.upcomingDialogTitle")}</DialogTitle>
              <DialogDescription>{t("sharing.upcomingDialogDescription")}</DialogDescription>
            </DialogHeader>
            <div className="max-h-[60dvh] space-y-2 overflow-y-auto pr-1">
              {renewalDetailsPending ? (
                <p className="py-10 text-center text-sm text-muted-foreground">{t("common.loading")}</p>
              ) : upcomingSeatRenewals.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">{t("sharing.upcomingDialogEmpty")}</p>
              ) : upcomingSeatRenewals.map(({ account, seat, daysUntilExpiry }) => {
                const platformName = subscriptionPlatformName(account.subscription);
                return (
                  <div key={seat.id} className="flex items-center gap-3 rounded-md border border-border bg-muted/35 p-3">
                    <div className="relative shrink-0">
                      <SubscriptionLogo name={platformName} logo={account.subscription.logo ?? undefined} size="sm" />
                      <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-card bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground tabular-nums">{account.accountNumber}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{seat.memberName}</p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{platformName} · #{seat.seatNumber} · {formatDateOnly(seat.expiresAt!)}</p>
                    </div>
                    <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums", daysUntilExpiry <= 1 ? "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200" : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200")}>
                      {daysUntilExpiry === 0 ? t("common.today") : t("upcoming.daysShort", { days: daysUntilExpiry })}
                    </span>
                    <Button type="button" size="sm" variant="outline" onClick={() => { setSelectedAccount(account); }}>{t("sharing.manageAccount")}</Button>
                  </div>
                );
              })}
            </div>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}
