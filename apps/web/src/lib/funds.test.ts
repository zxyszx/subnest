import { expect, it } from "vitest";
import { planFunds, scale, summarizeFunds, unboundSubscriptions } from "./funds";
import type { SubscriptionCollectionItem } from "@/types/subscription";

const saved = {
  method: "gomoney",
  currency: "NGN",
  balance: 500 * scale,
  reserve: 0,
  revision: 1,
};
const bill = (overrides: Record<string, unknown> = {}) =>
  ({
    name: "Video",
    paymentMethod: "gomoney",
    currency: "NGN",
    status: "active",
    price: "14750",
    billingCycle: "monthly",
    startDate: "2026-01-01",
    nextBillingDate: "2027-01-01",
    autoCalculateNextBillingDate: true,
    ...overrides,
  }) as SubscriptionCollectionItem;

it("pools cards but never currencies, skips paused and already paid annual charges", () => {
  const rows = planFunds(
    [
      bill({ cardLast4: "1001" }),
      bill({ cardLast4: "1002" }),
      bill({ currency: "USD" }),
      bill({ status: "paused" }),
      bill({ billingCycle: "annual", nextBillingDate: "2027-09-01" }),
      bill({ billingCycle: "one-time" }),
    ],
    [saved],
    "2026-12-31",
    true,
  );
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    gap: 29000 * scale,
    first: "2027-01-01",
    due: 29500 * scale,
  });
  expect(rows[0]?.coverage).toBe(1);
  expect(rows[0]?.charges.map((c) => c.remaining)).toEqual([-14250 * scale, -29000 * scale]);
  expect(rows[1]?.coverage).toBeNull();
  expect(rows[1]?.charges[0]?.remaining).toBeNull();
  expect(rows[1]?.gap).toBeNull();
});

it("carries pending payments forward and retains savings without bills", () => {
  const [row] = planFunds([bill()], [saved], "2027-01-01", true);
  expect(row).toMatchObject({
    prior: 14750 * scale,
    due: 14750 * scale,
    gap: 29000 * scale,
  });
  expect(
    planFunds([], [{ ...saved, reserve: 800 * scale }], "2027-01-01", false)[0]
      ?.gap,
  ).toBe(300 * scale);
});

it("counts every weekly date through month end", () => {
  const [row] = planFunds(
    [bill({ billingCycle: "weekly", autoCalculateNextBillingDate: false })],
    [],
    "2027-01-01",
    false,
  );
  expect(row?.charges).toHaveLength(5);
});

it("audits missing methods across statuses and periods without creating fake accounts", () => {
  const stopped = bill({ status: "paused", paymentMethod: null, nextBillingDate: "2026-05-01" });
  const single = bill({ billingCycle: "one-time", paymentMethod: "" });
  const future = bill({ paymentMethod: " ", cardLast4: "1000", nextBillingDate: "2027-05-02" });
  const trial = bill({ status: "trial", paymentMethod: null });
  const free = bill({ paymentMethod: null, price: "0", nextBillingDate: "2026-04-01" });
  const subscriptions = [free, stopped, single, future, trial, bill()];
  expect(unboundSubscriptions(subscriptions)).toEqual([trial, future, free, stopped, single]);
  const rows = planFunds(subscriptions, [], "2027-01-01", false);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ method: "gomoney", due: 14750 * scale });
});

it("retains linked subscriptions between billing months without empty currency totals", () => {
  const item = bill({ paymentMethod: "debit_card", currency: "PHP", nextBillingDate: "2027-01-05" });
  const rows = planFunds([item], [], "2026-12-21", false);
  expect(rows[0]).toMatchObject({ linked: [item], charges: [], due: 0 });
  expect(summarizeFunds(rows)).toEqual([]);
  expect(summarizeFunds(planFunds([item], [], "2026-12-21", true))).toEqual([
    { currency: "PHP", due: 14750 * scale, prior: 0, gap: 0, unknown: 1 },
  ]);
});

it("keeps independent shortfalls even when another account has spare funds", () => {
  const rows = planFunds(
    [bill(), bill({ paymentMethod: "cash" }), bill({ paymentMethod: "debit_card" })],
    [saved, { ...saved, method: "cash", balance: 50000 * scale }],
    "2027-01-01",
    false,
  );
  expect(summarizeFunds(rows)).toEqual([
    { currency: "NGN", due: 44250 * scale, prior: 0, gap: 14250 * scale, unknown: 1 },
  ]);
});

it("flags the sixth debit across months, including day seven and excluding day eight", () => {
  const dates = ["02-02", "01-30", "02-01", "01-31", "02-03", "02-04", "02-06", "02-07"];
  const items = dates.map((d) => bill({ startDate: "2026-" + d, nextBillingDate: "2027-" + d, price: "100" }));
  const [row] = planFunds(items, [saved], "2027-01-30", false, "2027-02-06");
  expect(row?.first).toBe("2027-02-04");
  expect(row?.charges.map((c) => c.remaining)).toEqual([400, 300, 200, 100, 0, -100, -200].map((v) => v * scale));
});
