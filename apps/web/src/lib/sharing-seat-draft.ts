import type { SharingAccount, SharingSeat, SharingSeatUpdate } from "@renewlet/shared/schemas/sharing";
import { sharingExpiryDate, sharingRenewalDates } from "@/lib/sharing-billing";
import { multiplyMoneyRatio, moneyStringSchema } from "@renewlet/shared/money";
import { addDateOnly, type DateOnly } from "@/lib/time/date-only";

export const contactTypes = ["wechat", "telegram", "ns", "xianyu"] as const;

export function inferLegacyContactType(contact: string | null | undefined) {
  return contact?.trim() ? "wechat" : null;
}

export function draftContactType(seat: SharingSeat) {
  return contactTypes.includes(seat.contactType as (typeof contactTypes)[number]) ? seat.contactType ?? "" : inferLegacyContactType(seat.contact) ?? "";
}

export type SharingSeatDraft = SharingSeatUpdate & { billingAmount: string };
function emptySeatDraft(seat: SharingSeat, mode: "edit" | "renew"): SharingSeatDraft {
  // 新建/未设置周期默认按月收费；已有周期仍完整保留，避免打开编辑时改变金额。
  const billingMonths = seat.billingMonths ?? 1;
  const renewalStartDate = seat.expiresAt ?? seat.startDate ?? "";
  const renewalDates = sharingRenewalDates(renewalStartDate, billingMonths);
  return {
    memberName: seat.memberName ?? "",
    contact: seat.contact ?? "",
    contactType: draftContactType(seat),
    monthlyPrice: seat.monthlyPrice ?? "",
    // 本期收费是用户本次实际收款的总额，留空便于直接录入；历史应收仍然回显。
    billingAmount: seat.currentReceivable
      ? seat.currentReceivable.amount
      : "",
    currency: seat.currency ?? "CNY",
    billingMonths,
    startDate: mode === "renew" ? renewalDates.startDate : seat.startDate ?? "",
    expiresAt: mode === "renew" ? renewalDates.expiresAt : seat.expiresAt ?? "",
    ...(mode === "edit" && seat.status === "active" && seat.leaveAtExpiry ? { leaveAtExpiry: true } : {}),
    status: seat.status === "vacant" ? "active" : seat.status,
    paymentStatus: mode === "renew" ? "pending" : seat.currentReceivable?.status === "paid" ? "paid" : "pending",
    notes: seat.notes ?? "",
  };
}

export function initialSeat(seat: SharingSeat | null, mode: "edit" | "renew", today: DateOnly, currency: SharingAccount["currency"], rateKey: string, quickDays?: number) {
  const initial = seat ? emptySeatDraft(seat, mode) : null;
  if (initial && mode === "edit" && seat?.status === "vacant") {
    initial.startDate = today;
    initial.currency = currency;
    try {
      const rate: unknown = JSON.parse(localStorage.getItem(rateKey) ?? "null");
      if (rate && typeof rate === "object" && "amount" in rate && "months" in rate && "currency" in rate &&
          typeof rate.amount === "string" && moneyStringSchema.safeParse(rate.amount).success &&
          typeof rate.months === "number" && Number.isInteger(rate.months) && rate.months >= 1 && rate.months <= 120 &&
          typeof rate.currency === "string" && /^[A-Z]{3}$/.test(rate.currency)) {
        initial.billingAmount = rate.amount;
        initial.billingMonths = rate.months;
        initial.currency = rate.currency;
      }
    } catch { /* Storage is optional. */ }
    initial.expiresAt = sharingExpiryDate(today, initial.billingMonths);
  }
  if (initial && mode === "renew" && quickDays && initial.startDate) {
    const months = quickDays === 365 ? 12 : quickDays / 30;
    initial.expiresAt = addDateOnly(initial.startDate, { days: quickDays });
    if (seat?.currentReceivable) {
      initial.billingAmount = multiplyMoneyRatio(seat.currentReceivable.amount, months, seat.billingMonths || 1);
    } else if (seat?.monthlyPrice) {
      initial.billingAmount = multiplyMoneyRatio(seat.monthlyPrice, months, 1);
    }
    initial.billingMonths = months;
  }
  return initial;
}

export function storeRate(rateKey: string, draft: SharingSeatDraft) {
  try {
    localStorage.setItem(rateKey, JSON.stringify({ amount: draft.billingAmount, months: draft.billingMonths, currency: draft.currency }));
  } catch { /* The seat was saved even when storage is unavailable. */ }
}
