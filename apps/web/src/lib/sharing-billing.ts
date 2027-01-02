import { addDateOnly, isValidDateOnly } from "@/lib/time/date-only";

export const SHARING_BILLING_MONTH_PRESETS = [1, 3, 6, 12] as const;

export function sharingExpiryDate(startDate: string, billingMonths: number): string {
  if (!isValidDateOnly(startDate) || !Number.isInteger(billingMonths) || billingMonths < 1 || billingMonths > 120) return "";
  return addDateOnly(startDate, { months: billingMonths });
}

export function sharingRenewalDates(currentExpiryDate: string, billingMonths: number): {
  startDate: string;
  expiresAt: string;
} {
  return {
    startDate: currentExpiryDate,
    expiresAt: sharingExpiryDate(currentExpiryDate, billingMonths),
  };
}

export function needsDateReview(seat: {
  joinDatePending?: boolean | undefined;
  joinedAt?: string | undefined;
  startDate: string | null;
  expiresAt: string | null;
  billingMonths: number | null;
}) {
  return Boolean(seat.joinDatePending || !seat.startDate || !seat.expiresAt ||
    (seat.joinedAt && seat.joinedAt > seat.startDate) ||
    (seat.billingMonths && sharingExpiryDate(seat.startDate, seat.billingMonths) !== seat.expiresAt));
}

export function billingDateError(
  seat: { joinedAt?: string | undefined; startDate: string | null; expiresAt: string | null },
  draft: { startDate: string; expiresAt: string },
  renewal: boolean,
) {
  if (!draft.startDate || !draft.expiresAt) return "sharing.datesRequired";
  if (draft.expiresAt < draft.startDate) return "sharing.dateRangeInvalid";
  if (seat.joinedAt && draft.startDate !== seat.startDate && draft.startDate < seat.joinedAt) return "sharing.joinAfter";
  if (renewal && seat.expiresAt && draft.expiresAt < seat.expiresAt) return "sharing.renewEarlier";
  return undefined;
}
