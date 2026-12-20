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
export const fundsResponse = apiSuccessResponseSchema(
  z.object({ accounts: z.array(account) }),
);
export const savedFundResponse = apiSuccessResponseSchema(
  z.object({ account }),
);
export type Fund = z.infer<typeof account>;
export const scale = 1_000_000;
export const fundKey = (method: string, currency: string) =>
  JSON.stringify([method, currency]);
type Charge = { date: string; name: string; amount: number; card: string };
type Bucket = {
  method: string;
  currency: string;
  saved?: Fund;
  charges: Charge[];
  terms: string[];
};

export function planFunds(
  subscriptions: readonly SubscriptionCollectionItem[],
  funds: Fund[],
  today: string,
  next: boolean,
) {
  const month = today.slice(0, 7) + "-01";
  const start = next ? addDateOnly(month, { months: 1 }) : month;
  const end = addDateOnly(start, { months: 1 });
  const groups = new Map<string, Bucket>();
  function group(method: string, currency: string) {
    const key = fundKey(method, currency);
    const bucket: Bucket = groups.get(key) ?? {
      method,
      currency,
      charges: [],
      terms: [],
    };
    groups.set(key, bucket);
    return bucket;
  }
  for (const saved of funds) group(saved.method, saved.currency).saved = saved;
  for (const s of subscriptions) {
    if (
      s.billingCycle === "one-time" ||
      !["active", "trial"].includes(s.status)
    )
      continue;
    const bucket = group(s.paymentMethod ?? "", s.currency);
    bucket.terms.push(s.name, s.cardLast4 ?? "");
    const amount = Math.round(Number(s.price) * scale);
    let date: string = s.nextBillingDate;
    while (date < end && amount > 0) {
      bucket.charges.push({
        date,
        amount,
        name: s.name,
        card: s.cardLast4 ?? "",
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
      charges.sort((a, b) => a.date.localeCompare(b.date));
      let prior = 0,
        due = 0,
        first = "";
      for (const charge of charges) {
        if (next && charge.date < start) prior += charge.amount;
        else due += charge.amount;
        if (saved && !first && prior + due > saved.balance) first = charge.date;
      }
      const after = saved ? saved.balance - prior - due : null;
      const gap =
        saved && after !== null ? Math.max(0, saved.reserve - after) : null;
      return { ...bucket, key, after, gap, prior, due, first };
    })
    .sort(
      (a, b) =>
        (a.first || "z").localeCompare(b.first || "z") ||
        Number(Boolean(b.gap)) - Number(Boolean(a.gap)) ||
        Number(!b.saved) - Number(!a.saved) ||
        a.currency.localeCompare(b.currency) ||
        a.method.localeCompare(b.method),
    );
}
export type FundRow = ReturnType<typeof planFunds>[number];
