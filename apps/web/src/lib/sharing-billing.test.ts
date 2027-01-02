import { describe, expect, it } from "vitest";
import { billingDateError, needsDateReview, SHARING_BILLING_MONTH_PRESETS, sharingExpiryDate, sharingRenewalDates } from "@/lib/sharing-billing";

describe("sharingExpiryDate", () => {
  it("includes one- and two-month renewal presets", () => {
    expect(SHARING_BILLING_MONTH_PRESETS).toEqual([1, 3, 6, 12]);
  });

  it("renews from the current expiry date instead of today", () => {
    expect(sharingRenewalDates("2026-10-24", 2)).toEqual({
      startDate: "2026-10-24",
      expiresAt: "2026-12-24",
    });
  });

  it("adds the selected number of calendar months", () => {
    expect(sharingExpiryDate("2026-09-24", 3)).toBe("2026-12-24");
    expect(sharingExpiryDate("2026-09-24", 6)).toBe("2027-03-24");
    expect(sharingExpiryDate("2026-09-24", 12)).toBe("2027-09-24");
  });

  it("constrains month-end and leap-day dates", () => {
    expect(sharingExpiryDate("2026-01-31", 1)).toBe("2026-02-28");
    expect(sharingExpiryDate("2024-02-29", 12)).toBe("2025-02-28");
  });

  it("returns an empty value for incomplete form input", () => {
    expect(sharingExpiryDate("", 3)).toBe("");
    expect(sharingExpiryDate("2026-09-24", 0)).toBe("");
  });
});

it("only flags missing or contradictory dates, not legacy estimates or manual overrides", () => {
  const seat = { startDate: "2026-06-10", expiresAt: "2026-09-10", billingMonths: 3, joinedAt: "2026-03-10" };
  expect(needsDateReview(seat)).toBe(false);
  expect(needsDateReview({ ...seat, joinDatePending: true })).toBe(false);
  expect(needsDateReview({ ...seat, startDate: null })).toBe(true);
  expect(needsDateReview({ ...seat, expiresAt: "2026-06-09" })).toBe(true);
  expect(needsDateReview({ ...seat, joinedAt: "2026-07-10" })).toBe(true);
  expect(needsDateReview({ ...seat, expiresAt: "2027-04-10" })).toBe(false);
});

it("prevents renewing into a past bill while allowing current receipts and explicit cycle corrections", () => {
  const seat = { joinedAt: "2026-06-10", startDate: "2026-09-10", expiresAt: "2026-12-10" };
  expect(billingDateError(seat, { ...seat, startDate: "2026-05-10" }, false)).toBe("sharing.joinAfter");
  expect(billingDateError(seat, { startDate: "2026-06-10", expiresAt: "2026-09-10" }, true)).toBe("sharing.renewEarlier");
  expect(billingDateError(seat, seat, true)).toBeUndefined();
  expect(billingDateError(seat, { ...seat, expiresAt: "2026-10-10" }, false)).toBeUndefined();
});
