import { ApiError } from "@/lib/api-client";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PublicOnlineTotpPage from "./public-online-totp";

const mocks = vi.hoisted(() => ({
  copy: vi.fn(),
  publicAccount: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("react-router", () => ({ useParams: () => ({ shareKey: "share-key" }) }));
vi.mock("@/services/online-totp-service", () => ({
  onlineTotpService: { publicAccount: mocks.publicAccount },
}));
vi.mock("@/shared/browser/clipboard", () => ({ copyTextToClipboard: mocks.copy }));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: mocks.toastSuccess, error: vi.fn() },
}));
vi.mock("@/hooks/use-system-color-scheme", () => ({ useSystemColorScheme: vi.fn() }));
vi.mock("@/components/subscription-logo", () => ({
  SubscriptionLogo: ({ name }: { name: string }) => <div data-testid="subscription-logo">{name}</div>,
}));
vi.mock("@/i18n/I18nProvider", () => ({
  useI18n: () => ({
    locale: "zh-CN",
    t: (key: string) => ({
      "sharing.copyAccount": "复制账号",
      "sharing.copyFailed": "复制失败",
      "sharing.copyPassword": "复制密码",
      "sharing.copySuccess": "已复制",
      "sharing.expiresAt": "车友到期",
      "sharing.inboxSeat": "车位 2",
      "sharing.password": "密码",
    }[key] ?? key),
  }),
}));

describe("PublicOnlineTotpPage", () => {
  beforeEach(() => {
    mocks.copy.mockReset().mockResolvedValue({ ok: true });
    mocks.toastSuccess.mockReset();
    mocks.publicAccount.mockReset().mockResolvedValue({
      platformName: "PrimeVideo",
      serviceName: "PrimeVideo",
      accountNumber: 5,
      account: "member@example.com",
      logo: null,
      code: "123456",
      validUntil: "2099-01-01T00:00:00.000Z",
    });
  });

  it.each([["SHARING_SEAT_PAUSED", "已停用"], ["SHARING_SEAT_EXPIRED", "续费已到期，请联系管理员续费"]])("hides credentials when access is %s", async (code, message) => {
    mocks.publicAccount.mockRejectedValue(new ApiError(code, 403, undefined, code));
    render(<PublicOnlineTotpPage />);
    expect(await screen.findByRole("heading", { name: message })).toBeVisible();
    expect(screen.queryByRole("button", { name: "复制验证码" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "复制密码" })).not.toBeInTheDocument();
  });

  it("recovers when connectivity returns without duplicate reads", async () => {
    mocks.publicAccount.mockRejectedValueOnce(new ApiError("offline", 0));
    render(<PublicOnlineTotpPage />);
    await screen.findByRole("button", { name: "重新加载" });
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
    expect(await screen.findByRole("button", { name: "复制验证码" })).toBeVisible();
    expect(mocks.publicAccount).toHaveBeenCalledTimes(2);
  });

  it("does not retry a rate limited link when going online", async () => {
    mocks.publicAccount.mockRejectedValue(new ApiError("limit", 429));
    render(<PublicOnlineTotpPage />);
    await screen.findByText("请求过于频繁，请稍后刷新");
    window.dispatchEvent(new Event("online"));
    expect(mocks.publicAccount).toHaveBeenCalledTimes(1);
  });

  it("hides a duplicate service name and shows inline copy confirmation", async () => {
    const user = userEvent.setup();
    render(<PublicOnlineTotpPage />);

    await screen.findByRole("button", { name: "复制验证码" });
    expect(screen.getAllByText("PrimeVideo")).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "复制验证码" }));
    expect(mocks.copy).toHaveBeenCalledWith("123456");
    await waitFor(() => expect(screen.getByRole("button", { name: "复制验证码" })).toHaveTextContent("已复制"));

    await user.click(screen.getByRole("button", { name: "复制账号" }));
    expect(mocks.copy).toHaveBeenCalledWith("member@example.com");
    await waitFor(() => expect(screen.getByRole("button", { name: "复制账号" })).toHaveTextContent("已复制"));
  });

  it("shows seat credentials and copies the password for a seat link", async () => {
    const user = userEvent.setup();
    mocks.publicAccount.mockResolvedValue({
      platformName: "PrimeVideo",
      serviceName: "PrimeVideo",
      accountNumber: 5,
      account: "member@example.com",
      password: "secret-password",
      seat: { number: 2, memberName: "Alice", expiresAt: "2027-10-03" },
      logo: null,
      code: "123456",
      validUntil: "2099-01-01T00:00:00.000Z",
    });
    render(<PublicOnlineTotpPage />);

    expect(await screen.findByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("2027-10-03")).toBeInTheDocument();
    expect(screen.queryByText("支持续费")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "复制密码" }));
    expect(mocks.copy).toHaveBeenCalledWith("secret-password");
  });

  it("shows custom additional information as visible copyable content", async () => {
    const user = userEvent.setup();
    mocks.publicAccount.mockResolvedValue({
      platformName: "PrimeVideo",
      serviceName: "PrimeVideo",
      accountNumber: 5,
      account: "member@example.com",
      additionalCredential: { name: "最近通知", value: "今晚 8 点维护" },
      seat: { number: 2, memberName: "Alice", expiresAt: "2027-10-03" },
      logo: null,
      code: "123456",
      validUntil: "2099-01-01T00:00:00.000Z",
    });
    render(<PublicOnlineTotpPage />);

    expect(await screen.findByText("最近通知")).toBeInTheDocument();
    expect(screen.getByText("今晚 8 点维护")).toBeVisible();
    expect(screen.queryByRole("button", { name: "显示附加信息" })).not.toBeInTheDocument();

    await user.click(screen.getByText("今晚 8 点维护").closest("button")!);
    expect(mocks.copy).toHaveBeenCalledWith("今晚 8 点维护");
  });
});
