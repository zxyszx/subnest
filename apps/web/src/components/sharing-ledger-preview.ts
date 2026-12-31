import { addMoney, canonicalizeMoneyString, compareMoney, subtractMoney } from "@renewlet/shared/money";
import type { SharingLedgerBill, SharingLedgerCommand } from "@renewlet/shared/schemas/sharing";

export function previewLedgerChange(bill: SharingLedgerBill, action: SharingLedgerCommand["action"], input: string) {
  const due = addMoney(bill.amount, bill.feeAmount);
  const net = subtractMoney(bill.paidAmount, bill.refundAmount);
  const before = [due, net, bill.remainingAmount] as const;
  const value = canonicalizeMoneyString(input);
  const correcting = action === "correct_amount" || action === "correct_paid";
  const limit = action === "receive" ? bill.remainingAmount : action === "refund" ? net : null;
  const invalid = { before, limit, after: null, belowPaid: false };
  if (action === "void") return { ...invalid, after: ["0", 0, 0] as const };
  if (!value || (value === "0" && action !== "correct_amount") ||
      (correcting && compareMoney(value, bill.amount) === 0) ||
      (limit !== null && compareMoney(value, limit) > 0)) return invalid;

  const total = correcting ? addMoney(value, bill.feeAmount) : action === "fee" ? addMoney(due, value) : due;
  const paid = action === "correct_paid" ? value : action === "receive" ? addMoney(bill.paidAmount, value) : bill.paidAmount;
  const refund = action === "refund" ? addMoney(bill.refundAmount, value) : bill.refundAmount;
  if (!canonicalizeMoneyString(total) || !canonicalizeMoneyString(paid)) return invalid;
  const collected = subtractMoney(paid, refund);
  if (compareMoney(total, collected) < 0) return { ...invalid, belowPaid: true };
  return { before, limit, after: [total, collected, subtractMoney(total, collected)] as const, belowPaid: false };
}
