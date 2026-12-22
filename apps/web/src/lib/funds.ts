import { advanceBillingDate } from "@renewlet/shared/subscription-renewal";
import { apiSuccessResponseSchema } from "@renewlet/shared/schemas/api";
import { z } from "zod";
import { addDateOnly } from "@/lib/time/date-only";
import type { SubscriptionCollectionItem } from "@/types/subscription";

const account = z.object({
  method: z.string(),
  currency: z.string(),
  balance: z.number().int(),
  reserve: z.number().int(),
  revision: z.number().int(),
});
export const fundsResponse = apiSuccessResponseSchema(z.object({ accounts: z.array(account) }));
export const savedFundResponse = apiSuccessResponseSchema(z.object({ account }));
export type Fund = z.infer<typeof account>;
export const scale = 1_000_000;
export const fundKey = (method: string, currency: string) => JSON.stringify([method, currency]);
type Charge = { date: string; subscription: SubscriptionCollectionItem; amount: number };
type Bucket = {
  method: string;
  currency: string;
  saved?: Fund;
  charges: Charge[];
  linked: SubscriptionCollectionItem[];
};

function isRecurringFundSubscription(s: SubscriptionCollectionItem) {
  return s.billingCycle !== "one-time" && (s.status === "active" || s.status === "trial");
}

export function needsFundPayment(s: SubscriptionCollectionItem) {
  return isRecurringFundSubscription(s) && Number(s.price) > 0;
}

export function planFunds(
  subscriptions: readonly SubscriptionCollectionItem[],
  funds: Fund[],
  today: string,
  next: boolean,
  through?: string,
) {
  const month = today.slice(0, 7) + "-01";
  const start = next ? addDateOnly(month, { months: 1 }) : month;
  const end = through ? addDateOnly(through, { days: 1 }) : addDateOnly(start, { months: 1 });
  const groups = new Map<string, Bucket>();
  function group(method: string, currency: string) {
    const key = fundKey(method, currency);
    const bucket: Bucket = groups.get(key) ?? {
      method,
      currency,
      charges: [],
      linked: [],
    };
    groups.set(key, bucket);
    return bucket;
  }
  for (const saved of funds) group(saved.method, saved.currency).saved = saved;
  for (const s of subscriptions) {
    if (!isRecurringFundSubscription(s)) continue;
    // Missing payment methods are reviewed per subscription, never as a wallet.
    if (!s.paymentMethod?.trim()) continue;
    const bucket = group(s.paymentMethod, s.currency);
    bucket.linked.push(s);
    const amount = Math.round(Number(s.price) * scale);
    let date: string = s.nextBillingDate;
    while (date < end && amount > 0) {
      bucket.charges.push({
        date,
        amount,
        subscription: s,
      });
      // A late manual renewal jumps to the next future boundary in one operation.
      const following = advanceBillingDate(
        { ...s, nextBillingDate: date },
        date < today ? today : date,
        "manual",
      );
      if (following <= date) break;
      date = following;
    }
  }
  return [...groups.entries()]
    .map(([key, bucket]) => {
      const { saved, charges } = bucket;
      bucket.linked.sort((a, b) => a.nextBillingDate.localeCompare(b.nextBillingDate));
      charges.sort((a, b) => a.date.localeCompare(b.date));
      let prior = 0,
        due = 0,
        first = "";
      const schedule = charges.map((charge) => {
        if (next && charge.date < start) prior += charge.amount;
        else due += charge.amount;
        if (saved && !first && prior + due > saved.balance) first = charge.date;
        return { ...charge, remaining: saved ? saved.balance - prior - due : null };
      });
      const after = saved ? saved.balance - prior - due : null;
      const gap = saved && after !== null ? Math.max(0, saved.reserve - after) : null;
      const required = prior + due + (saved?.reserve ?? 0);
      const coverage =
        saved && required ? Math.max(0, Math.min(100, Math.floor((saved.balance * 100) / required))) : null;
      return { ...bucket, charges: schedule, coverage, key, after, gap, prior, due, first };
    })
    .sort(
      (a, b) =>
        (a.first || "z").localeCompare(b.first || "z") ||
        Number(Boolean(b.gap)) - Number(Boolean(a.gap)) ||
        Number(b.charges.length > 0) - Number(a.charges.length > 0) ||
        Number(!b.saved) - Number(!a.saved) ||
        a.currency.localeCompare(b.currency) ||
        a.method.localeCompare(b.method),
    );
}
export type FundRow = ReturnType<typeof planFunds>[number];

// The audit covers the entire subscription list, independent of the budget month.
export function unboundSubscriptions(subscriptions: readonly SubscriptionCollectionItem[]) {
  return subscriptions
    .filter((s) => !s.paymentMethod?.trim())
    .sort(
      (a, b) =>
        Number(needsFundPayment(b)) - Number(needsFundPayment(a)) ||
        a.nextBillingDate.localeCompare(b.nextBillingDate) ||
        a.name.localeCompare(b.name),
    );
}

export function summarizeFunds(rows: readonly FundRow[]) {
  const totals = new Map<
    string,
    { currency: string; due: number; gap: number; unknown: number; prior: number }
  >();
  for (const row of rows) {
    const total = totals.get(row.currency) ?? {
      currency: row.currency,
      due: 0,
      gap: 0,
      unknown: 0,
      prior: 0,
    };
    total.due += row.due;
    total.prior += row.prior;
    total.gap += row.gap ?? 0;
    if (!row.saved && row.charges.length) total.unknown++;
    totals.set(row.currency, total);
  }
  return [...totals.values()].filter((t) => t.gap || t.due || t.prior);
}
