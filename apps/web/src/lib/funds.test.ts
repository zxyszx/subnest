import { expect, it } from "vitest";
import { planFunds, scale } from "./funds";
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
