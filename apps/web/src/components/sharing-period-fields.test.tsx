import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { SharingPeriodFields } from "./sharing-period-fields";

vi.mock("@/i18n/I18nProvider", () => ({
  useI18n: () => ({ t: (key: string, values?: { date: string }) => values?.date ?? key }),
}));
vi.mock("./date-only-picker-field", () => ({
  DateOnlyPickerField: ({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) =>
    <button id={id} onClick={() => onChange(id.endsWith("start") ? "2026-04-10" : "2027-04-10")}>{value}</button>,
}));

function Period() {
  const [dates, setDates] = useState({ startDate: "2027-01-10", expiresAt: "2027-04-10" });
  return <SharingPeriodFields joinedAt={undefined} draft={{
    ...dates, memberName: "Member", contactType: "", contact: "", monthlyPrice: "15", currency: "CNY",
    billingMonths: 3, billingAmount: "45", status: "active", paymentStatus: "paid", notes: "",
  }} error={undefined} onDates={(startDate, expiresAt) => setDates({ startDate, expiresAt })} />;
}

it("recalculates a quarterly end and allows restoring it after a manual override", async () => {
  const user = userEvent.setup();
  render(<Period />);
  await user.click(screen.getByText("2027-01-10"));
  await user.click(screen.getByText("2026-07-10"));
  expect(screen.getByText("2027-04-10")).toBeVisible();
  await user.click(screen.getByText("sharing.useCycle"));
  expect(screen.getByText("2026-07-10")).toBeVisible();
  expect(screen.queryByText("sharing.useCycle")).not.toBeInTheDocument();
});
