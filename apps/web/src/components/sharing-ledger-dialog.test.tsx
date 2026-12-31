import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { SharingLedgerDialog } from "./sharing-ledger-dialog";
import type { SharingAccount, SharingLedgerBill } from "@renewlet/shared/schemas/sharing";

const mocks = vi.hoisted(() => ({ ledger: vi.fn(), command: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/services/sharing-service", () => ({ sharingService: { ledger: mocks.ledger, ledgerCommand: mocks.command } }));
vi.mock("@/components/ui/sonner", () => ({ toast: mocks.toast }));
vi.mock("@/i18n/I18nProvider", () => ({ useI18n: () => ({ t: (key: string, params?: { limit?: string }) => params?.limit ? `${key} ${params.limit}` : key, formatCurrency: (value: number | string, currency: string) => `${Number(value).toFixed(2)} ${currency}` }) }));
const bill: SharingLedgerBill = {
  id: "bill-one", seatId: "seat-one", seatNumber: 1, periodStart: "2026-11-01", periodEnd: "2026-12-01", dueDate: "2026-11-01",
  amount: "100", paidAmount: "20", feeAmount: "0", refundAmount: "0", remainingAmount: "80", currency: "CNY", status: "partial", paidAt: null,
  version: "a".repeat(64), events: [],
};
const account = { id: "account-one", accountNumber: 1, loginAccount: "account@example.test", subscription: { name: "Test" } } as SharingAccount;
function renderLedger() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><SharingLedgerDialog account={account} onClose={vi.fn()} /></QueryClientProvider>);
  return userEvent.setup();
}
beforeEach(() => {
  mocks.ledger.mockReset().mockResolvedValue({ bills: [bill], page: 1, total: 1 });
  mocks.command.mockReset().mockResolvedValue({});
  mocks.toast.error.mockReset(); mocks.toast.success.mockReset();
});
it("shows old outstanding balances and sends a versioned payment with a reason", async () => {
  const user = renderLedger();
  expect(await screen.findByText("80.00 CNY")).toBeVisible();
  await user.click(screen.getByText("sharing.ledgerHistory"));
  expect(screen.getByText("sharing.ledgerLegacy")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "sharing.ledgerReceive" }));
  await user.type(screen.getByLabelText("sharing.ledgerReason"), "payment reference 123");
  await user.click(screen.getByRole("button", { name: "sharing.ledgerConfirm" }));
  await waitFor(() => expect(mocks.command).toHaveBeenCalledWith("bill-one", expect.objectContaining({ amount: "80", action: "receive", reason: "payment reference 123", expectedVersion: "a".repeat(64), requestId: expect.any(String) as string })));
  await waitFor(() => expect(mocks.toast.success).toHaveBeenCalled());
});
it("keeps the draft and reuses its request ID after an ambiguous network failure", async () => {
  mocks.command.mockRejectedValueOnce(new Error("network unavailable")).mockResolvedValueOnce({});
  const user = renderLedger();
  await user.click(await screen.findByRole("button", { name: "sharing.ledgerReceive" }));
  await user.type(screen.getByLabelText("sharing.ledgerReason"), "confirmed transfer");
  await user.click(screen.getByRole("button", { name: "sharing.ledgerConfirm" }));
  await waitFor(() => expect(mocks.toast.error).toHaveBeenCalled());
  expect(screen.getByLabelText("sharing.ledgerReason")).toHaveValue("confirmed transfer");
  await user.click(screen.getByRole("button", { name: "sharing.ledgerConfirm" }));
  await waitFor(() => expect(mocks.command).toHaveBeenCalledTimes(2));
  expect(mocks.command.mock.calls[0]![1]).toEqual(mocks.command.mock.calls[1]![1]);
});
it("paginates all historical bills and prevents money commands on voided bills", async () => {
  mocks.ledger.mockImplementation((_id: string, page: number) => Promise.resolve({ bills: [{ ...bill, status: "void" }], page, total: 51 }));
  const user = renderLedger();
  await screen.findByText("sharing.ledgerVoided");
  expect(screen.queryByRole("button", { name: "sharing.ledgerReceive" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "sharing.ledgerNext" }));
  await waitFor(() => expect(mocks.ledger).toHaveBeenCalledWith("account-one", 2, expect.any(AbortSignal), undefined));
});
it("identifies a moved member's original billing account without relabelling the bill", async () => {
  mocks.ledger.mockResolvedValueOnce({ bills: [{ ...bill, accountId: "original-account", accountName: "Original family", memberName: "Original member", memberContact: "original-contact" }], page: 1, total: 1 });
  renderLedger();
  expect(await screen.findByText("Original member · original-contact")).toBeVisible();
  expect(screen.getByText("sharing.ledgerOriginalAccount")).toBeVisible();
  expect(screen.queryByText("sharing.ledgerLegacyMember")).not.toBeInTheDocument();
});

it("requires an explicit choice before reducing a fully paid amount and prevents voiding", async () => {
  mocks.ledger.mockResolvedValue({ bills: [{ ...bill, paidAmount: "100", remainingAmount: "0", status: "paid" }], page: 1, total: 1 });
  const user = renderLedger();
  await user.click(await screen.findByText("nav.more"));
  expect(screen.getByText("sharing.noVoid")).toBeVisible();
  expect(screen.queryByRole("button", { name: "sharing.ledgerVoid" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "sharing.fixAmount" }));
  const amount = screen.getByLabelText("sharing.fixAmount · CNY");
  await user.clear(amount);
  await user.type(amount, "75");
  const confirm = screen.getByRole("button", { name: "sharing.ledgerConfirm" });
  expect(confirm).toBeDisabled();
  await user.click(screen.getByRole("checkbox"));
  await user.click(confirm);
  await waitFor(() => expect(mocks.command).toHaveBeenCalledWith(bill.id,
    expect.objectContaining({ action: "correct_paid", amount: "75", expectedVersion: bill.version })));
});

it("previews net receipts and total due after fees and refunds and rejects excessive receipts", async () => {
  mocks.ledger.mockResolvedValue({ bills: [{ ...bill, feeAmount: "10", refundAmount: "5", remainingAmount: "95" }], page: 1, total: 1 });
  const user = renderLedger();
  await user.click(await screen.findByRole("button", { name: "sharing.ledgerReceive" }));
  const input = screen.getByLabelText("sharing.ledgerReceive · CNY");
  const confirm = screen.getByRole("button", { name: "sharing.ledgerConfirm" });
  await user.clear(input);
  await user.type(input, "95.01");
  expect(confirm).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("95.00 CNY");
  await user.clear(input);
  await user.type(input, "25.50");
  expect(screen.getByText("110.00 CNY")).toBeVisible();
  expect(screen.getByText("40.50 CNY")).toBeVisible();
  expect(screen.getByText("69.50 CNY")).toBeVisible();
  expect(mocks.command).not.toHaveBeenCalled();
});

it("limits refunds to the net amount already received", async () => {
  mocks.ledger.mockResolvedValue({ bills: [{ ...bill, refundAmount: "5", remainingAmount: "85" }], page: 1, total: 1 });
  const user = renderLedger();
  await user.click(await screen.findByText("nav.more"));
  await user.click(screen.getByRole("button", { name: "sharing.ledgerRefund" }));
  await user.type(screen.getByLabelText("sharing.ledgerRefund · CNY"), "16");
  expect(screen.getByRole("alert")).toHaveTextContent("15.00 CNY");
  expect(screen.getByRole("button", { name: "sharing.ledgerConfirm" })).toBeDisabled();
});
