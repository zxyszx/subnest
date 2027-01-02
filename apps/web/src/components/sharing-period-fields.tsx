import type { SharingSeat } from "@renewlet/shared/schemas/sharing";
import { divideMoney } from "@renewlet/shared/money";
import { useI18n } from "@/i18n/I18nProvider";
import { sharingExpiryDate } from "@/lib/sharing-billing";
import type { SharingSeatDraft } from "@/lib/sharing-seat-draft";
import { DateOnlyPickerField } from "./date-only-picker-field";
import { FormField, FormFieldRow } from "./ui/form-field";
import { Button } from "./ui/button";

type Bill = NonNullable<SharingSeat["currentReceivable"]>;

export function SavedBillSummary({ bill, months }: { bill: Bill; months: number }) {
  const { t, formatCurrency } = useI18n();
  return (
    <section className="space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
      <div className="flex flex-wrap justify-between gap-2">
        <strong>{t("sharing.savedBill")}</strong>
        <span className="tabular-nums text-muted-foreground">{bill.periodStart} – {bill.periodEnd}</span>
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {([
          ["sharing.periodCharge", bill.amount],
          ["sharing.collectedRevenue", bill.paidAmount],
          ["sharing.monthlyEquivalent", divideMoney(bill.amount, months)],
        ] as const).map(([key, value]) => (
          <div key={key}>
            <dt className="text-xs text-muted-foreground">{t(key)}</dt>
            <dd className="mt-1 font-semibold tabular-nums">{formatCurrency(Number(value), bill.currency)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function SharingPeriodFields({ draft, joinedAt, error, onDates }: {
  joinedAt: string | null | undefined;
  draft: SharingSeatDraft;
  error: string | undefined;
  onDates: (start: string, end: string) => void;
}) {
  const { t } = useI18n();
  const startLabel = joinedAt ? t("sharing.periodStart") : t("sharing.firstJoined");
  const automaticEnd = sharingExpiryDate(draft.startDate, draft.billingMonths);
  const manual = automaticEnd && draft.expiresAt && draft.expiresAt !== automaticEnd;
  return (
    <>
      {joinedAt && (
        <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2 text-sm">
          <span className="text-muted-foreground">{t("sharing.firstJoined")}</span>
          <time className="font-medium tabular-nums" dateTime={joinedAt}>{joinedAt}</time>
        </div>
      )}
      <FormFieldRow alignAt="sm" rowClassName="sm:grid-cols-2" errors={[{ id: "sharing-seat-dates-error", message: error }]}>
        <FormField id="sharing-seat-start" label={startLabel}>{field =>
          <DateOnlyPickerField id={field.id} value={draft.startDate || undefined}
            onChange={date => onDates(date ?? "", sharingExpiryDate(date ?? "", draft.billingMonths))}
            placeholder={startLabel} describedBy={field.describedBy} buttonClassName="bg-secondary" />
        }</FormField>
        <FormField id="sharing-seat-expiry" label={t("sharing.expiresAt")}>{field =>
          <DateOnlyPickerField id={field.id} value={draft.expiresAt || undefined}
            onChange={date => onDates(draft.startDate, date ?? "")} placeholder={t("sharing.expiresAt")}
            describedBy={field.describedBy} defaultMonth={draft.startDate || undefined} buttonClassName="bg-secondary" />
        }</FormField>
      </FormFieldRow>
      {manual ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <span>{t("sharing.manualExpiry", { date: automaticEnd })}</span>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => onDates(draft.startDate, automaticEnd)}>
            {t("sharing.useCycle")}
          </Button>
        </div>
      ) : <p className="text-xs text-muted-foreground">{t("sharing.expiryAutoHint")}</p>}
    </>
  );
}
