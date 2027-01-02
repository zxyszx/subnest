import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getSeatExpiryUrgency, SharingAccountDetailDialog } from "@/components/sharing-account-detail-dialog";
import { ApiError } from "@/lib/api-client";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { SharingAccount, SharingAccountDetail, SharingSeat, SharingSeatUpdate } from "@renewlet/shared/schemas/sharing";

const mocks = vi.hoisted(() => ({
  copyTextToClipboard: vi.fn(),
  password: vi.fn(),
  renewalBills: vi.fn(),
  updateSeat: vi.fn<(payload: { seatId: string; input: SharingSeatUpdate }) => Promise<void>>(),
  moveSeat: vi.fn(),
  refetch: vi.fn(),
  seats: [] as SharingSeat[],
  accounts: [] as SharingAccount[],
  details: new Map<string, SharingAccountDetail>(),
  outstandingAmount: "0.00",
}));

const account = {
  id: "share-17",
  subscription: { id: "sub-17", name: "Netflix", platformName: "Netflix", logo: null, status: "active" as const },
  name: "编号 17",
  accountNumber: 17,
  loginAccount: "netflix17@newszxcn.com",
  hasPassword: true,
  additionalCredential: null,
  verificationLink: "https://dingyue.xzys.me/s/example",
  monthlyCost: "42.93",
  currency: "CNY",
  nextBillingDate: "2026-10-02",
  paymentMethod: "Moniepoint",
  cardLast4: "7186",
  capacity: 5,
  occupiedSeats: 3,
  monthlyRevenue: "45.00",
  monthlyRevenueByCurrency: { CNY: "45.00" },
  outstandingAmount: "0.00",
  monthlyProfit: 2.07,
  status: "active" as const,
  notes: null,
  createdAt: "2026-01-01T00:00:00Z",
};

vi.mock("@/hooks/use-sharing", () => ({
  useSharingAccountDetail: () => ({
    data: {
      account: { ...account, outstandingAmount: mocks.outstandingAmount },
      seats: mocks.seats,
      totals: {
        monthlyRevenue: "45.00",
        contractedRevenue: "105.00",
        collectedRevenue: "105.00",
        outstandingAmount: "0.00",
        monthlyProfit: 2.07,
      },
    },
    isPending: false,
    isError: false,
    refetch: mocks.refetch,
  }),
  useSharingAccounts: () => ({ data: { accounts: mocks.accounts, total: mocks.accounts.length }, isPending: false }),
  useSharingAccountDetails: (ids: string[]) => ids.map((id) => ({ data: mocks.details.get(id), isPending: false, isError: false, refetch: mocks.refetch })),
  useMoveSharingSeat: () => ({ mutateAsync: mocks.moveSeat, isPending: false }),
  useUpdateSharingSeat: () => ({ mutateAsync: mocks.updateSeat, isPending: false }),
}));

vi.mock("@/hooks/use-settings", () => ({
  useSettingsEnvelope: () => ({ data: { settings: { defaultCurrency: "CNY" } } }),
}));

vi.mock("@/hooks/use-exchange-rates", () => ({
  useExchangeRates: () => ({ convert: (value: number | string) => Number(value) }),
}));

vi.mock("@/contexts/CustomConfigContext", () => ({
  useCustomConfigState: () => ({ config: { currencies: [] } }),
}));

vi.mock("@/hooks/use-managed-currency-options", () => ({
  useManagedCurrencyOptions: () => [{ value: "CNY", label: "CNY" }],
}));

vi.mock("@/services/sharing-service", () => ({
  sharingService: { password: mocks.password, renewalBills: mocks.renewalBills },
}));

vi.mock("@/components/sharing-payment-summary", () => ({
  SharingPaymentSummary: ({ paymentMethod }: { paymentMethod: string | null }) => paymentMethod,
}));

vi.mock("@/shared/browser/clipboard", () => ({
  copyTextToClipboard: mocks.copyTextToClipboard,
}));

vi.mock("@/i18n/I18nProvider", () => ({
  useI18n: () => ({
    t: (key: string, values?: Record<string, string>) => key === "sharing.accountCopyTemplate"
      ? `账号：${values?.["account"]}\n密码：${values?.["password"]}\n链接：${values?.["link"]}`
      : key,
    formatCurrency: (value: number, currency: string) => `${value.toFixed(2)} ${currency}`,
    formatDateOnly: (value: string) => value,
    locale: "zh-CN",
  }),
}));

describe("SharingAccountDetailDialog account credentials", () => {
  beforeEach(() => {
    mocks.copyTextToClipboard.mockReset().mockResolvedValue({ ok: true });
    mocks.password.mockReset().mockResolvedValue("secret-17");
    mocks.renewalBills.mockReset().mockResolvedValue([]);
    mocks.updateSeat.mockReset().mockResolvedValue(undefined);
    mocks.moveSeat.mockReset().mockResolvedValue(undefined);
    mocks.refetch.mockReset().mockResolvedValue({ isError: false });
    mocks.seats = [];
    mocks.accounts = [account];
    mocks.details = new Map();
    mocks.outstandingAmount = "0.00";
  });

  it("renews against the displayed existing bill and records only the entered receipt", async () => {
    const version = "a".repeat(64);
    mocks.seats = [{
      id: "renew-seat", seatNumber: 1, memberName: "Member", contact: null, contactType: null,
      monthlyPrice: "50", currency: "CNY", billingMonths: 1, startDate: "2099-01-01",
      expiresAt: "2099-02-01", status: "active", notes: null, currentReceivable: null,
    }];
    mocks.renewalBills.mockResolvedValue([{
      id: "renew-bill", periodStart: "2099-02-01", periodEnd: "2099-03-01", dueDate: "2099-02-01",
      amount: "60", paidAmount: "10", remainingAmount: "50", currency: "CNY",
      status: "partial", paidAt: null, version,
    }]);
    const user = userEvent.setup();
    render(<TooltipProvider><SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} /></TooltipProvider>);
    await user.click(screen.getAllByRole("button", { name: "sharing.renewSeat" })[0]!);
    const renewal = screen.getByRole("dialog", { name: "sharing.renewSeat #1" });
    await within(renewal).findByRole("heading", { name: "sharing.renewalExistingBill" });
    expect(within(renewal).getByLabelText("sharing.periodCharge")).toHaveValue("60");
    await user.click(within(renewal).getByRole("checkbox", { name: "sharing.ledgerReceive" }));
    const received = within(renewal).getByLabelText("sharing.receivedAmount");
    await user.clear(received);
    await user.type(received, "20");
    expect(within(renewal).getByText(/sharing.balanceDue · 30.00 CNY/)).toBeVisible();
    await user.click(within(renewal).getByRole("button", { name: "sharing.renewalReceiveAndExtend" }));
    expect(mocks.updateSeat).toHaveBeenCalledTimes(1);
    const submitted = mocks.updateSeat.mock.calls[0]?.[0];
    expect(submitted?.seatId).toBe("renew-seat");
    expect(submitted?.input).toMatchObject({ renewal: true, existingBillVersion: version, billingAmount: "60", receivedAmount: "20" });
    expect(submitted?.input.receiptRequestId).toMatch(/^[a-f0-9-]{36}$/);
  });

  it("shows only family sharing with account controls above seats", () => {
    render(<SharingAccountDetailDialog account={account} open onOpenChange={vi.fn()} />);
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByTestId("sharing-financial-details")).not.toBeInTheDocument();
    expect(screen.queryByTestId("sharing-credentials-details")).not.toBeInTheDocument();
    const credentials = screen.getByTestId("sharing-account-credentials");
    expect(within(credentials).getByRole("button", { name: "sharing.copyAll" })).toBeVisible();
    expect(credentials.compareDocumentPosition(screen.getByTestId("sharing-seat-mobile-list")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each(["partial", "waived", "void"] as const)("shows the actual %s bill state in both seat layouts", (status) => {
    mocks.seats = [{
      id: "historical-state", seatNumber: 1, memberName: "Member", contact: null, contactType: null,
      monthlyPrice: "15", currency: "CNY", billingMonths: 1, startDate: "2026-10-16",
      expiresAt: "2026-11-16", status: "active", notes: null,
      currentReceivable: { id: "historical-bill", periodStart: "2026-10-16", periodEnd: "2026-11-16", dueDate: "2026-10-16", amount: "15", paidAmount: "5", currency: "CNY", status, paidAt: null },
    }];
    render(<SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} />);
    const key = { partial: "sharing.ledgerPartial", waived: "sharing.ledgerWaived", void: "sharing.ledgerVoided" }[status];
    expect(screen.getAllByText(key)).toHaveLength(2);
  });

  it("copies account, password and link independently and supports copying all", async () => {
    const user = userEvent.setup();
    render(
      <SharingAccountDetailDialog
        account={account}
        mode="account"
        open
        onOpenChange={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "sharing.copyAccount" }));
    await user.click(screen.getByRole("button", { name: "sharing.copyPassword" }));
    await user.click(screen.getByRole("button", { name: "sharing.copyAll" }));

    await waitFor(() => expect(mocks.copyTextToClipboard).toHaveBeenCalledTimes(3));
    expect(mocks.copyTextToClipboard).toHaveBeenNthCalledWith(1, account.loginAccount);
    expect(mocks.copyTextToClipboard).toHaveBeenNthCalledWith(2, "secret-17");
    expect(mocks.copyTextToClipboard).toHaveBeenNthCalledWith(
      3,
      `账号：${account.loginAccount}\n密码：secret-17\n链接：${account.verificationLink}`,
    );
    expect(mocks.password).toHaveBeenCalledTimes(1);
  });

  it("saves the displayed WeChat default when entering a contact without changing the selector", async () => {
    mocks.seats = [{
      id: "free-seat", seatNumber: 1, memberName: "Member", contact: null, contactType: null,
      monthlyPrice: "0", currency: "CNY", billingMonths: 1, startDate: "2026-10-16",
      expiresAt: "2026-11-16", status: "active", notes: null,
      currentReceivable: { id: "free-bill", periodStart: "2026-10-16", periodEnd: "2026-11-16", dueDate: "2026-10-16", amount: "0", paidAmount: "0", currency: "CNY", status: "paid", paidAt: null },
    }];
    const user = userEvent.setup();
    render(<TooltipProvider><SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} /></TooltipProvider>);
    await user.click(screen.getAllByRole("button", { name: "sharing.editSeat" })[0]!);
    expect(screen.getByText("sharing.periodCharge").nextElementSibling).toHaveTextContent("0.00 CNY");
    await user.type(screen.getByRole("textbox", { name: "sharing.contact" }), "ordinary-name");
    await user.click(screen.getByRole("button", { name: "sharing.saveSeat" }));
    await waitFor(() => expect(mocks.updateSeat).toHaveBeenCalledTimes(1));
    expect(mocks.updateSeat.mock.calls[0]?.[0]?.input).toMatchObject({ contactType: "wechat", contact: "ordinary-name" });
  });

  it("preserves a zero charge when reopening a paid seat", async () => {
    mocks.seats = [{
      id: "free-seat", seatNumber: 1, memberName: "Member", contact: null, contactType: null,
      monthlyPrice: "0", currency: "CNY", billingMonths: 1, startDate: "2026-10-16",
      expiresAt: "2026-11-16", status: "active", notes: null,
      currentReceivable: { id: "free-bill", periodStart: "2026-10-16", periodEnd: "2026-11-16", dueDate: "2026-10-16", amount: "0", paidAmount: "0", currency: "CNY", status: "paid", paidAt: null },
    }];
    const user = userEvent.setup();
    render(<TooltipProvider><SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} /></TooltipProvider>);
    await user.click(screen.getAllByRole("button", { name: "sharing.editSeat" })[0]!);
    expect(screen.getByText("sharing.periodCharge").nextElementSibling).toHaveTextContent("0.00 CNY");
    await user.click(screen.getByRole("button", { name: "sharing.saveSeat" }));
    await waitFor(() => expect(mocks.updateSeat).toHaveBeenCalledTimes(1));
    expect(mocks.updateSeat.mock.calls[0]?.[0]?.input).toMatchObject({ billingAmount: "0", monthlyPrice: "0", paymentStatus: "paid" });
  });

  it("corrects a paid quarter to one month without releasing the seat or recording a new payment", async () => {
    mocks.seats = [{
      id: "quarter", version: "a".repeat(64), seatNumber: 1, memberName: "Member",
      contact: "returning", contactType: null, monthlyPrice: "5", currency: "CNY",
      billingMonths: 3, startDate: "2026-01-31", expiresAt: "2026-04-30", status: "active", notes: null,
      currentReceivable: { id: "paid-quarter", periodStart: "2026-01-31", periodEnd: "2026-04-30",
        dueDate: "2026-01-31", amount: "15", paidAmount: "15", currency: "CNY", status: "paid", paidAt: null },
    }];
    const user = userEvent.setup();
    render(<TooltipProvider><SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} /></TooltipProvider>);
    await user.click(screen.getAllByRole("button", { name: "sharing.editSeat" })[0]!);
    expect(screen.queryByRole("textbox", { name: "sharing.periodCharge" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "sharing.monthly" }));
    await user.click(screen.getByRole("button", { name: "sharing.saveSeat" }));
    await waitFor(() => expect(mocks.updateSeat).toHaveBeenCalledTimes(1));
    const input = mocks.updateSeat.mock.calls[0]?.[0]?.input;
    expect(input).toMatchObject({ expectedVersion: "a".repeat(64), correctBill: "paid-quarter",
      billingMonths: 1, billingAmount: "15", monthlyPrice: "15", expiresAt: "2026-02-28",
      status: "active", paymentStatus: "paid", contactType: "" });
    expect(input).not.toHaveProperty("receivedAmount");
  });

  it("preserves the entered period total when switching to quarterly", async () => {
    mocks.seats = [{
      id: "seat-2",
      seatNumber: 2,
      memberName: "Member",
      contact: "member-id",
      contactType: "wechat",
      monthlyPrice: "15",
      currency: "CNY",
      billingMonths: 1,
      startDate: "2026-09-25",
      expiresAt: "2026-10-25",
      status: "active",
      notes: null,
      currentReceivable: null,
    }];
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} />
      </TooltipProvider>,
    );

    expect(screen.getByRole("dialog", { name: "sharing.manageMembers" })).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "sharing.editSeat" })[0]!);
    expect(screen.getByRole("button", { name: "sharing.monthly" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "sharing.quarterly" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "sharing.semiAnnual" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "sharing.annual" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "sharing.custom" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "sharing.twoMonths" })).not.toBeInTheDocument();
    expect(screen.queryByRole("spinbutton", { name: "sharing.customMonths" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "sharing.active" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "sharing.paused" })).not.toBeInTheDocument();
    const leaving = screen.getByRole("button", { name: "sharing.leaveAtExpiry" });
    await user.click(leaving);
    expect(leaving).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "sharing.vacant" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "sharing.archived" })).not.toBeInTheDocument();
    await user.clear(screen.getByRole("textbox", { name: "sharing.periodCharge" }));
    await user.type(screen.getByRole("textbox", { name: "sharing.periodCharge" }), "15");
    await user.click(screen.getByRole("button", { name: "sharing.quarterly" }));
    await user.click(screen.getByRole("combobox", { name: "sharing.contactType" }));
    expect(screen.queryByRole("option", { name: /sharing\.email/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /sharing\.phone/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /sharing\.other/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: /sharing\.xianyu/ }));
    await user.click(screen.getByRole("button", { name: "sharing.saveSeat" }));

    await waitFor(() => expect(mocks.updateSeat).toHaveBeenCalledTimes(1));
    const saved = mocks.updateSeat.mock.calls[0]?.[0];
    expect(saved?.seatId).toBe("seat-2");
    expect(saved?.input).toMatchObject({ status: "active", leaveAtExpiry: true });
    expect(saved?.input).toMatchObject({
      contactType: "xianyu",
      billingAmount: "15",
      monthlyPrice: "5",
      billingMonths: 3,
    });
  });

  it("shows the legacy WeChat default when a saved contact has no type", async () => {
    mocks.seats = [{
      id: "legacy-wxid-seat",
      seatNumber: 1,
      memberName: "Legacy member",
      contact: "legacy-member-id",
      contactType: null,
      monthlyPrice: "5",
      currency: "CNY",
      billingMonths: 1,
      startDate: "2026-09-25",
      expiresAt: "2026-10-25",
      status: "active",
      notes: null,
      currentReceivable: null,
    }];

    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} />
      </TooltipProvider>,
    );

    expect(screen.getAllByLabelText("sharing.wechat")).toHaveLength(2);
    await user.click(screen.getAllByRole("button", { name: "sharing.editSeat" })[0]!);
    expect(screen.getByRole("combobox", { name: "sharing.contactType" })).toHaveTextContent("sharing.wechat");
  });

  it("keeps mobile account content in one scroll region", () => {
    mocks.seats = [{
      id: "seat-scroll",
      seatNumber: 1,
      memberName: "Member",
      contact: null,
      contactType: null,
      monthlyPrice: "15",
      currency: "CNY",
      billingMonths: 1,
      startDate: "2026-09-25",
      expiresAt: "2026-10-05",
      status: "active",
      notes: null,
      currentReceivable: null,
    }];

    render(
      <TooltipProvider>
        <SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} />
      </TooltipProvider>,
    );

    expect(screen.getByTestId("sharing-account-scroll")).toHaveClass("overflow-y-auto", "touch-pan-y");
    expect(screen.getByTestId("sharing-seat-mobile-list")).not.toHaveClass("overflow-y-auto");
  });

  it("uses the responsive account panel with a bounded desktop seat list", () => {
    render(
      <TooltipProvider>
        <SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} />
      </TooltipProvider>,
    );

    const dialog = screen.getByRole("dialog", { name: "sharing.manageMembers" });
    expect(dialog).toHaveClass("workspace-detail-panel", "max-w-5xl");
    expect(dialog).not.toHaveClass("h-[calc(100dvh-1rem)]");
    expect(screen.getByRole("table").parentElement).toHaveClass("lg:block");
  });

  it("warns about expired disabled seats and keeps renewal directly available", () => {
    mocks.seats = [{
      id: "seat-paused",
      seatNumber: 2,
      memberName: "Expired member",
      contact: "expired-member",
      contactType: "wechat",
      monthlyPrice: "15",
      currency: "CNY",
      billingMonths: 1,
      startDate: "2026-09-21",
      expiresAt: "2026-10-21",
      status: "paused",
      notes: null,
      currentReceivable: null,
    }];

    render(
      <TooltipProvider>
        <SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} />
      </TooltipProvider>,
    );

    expect(screen.getByRole("status")).toHaveTextContent("sharing.pausedSeatsAlertTitle");
    expect(screen.getByRole("status")).toHaveTextContent("sharing.pausedSeatsAlertHelp");
    expect(screen.getAllByRole("button", { name: "sharing.renewSeat" })).toHaveLength(2);
    expect(screen.getAllByText("sharing.paused")).toHaveLength(2);
  });

  it("selects a searchable target account before exposing its seats", async () => {
    const user = userEvent.setup();
    const movingSeat: SharingSeat = {
      id: "seat-moving",
      seatNumber: 1,
      memberName: "Yihun",
      contact: "member-id",
      contactType: "wechat",
      monthlyPrice: "15",
      currency: "CNY",
      billingMonths: 1,
      startDate: "2026-09-25",
      expiresAt: "2026-10-04",
      status: "active",
      notes: null,
      currentReceivable: null,
    };
    const targetAccount: SharingAccount = {
      ...account,
      id: "share-18",
      accountNumber: 18,
      loginAccount: "netflix18@example.com",
      occupiedSeats: 0,
    };
    const targetSeat: SharingSeat = {
      ...movingSeat,
      id: "seat-target",
      seatNumber: 2,
      memberName: null,
      contact: null,
      contactType: null,
      monthlyPrice: null,
      currency: null,
      startDate: null,
      expiresAt: null,
      status: "vacant",
    };
    mocks.seats = [movingSeat];
    mocks.accounts = [account, targetAccount];
    mocks.details = new Map([
      [account.id, { account, seats: [movingSeat], totals: { monthlyRevenue: "15", contractedRevenue: "0", collectedRevenue: "0", outstandingAmount: "0", monthlyProfit: -27.93 } }],
      [targetAccount.id, { account: targetAccount, seats: [targetSeat], totals: { monthlyRevenue: "0", contractedRevenue: "0", collectedRevenue: "0", outstandingAmount: "0", monthlyProfit: -42.93 } }],
    ]);

    render(
      <TooltipProvider>
        <SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} />
      </TooltipProvider>,
    );
    await user.click(screen.getAllByRole("button", { name: "sharing.moveSeat" })[0]!);

    expect(screen.queryByLabelText("sharing.targetSeat")).not.toBeInTheDocument();
    expect(screen.getByText("sharing.selectAccountBeforeSeat")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "sharing.targetAccount" }));
    const accountSearch = screen.getByPlaceholderText("sharing.searchTargetAccount");
    await user.type(accountSearch, "1");
    expect(screen.queryByText("Netflix #18 · netflix18@example.com")).not.toBeInTheDocument();
    await user.clear(accountSearch);
    await user.type(accountSearch, "18");
    await user.click(screen.getByText("Netflix #18 · netflix18@example.com"));

    expect(screen.getByLabelText("sharing.targetSeat")).toBeInTheDocument();
  });

  it("allows swapping two occupied seats in the same account", async () => {
    const user = userEvent.setup();
    const movingSeat: SharingSeat = {
      id: "seat-moving",
      seatNumber: 2,
      memberName: "Alice",
      contact: "alice",
      contactType: "wechat",
      monthlyPrice: "15",
      currency: "CNY",
      billingMonths: 1,
      startDate: "2026-09-25",
      expiresAt: "2026-10-25",
      status: "active",
      notes: null,
      currentReceivable: null,
    };
    const occupiedTarget: SharingSeat = {
      ...movingSeat,
      id: "seat-occupied-target",
      seatNumber: 3,
      memberName: "Bob",
      contact: "bob",
    };
    mocks.seats = [movingSeat, occupiedTarget];
    mocks.accounts = [account];
    mocks.details = new Map([
      [account.id, {
        account,
        seats: [movingSeat, occupiedTarget],
        totals: { monthlyRevenue: "30", contractedRevenue: "0", collectedRevenue: "0", outstandingAmount: "0", monthlyProfit: -12.93 },
      }],
    ]);

    render(
      <TooltipProvider>
        <SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} />
      </TooltipProvider>,
    );
    await user.click(screen.getAllByRole("button", { name: "sharing.moveSeat" })[0]!);
    await user.click(screen.getByRole("combobox", { name: "sharing.targetAccount" }));
    await user.click(screen.getByRole("option", { name: "Netflix #17 · netflix17@newszxcn.com" }));

    await user.click(screen.getByRole("combobox", { name: "sharing.targetSeat" }));
    expect(screen.getByText("sharing.seatNumber 3 · Bob")).toBeInTheDocument();
  });
  it("freezes both selected versions and requires refresh after a stale move", async () => {
    const user = userEvent.setup();
    const source: SharingSeat = { id: "source", version: "a".repeat(64), seatNumber: 1, memberName: "Alice", contact: null, contactType: null, monthlyPrice: "15", currency: "CNY", billingMonths: 1, startDate: "2099-01-01", expiresAt: "2099-02-01", status: "active", notes: null, currentReceivable: null };
    const target: SharingSeat = { ...source, id: "target", version: "b".repeat(64), seatNumber: 2, memberName: "Bob" };
    mocks.seats = [source, target];
    mocks.details.set(account.id, { account, seats: [source, target], totals: { monthlyRevenue: "30", contractedRevenue: "0", collectedRevenue: "0", outstandingAmount: "0", monthlyProfit: 0 } });
    mocks.moveSeat.mockRejectedValueOnce(new ApiError("changed", 409, undefined, "SHARING_SEAT_CONFLICT"));
    const view = render(<TooltipProvider><SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} /></TooltipProvider>);
    await user.click(screen.getAllByRole("button", { name: "sharing.moveSeat" })[0]!);
    await user.click(screen.getByRole("combobox", { name: "sharing.targetAccount" }));
    await user.click(screen.getByRole("option", { name: "Netflix #17 · netflix17@newszxcn.com" }));
    await user.click(screen.getByRole("combobox", { name: "sharing.targetSeat" }));
    await user.click(screen.getByRole("option", { name: "sharing.seatNumber 2 · Bob" }));
    // A background refresh must not silently approve a different target state.
    target.version = "c".repeat(64);
    view.rerender(<TooltipProvider><SharingAccountDetailDialog account={account} mode="seats" open onOpenChange={vi.fn()} /></TooltipProvider>);
    await user.click(screen.getByRole("button", { name: "sharing.confirmMoveSeat" }));
    await waitFor(() => expect(mocks.moveSeat).toHaveBeenCalledWith({ seatId: "source", input: { targetSeatId: "target", expectedSourceVersion: "a".repeat(64), expectedTargetVersion: "b".repeat(64) } }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("sharing.moveConflict")).toBeVisible();
    expect(screen.getByRole("button", { name: "sharing.confirmMoveSeat" })).toBeDisabled();
    await user.click(within(alert).getByRole("button", { name: "sharing.moveRefresh" }));
    await waitFor(() => expect(mocks.refetch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "sharing.samePlatformMoveSeat" })).not.toBeInTheDocument());
  });

});

describe("getSeatExpiryUrgency", () => {
  it.each([
    ["2026-09-30", "danger", -1],
    ["2026-10-01", "warning", 0],
    ["2026-10-04", "warning", 3],
    ["2026-10-05", "warning", 4],
    ["2026-10-08", "warning", 7],
    ["2026-10-09", "default", 8],
  ] as const)("classifies %s as %s", (expiresAt, tone, daysUntilExpiry) => {
    expect(getSeatExpiryUrgency("2026-10-01", expiresAt)).toEqual({ tone, daysUntilExpiry });
  });
});
