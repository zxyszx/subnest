import { StrictMode, useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { SubscriptionFamilySharingFields } from "@/components/subscription-family-sharing-fields";
import type { FamilySharingFormState } from "@/types/subscription-form";

const mocks = vi.hoisted(() => ({ familyCredentials: vi.fn(), folders: vi.fn(), mailboxes: vi.fn(), links: vi.fn(), create: vi.fn(), revoke: vi.fn(), totpList: vi.fn() }));
vi.mock("@/services/online-totp-service", () => ({ onlineTotpService: { list: mocks.totpList } }));
vi.mock("@/services/newszxcn-service", () => ({ newszxcnService: mocks }));
vi.mock("@/services/subscription-service", () => ({ subscriptionService: { familyCredentials: mocks.familyCredentials, familyPassword: vi.fn() } }));
vi.mock("@/i18n/I18nProvider", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

function Harness({ onPendingChange = vi.fn(), showEnabledControl = true, verificationLink = "", occupiedSeats = 0, passwordless = false, savedAdditional = false }: {
  onPendingChange?: (pending: boolean) => void;
  showEnabledControl?: boolean;
  verificationLink?: string;
  occupiedSeats?: number;
  passwordless?: boolean;
  savedAdditional?: boolean;
}) {
  const [value, setValue] = useState<FamilySharingFormState>({ enabled: true, occupiedSeats, loginAccount: "netflix16@example.com", password: passwordless ? "" : "saved-password", hasPassword: !passwordless, passwordMask: passwordless ? "" : "s***d", additionalCredentialName: savedAdditional ? "最近通知" : "", additionalCredentialValue: "", hasAdditionalCredential: savedAdditional, additionalCredentialValueMask: savedAdditional ? "••••••" : "", removeAdditionalCredential: false, verificationLink, capacity: "5" });
  return <MemoryRouter><SubscriptionFamilySharingFields id={(name) => `test-${name}`} subscriptionId={savedAdditional ? "subscription-1" : undefined} value={value} onChange={setValue} onShareSetupPendingChange={onPendingChange} showEnabledControl={showEnabledControl} /></MemoryRouter>;
}

function ModeSwitchHarness() {
  const [value, setValue] = useState<FamilySharingFormState>({ enabled: true, loginAccount: "netflix16@example.com", password: "saved-password", hasPassword: true, passwordMask: "s***d", additionalCredentialName: "", additionalCredentialValue: "", hasAdditionalCredential: false, additionalCredentialValueMask: "", removeAdditionalCredential: false, verificationLink: "", mailboxId: "mailbox-16", capacity: "5", verificationMode: "totp", totpAccountId: "otp2" });
  return <MemoryRouter><SubscriptionFamilySharingFields id={(name) => `switch-${name}`} value={value} onChange={setValue} /></MemoryRouter>;
}

describe("SubscriptionFamilySharingFields isolated seat sharing", () => {
  beforeEach(() => {
    mocks.folders.mockResolvedValue({ items: [{ id: "custom", name: "Netflix" }] });
    vi.clearAllMocks();
    mocks.mailboxes.mockResolvedValue({ items: [{ id: "mailbox-16", address: "netflix16@example.com" }] });
    mocks.links.mockResolvedValue({ links: [{ id: "generic", mailboxId: "mailbox-16", status: "active", folderIds: ["inbox"], windowMinutes: 30 }] });
    mocks.totpList.mockResolvedValue({ accounts: [{ id: "otp16", account: "NETFLIX16@example.com", platformName: "Netflix", accountNumber: 16, enabled: true }] });
    mocks.familyCredentials.mockResolvedValue({ password: "", additionalCredential: { name: "最近通知", value: "今晚 8 点维护" } });
  });
  it("keeps the master switch out of the focused editor", () => {
    render(<Harness showEnabledControl={false} />);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.getByLabelText("subscription.familySharing.loginAccount")).toHaveValue("netflix16@example.com");
    expect(screen.getByLabelText("subscription.familySharing.capacity")).toHaveValue(5);
  });
  it("uses a master switch and only shows verification methods while sharing is enabled", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const masterSwitch = screen.getByRole("switch", { name: "subscription.familySharing.title" });
    expect(masterSwitch).toBeChecked();
    expect(screen.getByRole("radio", { name: "sharing.emailMethod" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "sharing.totpMethod" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "sharing.disabledMethod" })).toBeInTheDocument();

    await user.click(masterSwitch);
    expect(masterSwitch).not.toBeChecked();
    expect(screen.queryByRole("radio", { name: "sharing.emailMethod" })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "sharing.totpMethod" })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "sharing.disabledMethod" })).not.toBeInTheDocument();
  });
  it("prevents disabling family sharing until every seat is vacant", () => {
    render(<Harness occupiedSeats={2} />);
    expect(screen.getByRole("switch", { name: "subscription.familySharing.title" })).toBeDisabled();
    expect(screen.getByText("subscription.familySharing.disableBlocked")).toBeInTheDocument();
  });
  it("selects a mailbox in place without reusing a general link", async () => {
    const pending = vi.fn();
    render(<Harness onPendingChange={pending} />);
    await waitFor(() => expect(mocks.mailboxes).toHaveBeenCalled());
    expect(mocks.links).not.toHaveBeenCalled();
    const folder = await screen.findByRole("checkbox", {name:"Netflix"});
    const range=screen.getByRole("combobox",{name:"sharing.recentMailRange"});
    expect(range).toHaveValue("30");
    await userEvent.selectOptions(range,"360");
    expect(range).toHaveValue("360");
    expect(screen.queryByLabelText(/邮件授权有效期/)).not.toBeInTheDocument();
    await userEvent.click(folder);
    expect(folder).toBeChecked();
    expect(screen.getByRole("combobox", { name: "sharing.mailboxSelection" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "sharing.manageGenericMailbox" })).not.toBeInTheDocument();
    await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false));
    expect(mocks.revoke).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(pending).toHaveBeenLastCalledWith(false);
  });
  it("does not repeat an address when the mailbox display name is identical", async () => {
    mocks.mailboxes.mockResolvedValue({ items: [{ id: "mailbox-16", address: "netflix16@example.com", displayName: "netflix16@example.com" }] });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(await screen.findByRole("combobox", { name: "sharing.mailboxSelection" }));
    expect(screen.getByRole("option", { name: "netflix16@example.com" })).toBeInTheDocument();
    expect(screen.queryByText("netflix16@example.com · netflix16@example.com")).not.toBeInTheDocument();
  });
  it("asks for a folder without creating a general link", async () => {
    const pending = vi.fn();
    mocks.folders.mockResolvedValue({ items: [
      { id: "custom", name: "Netflix", totalCount: 4 },
      { id: "other", name: "Prime Video", totalCount: 7 },
    ] });
    mocks.links.mockResolvedValue({ links: [] });
    render(<Harness onPendingChange={pending} />);
    expect(await screen.findByText("sharing.memberFolders")).toBeInTheDocument();
    const netflix = await screen.findByRole("checkbox", { name: "Netflix" });
    expect(netflix.closest("label")?.textContent).toBe("Netflix");
    const other = screen.getByRole("checkbox", { name: "Prime Video" });
    const user = userEvent.setup();
    await user.click(netflix);
    await user.click(other);
    expect(netflix).toBeChecked();
    expect(other).toBeChecked();
    await user.click(netflix);
    expect(netflix).not.toBeChecked();
    expect(other).toBeChecked();
    await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false));
  });
  it("keeps the platform login account independent when selecting a forwarding mailbox", async () => {
    mocks.mailboxes.mockResolvedValue({ items: [
      { id: "mailbox-16", address: "netflix16@example.com" },
      { id: "forwarded-mailbox", address: "netflix@newszxcn.com" },
    ] });
    const user = userEvent.setup();
    render(<Harness />);
    await waitFor(() => expect(mocks.mailboxes).toHaveBeenCalled());
    await user.click(screen.getByRole("combobox", { name: "sharing.mailboxSelection" }));
    await user.type(screen.getByPlaceholderText("sharing.searchMailbox"), "NEWSZXCN");
    expect(screen.queryByRole("option", { name: "netflix16@example.com" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "netflix@newszxcn.com" }));
    expect(screen.getByLabelText("subscription.familySharing.loginAccount")).toHaveValue("netflix16@example.com");
    expect(screen.getByRole("combobox", { name: "sharing.mailboxSelection" })).toHaveTextContent("netflix@newszxcn.com");
  });
  it("keeps link controls out of the subscription family settings", async () => {
    render(<Harness verificationLink="https://example.com/otp" />);
    await waitFor(() => expect(mocks.mailboxes).toHaveBeenCalled());
    expect(screen.queryByDisplayValue("https://example.com/otp")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "sharing.mailboxSelection" })).toBeInTheDocument();
  });
  it("retains password generation and visibility controls", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByLabelText("subscription.familySharing.password");
    expect(input).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "subscription.familySharing.generatePassword" }));
    expect(input).toHaveAttribute("type", "text");
    expect(input).not.toHaveValue("saved-password");
  });
  it("allows family sharing without a password", () => {
    render(<Harness passwordless />);
    const input = screen.getByLabelText("subscription.familySharing.password");
    expect(input).not.toBeRequired();
    expect(screen.getByText("subscription.familySharing.passwordOptionalHint")).toBeInTheDocument();
  });
  it("loads saved additional information into a visible text field", async () => {
    render(<StrictMode><Harness savedAdditional /></StrictMode>);
    const input = screen.getByLabelText("subscription.familySharing.additionalCredentialValue");
    await waitFor(() => expect(input).toHaveValue("今晚 8 点维护"));
    expect(input).toBeEnabled();
    expect(input).toHaveProperty("type", "text");
    expect(mocks.familyCredentials).toHaveBeenCalledWith("subscription-1");
  });
  it("selects exactly one verification method and matches the existing 2FA account", async () => {
    const user = userEvent.setup(); render(<Harness />);
    await user.click(screen.getByRole("radio", { name: "sharing.totpMethod" }));
    expect(screen.getByRole("radio", { name: "sharing.emailMethod" })).not.toBeChecked();
    expect(await screen.findByText("sharing.totpMatchedNetflix #16")).toBeInTheDocument();
    await user.clear(screen.getByLabelText("subscription.familySharing.loginAccount"));
    await user.type(screen.getByLabelText("subscription.familySharing.loginAccount"), "unmatched@example.com");
    expect(screen.getByText("sharing.totpMissing")).toBeInTheDocument();
  });
  it("shows the account picker immediately below 2FA even with one matching account", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("radio", { name: "sharing.totpMethod" }));
    const picker = screen.getByRole("combobox", { name: "sharing.totpRecord" });
    await waitFor(() => expect(picker).toHaveValue("otp16"));
    expect(picker).toBeEnabled();
    const methods = screen.getByRole("radio", { name: "sharing.totpMethod" }).closest("fieldset")!;
    const password = screen.getByLabelText("subscription.familySharing.password");
    expect(methods.compareDocumentPosition(picker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(picker.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps an explicit selector visible when loading fails or there are no matching accounts", async () => {
    mocks.totpList.mockRejectedValue(new Error("unavailable"));
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("radio", { name: "sharing.totpMethod" }));
    expect(await screen.findByText("sharing.totpLoadError")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "sharing.totpRecord" })).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: "sharing.disabledMethod" }));
    mocks.totpList.mockResolvedValue({ accounts: [] });
    await user.click(screen.getByRole("radio", { name: "sharing.totpMethod" }));
    expect(await screen.findByText("sharing.totpMissing")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "sharing.totpRecord" })).toBeDisabled();
  });

  it("does not choose an arbitrary key when multiple records match", async () => {
    mocks.totpList.mockResolvedValue({ accounts: [1,2].map((number) => ({ id: `otp${number}`, account: "netflix16@example.com", platformName: "Netflix", accountNumber: number, enabled: true })) });
    const user = userEvent.setup(); render(<Harness />);
    await user.click(screen.getByRole("radio", { name: "sharing.totpMethod" }));
    expect(await screen.findByRole("combobox", { name: "sharing.totpRecord" })).toHaveValue("");
  });
  it("keeps credentials and mailbox draft while temporarily choosing no verification sharing", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await waitFor(() => expect(mocks.mailboxes).toHaveBeenCalled());
    await user.click(screen.getByRole("radio", { name: "sharing.disabledMethod" }));
    expect(screen.getByRole("radio", { name: "sharing.disabledMethod" })).toBeChecked();
    expect(screen.queryByRole("combobox", { name: "sharing.mailboxSelection" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("subscription.familySharing.loginAccount")).toHaveValue("netflix16@example.com");
    expect(screen.getByLabelText("subscription.familySharing.password")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "sharing.emailMethod" }));
    expect(screen.getByRole("combobox", { name: "sharing.mailboxSelection" })).toHaveTextContent("netflix16@example.com");
  });
  it("supports clearing a selected shared mailbox", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const mailbox = await screen.findByRole("combobox", { name: "sharing.mailboxSelection" });
    await user.click(mailbox);
    await user.click(screen.getByRole("option", { name: "sharing.mailboxUnselected" }));
    expect(mailbox).toHaveTextContent("sharing.mailboxUnselected");
    expect(screen.getByLabelText("subscription.familySharing.loginAccount")).toHaveValue("netflix16@example.com");
  });
  it("preserves the selected 2FA record while switching through shared inbox", async () => {
    mocks.totpList.mockResolvedValue({ accounts: [1, 2].map((number) => ({ id: `otp${number}`, account: "netflix16@example.com", platformName: "Netflix", accountNumber: number, enabled: true })) });
    const user = userEvent.setup();
    render(<ModeSwitchHarness />);
    expect(await screen.findByRole("combobox", { name: "sharing.totpRecord" })).toHaveValue("otp2");
    await user.click(screen.getByRole("radio", { name: "sharing.emailMethod" }));
    await user.click(screen.getByRole("radio", { name: "sharing.totpMethod" }));
    expect(await screen.findByRole("combobox", { name: "sharing.totpRecord" })).toHaveValue("otp2");
  });
});
