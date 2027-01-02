import { ApiError } from "@/lib/api-client";
import { getDisplayErrorMessage } from "@/lib/display-error";
import { useState } from "react";
import type { JoinCorrection, SharingSeat } from "@renewlet/shared/schemas/sharing";
import { divideMoney, moneyStringSchema, multiplyMoneyRatio } from "@renewlet/shared/money";
import { useI18n } from "@/i18n/I18nProvider";
import type { SharingSeatDraft } from "@/lib/sharing-seat-draft";
import { DateOnlyPickerField } from "./date-only-picker-field";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { toast } from "./ui/sonner";

export function JoinReview({ seat, today, canEdit, busy, onSave }: {
  today: string;
  seat: SharingSeat;
  canEdit: boolean;
  busy: boolean;
  onSave: (input: JoinCorrection) => Promise<void>;
}) {
  const { t } = useI18n();
  const joined = seat.joinedAt ?? seat.startDate;
  const [date, setDate] = useState<string | undefined>();
  const [restore, setRestore] = useState(false);
  const [open, setOpen] = useState(false);
  if (!joined || !seat.startDate) return null;
  const canRestore = canEdit && seat.version && seat.status === "active" && seat.accessStart && seat.accessStart > today;
  const invalid = !date || date > seat.startDate || (restore && date > today);
  return (
    <section aria-label={t("sharing.seatTerm")} className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{t("sharing.seatTerm")}</strong>
        {seat.status === "active" && seat.expiresAt && seat.expiresAt >= today && (
          <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium">
            {t((seat.accessStart ?? seat.startDate) > today ? "sharing.memberFuture" : "sharing.active")}
          </span>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-3 border-t pt-3">
        {([[t("sharing.firstJoined"), joined], [t("sharing.expiresAt"), seat.expiresAt]] as const).map(([label, value]) =>
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-semibold tabular-nums">{value ? <time dateTime={value}>{value}</time> : "—"}</dd>
          </div>
        )}
      </dl>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {canEdit && seat.version && seat.status !== "archived" && (
          <Button type="button" variant="outline" className="min-h-11" disabled={busy}
            onClick={() => { setRestore(false); setDate(joined); setOpen(true); }}>{t("sharing.reviewJoin")}</Button>
        )}
      </div>
      {seat.joinDatePending && <p className="text-muted-foreground">{t("sharing.joinHint")}</p>}
      {canRestore && <Button type="button" variant="outline" disabled={busy} className="min-h-11 w-full"
        onClick={() => { setRestore(true); setDate(joined <= today ? joined : undefined); setOpen(true); }}>
        {t("sharing.restoreEarly")}
      </Button>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent dismissMode="explicit" closeLabel={t("sharing.cancel")}>
          <DialogHeader>
            <DialogTitle>{t(restore ? "sharing.restoreEarly" : "sharing.reviewJoin")}</DialogTitle>
            <DialogDescription>{restore ? t("sharing.restoreHint", { date: seat.startDate }) : t("sharing.joinOnly")}</DialogDescription>
          </DialogHeader>
          <label htmlFor="confirm-joined">{t("sharing.firstJoined")}</label>
          <DateOnlyPickerField id="confirm-joined" value={date} maxDate={restore ? today : seat.startDate}
            placeholder={t("sharing.firstJoined")} onChange={v => setDate(v ?? undefined)} />
          {date && invalid && <p role="alert">{t("sharing.joinAfter")}</p>}
          <Button type="button" disabled={busy || invalid} onClick={async () => {
            if (!date || !seat.version || invalid) return;
            try {
              await onSave({ correctJoinedAt: date, expectedVersion: seat.version, ...(restore ? { restoreAccess: true } : {}) });
              setOpen(false);
            } catch (error) {
              toast.error(t("sharing.seatSaveFailed"), {
                description: error instanceof ApiError && error.status === 409 ? t("sharing.staleBill") : getDisplayErrorMessage(error),
              });
            }
          }}>{t(restore ? "sharing.restoreConfirm" : "sharing.joinSave")}</Button>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export function BillingPreview({ seat, draft, renew, onApply }: {
  seat: SharingSeat;
  draft: SharingSeatDraft;
  renew: boolean;
  onApply: (amount: string) => void;
}) {
  const { t, formatCurrency } = useI18n();
  const bill = seat.currentReceivable;
  const changed = draft.billingMonths !== seat.billingMonths;
  const suggestion = renew && changed && bill && bill.currency === draft.currency && seat.billingMonths
    ? multiplyMoneyRatio(bill.amount, draft.billingMonths, seat.billingMonths) : undefined;
  if (!draft.startDate || !draft.expiresAt || draft.startDate > draft.expiresAt) return null;
  if (!renew && !changed && seat.startDate === draft.startDate && seat.expiresAt === draft.expiresAt) return null;
  return (
    <section aria-live="polite" className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
      <div className="flex flex-wrap justify-between gap-2 font-medium">
        <span>{t("sharing.periodPreview")}</span>
        <span className="tabular-nums">{draft.startDate} – {draft.expiresAt}</span>
      </div>
      {renew && seat.expiresAt && seat.expiresAt !== draft.startDate &&
        <p className="text-destructive">{t("sharing.renewGap", { date: seat.expiresAt })}</p>}
      {!renew && changed && bill &&
        <p>{t("sharing.unchangedTotal", { amount: formatCurrency(Number(bill.amount), bill.currency) })}</p>}
      {renew && moneyStringSchema.safeParse(draft.billingAmount).success &&
        <div className="flex flex-wrap justify-between gap-2 tabular-nums">
          <span>{t("sharing.periodCharge")} {formatCurrency(Number(draft.billingAmount), draft.currency)}</span>
          <span>{t("sharing.monthlyEquivalent")} {formatCurrency(Number(divideMoney(draft.billingAmount, draft.billingMonths)), draft.currency)}</span>
        </div>}
      {suggestion && moneyStringSchema.safeParse(suggestion).success && Number(suggestion) !== Number(draft.billingAmount) &&
        <Button type="button" variant="outline" className="min-h-11 w-full whitespace-normal" onClick={() => onApply(suggestion)}>
          {t("sharing.applyRate", { amount: formatCurrency(Number(suggestion), draft.currency) })}
        </Button>}
    </section>
  );
}
