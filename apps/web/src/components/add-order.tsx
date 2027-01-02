import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { subtractMoney, compareMoney, divideMoney, moneyStringSchema } from "@renewlet/shared/money";
import type { SharingAccount, SharingSeat } from "@renewlet/shared/schemas/sharing";
import { directoryOptions } from "@/services/member-service";
import { useSettingsEnvelope } from "@/hooks/use-settings";
import { useSharingAccounts, useUpdateSharingSeat } from "@/hooks/use-sharing";
import { useI18n } from "@/i18n/I18nProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { contactTypes, initialSeat } from "@/lib/sharing-seat-draft";
import { sharingExpiryDate, SHARING_BILLING_MONTH_PRESETS } from "@/lib/sharing-billing";
import type { DateOnly } from "@/lib/time/date-only";
import { cycles } from "@/services/order-service";
import { getDisplayErrorMessage } from "@/lib/display-error";

type Choice = { account: SharingAccount; seat: SharingSeat };
export function AddOrder({ today, close }: { today: DateOnly; close: () => void }) {
  const { t } = useI18n();
  const [renew, setRenew] = useState(false);
  const [search, setSearch] = useState("");
  const [choice, setChoice] = useState<Choice>();
  const accounts = useSharingAccounts();
  const plans = new Map(accounts.data?.accounts.map((a) => [a.id, a]));
  const directory = useQuery(directoryOptions);
  const save = useUpdateSharingSeat(choice?.account.id ?? "");
  const choices =
    directory.data?.items.flatMap(({ accountId, seat }) => {
      const account = plans.get(accountId);
      if (!account || account.status !== "active" || seat.status === "archived") return [];
      if (renew ? !seat.memberName || !seat.expiresAt : seat.status !== "vacant") return [];
      const label = [
        account.subscription.name,
        "#" + account.accountNumber,
        account.loginAccount,
        t("sharing.seatNumber") + " " + seat.seatNumber,
        seat.memberName,
        seat.contact,
      ]
        .filter(Boolean)
        .join(" · ");
      return label.toLowerCase().includes(search.trim().toLowerCase()) ? [{ account, seat, label }] : [];
    }) ?? [];
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !save.isPending) close();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto bg-card sm:max-w-xl"
        dismissMode="explicit"
        closeLabel={t("common.close")}
      >
        <DialogHeader>
          <DialogTitle>{t("sharing.orderAdd")}</DialogTitle>
          <DialogDescription>
            {choice
              ? [
                  choice.account.subscription.name + " #" + choice.account.accountNumber,
                  t("sharing.seatNumber") + " " + choice.seat.seatNumber,
                  choice.seat.memberName,
                  choice.seat.contact,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : t("sharing.orderSeat")}
          </DialogDescription>
        </DialogHeader>
        {choice ? (
          <OrderForm
            {...choice}
            today={today}
            renew={renew}
            save={save}
            close={close}
            back={() => {
              setChoice(undefined);
              save.reset();
            }}
          />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              {[false, true].map((v) => (
                <Button
                  key={String(v)}
                  variant={renew === v ? "default" : "outline"}
                  aria-pressed={renew === v}
                  onClick={() => setRenew(v)}
                >
                  {t(v ? "sharing.renewSeat" : "sharing.orderNew")}
                </Button>
              ))}
            </div>
            <Input
              type="search"
              aria-label={t("sharing.orderSearchSeat")}
              placeholder={t("sharing.orderSearchSeat")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="max-h-[45dvh] divide-y overflow-y-auto rounded-md border">
              {accounts.isError || directory.isError ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    void accounts.refetch();
                    void directory.refetch();
                  }}
                >
                  {t("sharing.retryLinks")}
                </Button>
              ) : choices.length ? (
                choices.map((c) => (
                  <button
                    className="block w-full p-3 text-left text-sm wrap-anywhere hover:bg-muted"
                    key={c.seat.id}
                    onClick={() => setChoice(c)}
                  >
                    {c.label}
                  </button>
                ))
              ) : (
                <p className="p-4">
                  {t(accounts.isPending || directory.isPending ? "common.loading" : "sharing.orderNoSeat")}
                </p>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
function OrderForm({
  account,
  seat,
  today,
  renew,
  save,
  close,
  back,
}: Choice & {
  today: DateOnly;
  renew: boolean;
  save: ReturnType<typeof useUpdateSharingSeat>;
  close: () => void;
  back: () => void;
}) {
  const { t } = useI18n();
  const currency = useSettingsEnvelope().data?.settings.defaultCurrency ?? account.currency;
  const [draft, set] = useState(
    () => initialSeat(seat, renew ? "renew" : "edit", today, currency, "sharing.rate." + account.id)!,
  );
  const [custom, setCustom] = useState(!SHARING_BILLING_MONTH_PRESETS.some((n) => n === draft.billingMonths));
  const [paid, setPaid] = useState("");
  const continuous = Boolean(renew && seat.expiresAt && seat.expiresAt >= today);
  const amount = draft.billingAmount;
  const valid =
    moneyStringSchema.safeParse(amount).success &&
    moneyStringSchema.safeParse(paid || "0").success &&
    compareMoney(amount, paid || "0") >= 0;
  const end = sharingExpiryDate(draft.startDate, draft.billingMonths);
  return (
    <form
      className="grid grid-cols-2 gap-4 text-sm [&_label]:grid [&_label]:gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid || !end || save.isPending) return;

        save.mutate(
          {
            seatId: seat.id,
            input: {
              ...draft,
              ...(seat.version ? { expectedVersion: seat.version } : {}),
              renewal: renew,
              expiresAt: end,
              monthlyPrice: divideMoney(amount, draft.billingMonths),
              paymentStatus: compareMoney(amount, paid || "0") === 0 ? "paid" : "pending",
              receivedAmount: paid || "0",
              contactType: renew ? seat.contactType || "" : draft.contact ? draft.contactType || "wechat" : "",
            },
          },
          { onSuccess: close },
        );
      }}
    >
      {!renew && (
        <>
          <label className="col-span-2">
            {t("sharing.memberName")}
            <Input
              required
              maxLength={120}
              value={draft.memberName}
              onChange={(e) => set({ ...draft, memberName: e.target.value })}
            />
          </label>
          <label>
            {t("sharing.contactType")}
            <select
              className="rounded-md border bg-card px-2"
              value={draft.contactType || "wechat"}
              onChange={(e) => set({ ...draft, contactType: e.target.value as typeof draft.contactType })}
            >
              {contactTypes.map((v) => (
                <option key={v} value={v}>
                  {t(`sharing.${v}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("sharing.contact")}
            <Input value={draft.contact} maxLength={320} onChange={(e) => set({ ...draft, contact: e.target.value })} />
          </label>
        </>
      )}
      <label>
        {t("sharing.orderPeriod")}
        <select
          className="rounded-md border bg-card p-2"
          value={custom ? 0 : draft.billingMonths}
          onChange={(e) => {
            const months = Number(e.target.value);
            setCustom(!months);
            if (months) set({ ...draft, billingMonths: months });
          }}
        >
          {SHARING_BILLING_MONTH_PRESETS.map((n) => (
            <option key={n} value={n}>
              {t(cycles[n])}
            </option>
          ))}
          <option value={0}>{t("sharing.custom")}</option>
        </select>
      </label>
      {custom && (
        <label>
          {t("sharing.billingMonths")}
          <Input
            type="number"
            required
            min={1}
            max={120}
            value={draft.billingMonths || ""}
            onChange={(e) => set({ ...draft, billingMonths: Number(e.target.value) })}
          />
        </label>
      )}
      <label>
        {t("sharing.currency")}
        <Input
          required
          pattern="[A-Z]{3}"
          maxLength={3}
          value={draft.currency}
          onChange={(e) => set({ ...draft, currency: e.target.value.toUpperCase() })}
        />
      </label>
      <label>
        {t("sharing.startDate")}
        <Input
          type="date"
          required
          readOnly={continuous}
          title={continuous ? t("sharing.renewSeatDescription") : undefined}
          min={renew ? (seat.expiresAt ?? undefined) : undefined}
          value={draft.startDate}
          onChange={(e) => set({ ...draft, startDate: e.target.value })}
        />
      </label>
      <label>
        {t("sharing.expiresAt")}
        <Input readOnly value={end} />
      </label>
      <label>
        {t("sharing.orderTotal")}
        <Input
          required
          inputMode="decimal"
          value={amount}
          onChange={(e) => set({ ...draft, billingAmount: e.target.value })}
        />
      </label>
      <label>
        {t("sharing.orderPayment")}
        <Input placeholder="0" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} />
      </label>
      <div className="col-span-2 flex items-center justify-between gap-2 rounded-md bg-muted p-2">
        <span>
          {t("sharing.balanceDue")} · {valid ? subtractMoney(amount, paid || "0") + " " + draft.currency : "—"}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!moneyStringSchema.safeParse(amount).success}
          onClick={() => setPaid(amount)}
        >
          {t("sharing.fillPaid")}
        </Button>
      </div>
      {amount && !valid && (
        <p className="col-span-2 text-destructive">
          {t(
            moneyStringSchema.safeParse(amount).success
              ? "sharing.receivedAmountInvalid"
              : "sharing.periodChargeRequired",
          )}
        </p>
      )}
      {save.isError && (
        <p role="alert" className="col-span-2 text-destructive">
          {getDisplayErrorMessage(save.error, t("sharing.seatSaveFailed"))}
        </p>
      )}
      <Button type="button" variant="outline" disabled={save.isPending} onClick={back}>
        {t("sharing.cancel")}
      </Button>
      <Button disabled={!valid || !end || save.isPending}>{t("sharing.orderSubmit")}</Button>
    </form>
  );
}
