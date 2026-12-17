import { sharingPlatformLogo } from "@/lib/sharing-platform-logo";
import { sharingSeatDisplayState } from "@/lib/sharing-seat-state";
import { useState } from "react";
import { ArrowLeft, CheckCircle2, Search } from "lucide-react";
import type { SharingAccount, SharingAccountDetail, SharingSeat } from "@renewlet/shared/schemas/sharing";
import { useI18n } from "@/i18n/I18nProvider";
import { subscriptionPlatformName } from "@/lib/subscription-platform";
import { SubscriptionLogo } from "./subscription-logo";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

function pickerSeat(seat: SharingSeat, today: string) {
  const state = sharingSeatDisplayState(seat, today);
  const vacant = seat.status === "vacant" && !seat.memberName;
  const inactive = state === "expired" || state === "paused";
  return { seat, state, vacant, inactive };
}

type PickerAccount = {
  account: SharingAccount;
  seats: ReturnType<typeof pickerSeat>[];
  vacancies: number;
  inactive: number;
};

export function SharingSeatPicker({ open, onOpenChange, onPick, accounts, details, pending, failed, today }: {
  today: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (selection: { account: SharingAccount; seat: SharingSeat }) => void;
  accounts: SharingAccount[];
  details: ReadonlyMap<string, SharingAccountDetail>;
  pending: boolean;
  failed: boolean;
}) {
  const { t } = useI18n();
  const [choice, setChoice] = useState<string | null>(null);
  const [platform, setPlatform] = useState<string | null>(null);
  const [platformSearch, setPlatformSearch] = useState("");
  const [accountSearch, setAccountSearch] = useState("");
  const groups = new Map<string, { accounts: PickerAccount[]; vacancies: number; inactive: number }>();
  for (const account of accounts) {
    const detail = details.get(account.id);
    if (!detail) continue;
    const seats = detail.seats.filter(seat => seat.status !== "archived")
      .map(seat => pickerSeat(seat, today)).sort((a, b) => a.seat.seatNumber - b.seat.seatNumber);
    const vacancies = seats.filter(item => item.vacant).length;
    const inactive = seats.filter(item => item.inactive).length;
    if (!vacancies && !inactive) continue;
    const name = subscriptionPlatformName(account.subscription);
    const group = groups.get(name) ?? { accounts: [], vacancies: 0, inactive: 0 };
    group.accounts.push({ account, seats, vacancies, inactive });
    group.vacancies += vacancies;
    group.inactive += inactive;
    groups.set(name, group);
  }

  const counts = ({ vacancies, inactive }: { vacancies: number; inactive: number }) => (
    <span className="ml-auto flex shrink-0 flex-wrap justify-end gap-1.5 text-xs font-medium tabular-nums">
      {vacancies > 0 && <span className="rounded-full bg-background/70 px-2 py-1">{t("sharing.vacantSeatsCount", { count: vacancies })}</span>}
      {inactive > 0 && <span className="rounded-full bg-red-100 px-2 py-1 text-red-800 dark:bg-red-950 dark:text-red-200">{t("sharing.inactiveCount", { count: inactive })}</span>}
    </span>
  );
  const displayName = (name: string) => name || t("subscription.platformUnbound");
  const platforms = [...groups].filter(([name]) =>
    displayName(name).toLocaleLowerCase().includes(platformSearch.trim().toLocaleLowerCase())
  ).sort(([a], [b]) => displayName(a).localeCompare(displayName(b), undefined, { numeric: true }));
  const query = accountSearch.trim().toLocaleLowerCase();
  const selected = platform === null ? undefined : groups.get(platform);
  const rows = (selected?.accounts ?? []).filter(({ account }) =>
    account.loginAccount.toLocaleLowerCase().includes(query) || ("#" + account.accountNumber).includes(query)
  ).sort(({ account: a }, { account: b }) => a.accountNumber - b.accountNumber || a.loginAccount.localeCompare(b.loginAccount));
  const placeholder = t(platform === null ? "subscription.platformSearchPlaceholder" : "sharing.searchTargetAccount");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={platform === null ? "max-w-2xl bg-card" : "max-w-[min(80rem,80vw)] bg-card max-md:max-w-full"} closeLabel={t("common.close")}>
        <DialogHeader>
          <DialogTitle>{t("sharing.addTenant")}</DialogTitle>
          <DialogDescription>{platform === null ? t("sharing.pickSeat") : t("sharing.selectVacancy")}</DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 items-center gap-2">
          {platform !== null && <Button type="button" variant="outline" className="max-w-[42%] px-3"
            onClick={() => setPlatform(null)} aria-label={t("sharing.allPlatforms")}>
            <ArrowLeft /><span className="truncate">{displayName(platform)}</span>
          </Button>}
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
            <input type="search" className="h-10 w-full rounded-md border bg-background pl-9 pr-2 text-sm"
              aria-label={placeholder} placeholder={placeholder} value={platform === null ? platformSearch : accountSearch}
              onChange={event => {
                if (platform === null) {
                  setPlatformSearch(event.target.value);
                  setChoice(null);
                } else setAccountSearch(event.target.value);
              }} />
          </label>
        </div>
        <div key={platform === null ? "platforms" : "accounts"} className="min-h-0 min-w-0 space-y-3 overflow-y-auto overscroll-contain p-1">
          {platform === null ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {platforms.map(([name, group]) => (
                <Button key={name} type="button" variant="outline" className="h-auto min-w-0 justify-start gap-2 bg-card/20 p-3 text-left hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary/10"
                  aria-pressed={choice === name} onClick={() => setChoice(name)}>
                  <SubscriptionLogo name={displayName(name)} logo={sharingPlatformLogo(name, group.accounts[0]?.account.subscription.logo)} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-semibold">{displayName(name)}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{t("dashboard.accounts", { count: group.accounts.length })}</span>
                    </span>
                    <span className="mt-1 block [&>span]:justify-start">{counts(group)}</span>
                  </span>
                  <CheckCircle2 className={choice === name ? "text-primary" : "invisible"} />
                </Button>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] items-start gap-3">
              {rows.map(({ account, seats, vacancies, inactive }) => (
                <section key={account.id} className="min-w-0 rounded-xl border bg-card/45 p-3 shadow-sm sm:p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <SubscriptionLogo name={displayName(platform)} logo={sharingPlatformLogo(platform, account.subscription.logo)} size="xs" />
                    <h3 className="truncate text-sm font-semibold">{displayName(platform)} #{account.accountNumber}</h3>
                    {counts({ vacancies, inactive })}
                  </div>
                  <p className="mt-1 break-all text-xs text-muted-foreground">{account.loginAccount}</p>
                  <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(3.4rem,1fr))] gap-1.5 border-t pt-3">
                    {seats.map(({ seat, state, vacant, inactive }) => {
                      const label = t(vacant ? "sharing.vacant" : state === "paused" ? "sharing.paused" : inactive ? "expenseService.expired" : "sharing.active");
                      return (
                        <Button key={seat.id} type="button" variant="outline" disabled={!vacant && !inactive}
                          aria-label={t("sharing.seatNumber") + " #" + seat.seatNumber + " " + label}
                          className={"h-14 flex-col gap-0.5 px-0 text-xs disabled:opacity-100 " + (vacant
                            ? "border-dashed border-foreground/30 bg-card/60 hover:border-primary hover:text-primary"
                            : inactive
                              ? "border-red-400/50 bg-red-100 text-red-800 hover:bg-red-200 hover:text-red-900 dark:bg-red-950 dark:text-red-200 dark:hover:bg-red-900"
                              : "border-emerald-500/40 bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200")}
                          onClick={() => onPick({ account, seat })}>
                          <span className="font-semibold tabular-nums">#{seat.seatNumber}</span>
                          <span className="text-[11px]">{label}</span>
                        </Button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
          {pending && <p role="status">{t("common.loading")}</p>}
          {failed && <p role="alert">{t("sharing.loadFailed")}</p>}
          {!pending && !failed && !(platform === null ? platforms.length : rows.length) &&
            <p className="py-5 text-center text-sm text-muted-foreground">{t(groups.size && (platform === null ? platformSearch : accountSearch) ? "common.noMatches" : "sharing.noVacancies")}</p>}
        </div>
        {platform === null && <div className="flex shrink-0 justify-end gap-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
          <Button type="button" disabled={choice === null || !groups.has(choice)}
            onClick={() => { setAccountSearch(""); setPlatform(choice); }}>{t("sharing.nextStep")}</Button>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
