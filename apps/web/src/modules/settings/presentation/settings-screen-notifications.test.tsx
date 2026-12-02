// SettingsScreen 测试保护设置页分区装配、H5 布局契约和 Cloudflare/Docker 差异入口，不验证普通控件细节样式。
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WEBHOOK_HEADERS_PLACEHOLDER, WEBHOOK_PAYLOAD_PLACEHOLDER } from "@/types/subscription";
import {
  createCalendarFeedControllerState,
  createControllerState,
  createUploadedAssetsManagerState,
  mocks,
  renderSettingsScreen,
  SETTINGS_SECTION_IDS,
} from "./settings-screen.test-utils";

describe("SettingsScreen SMTP email settings continued", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })));
    mocks.useSettingsFormController.mockReturnValue(createControllerState());
    mocks.useCalendarFeedSettingsController.mockReturnValue(createCalendarFeedControllerState());
    mocks.useUploadedAssetsManager.mockReturnValue(createUploadedAssetsManagerState());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  it("renders ServerChan config with SendKey input and help link", async () => {
    const user = userEvent.setup();
    const controller = createControllerState({
      settings: {
        enabledChannels: ["telegram", "serverchan"],
        serverchanSendKey: "SCT123456",
      },
    });
    mocks.useSettingsFormController.mockReturnValue(controller);

    renderSettingsScreen();

    expect(screen.getByText("SendKey 已填写")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "配置 Server酱" }));

    expect(screen.getByRole("heading", { name: "Server酱 配置" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Server酱 文档" })).toHaveAttribute("href", "https://sct.ftqq.com/");
    const input = screen.getByLabelText("SendKey");
    expect(input).toHaveValue("SCT123456");
    await user.type(input, "x");
    expect(controller.updateSetting).toHaveBeenLastCalledWith("serverchanSendKey", "SCT123456x");
    expect(screen.getByRole("button", { name: "测试 Server酱 通知" })).toBeEnabled();
  });

  it("renders Webhook examples as placeholders instead of default textarea values", () => {
    mocks.useSettingsFormController.mockReturnValue(createControllerState({
      settings: {
        enabledChannels: ["webhook"],
        webhookUrl: "https://example.com/webhook",
        webhookHeaders: "",
        webhookPayload: "",
      },
    }));

    renderSettingsScreen();

    const headers = screen.getByLabelText("自定义请求头 (JSON格式，可选)");
    const payload = screen.getByLabelText("发送负载 (JSON格式，可选)");

    expect(headers).toHaveValue("");
    expect(headers).toHaveAttribute("placeholder", WEBHOOK_HEADERS_PLACEHOLDER);
    expect(payload).toHaveValue("");
    expect(payload).toHaveAttribute("placeholder", WEBHOOK_PAYLOAD_PLACEHOLDER);
  });

  it("does not show the save bar when there are no unsaved changes", () => {
    renderSettingsScreen();

    expect(screen.queryByText("有未保存更改")).not.toBeInTheDocument();
    expect(document.querySelector(".h5-bottom-bar")).toBeNull();
  });

  it("uses the unified settings layout contract without horizontal gutter workarounds", () => {
    const { container } = renderSettingsScreen();

    const pageLayout = screen.getByTestId("settings-page-layout");
    const content = screen.getByTestId("settings-section-content");
    expect(screen.getByTestId("settings-main")).toHaveClass("flex-1");
    expect(pageLayout).toHaveClass("grid", "min-w-0", "gap-4", "lg:gap-6", "lg:grid-cols-[13rem_minmax(0,1fr)]");
    expect(pageLayout.className).toContain("[--settings-mobile-header-offset:calc(8.25rem+env(safe-area-inset-top))]");
    expect(pageLayout.className).toContain("[--settings-desktop-sticky-top:7rem]");
    expect(pageLayout.className).toContain("[--settings-desktop-section-scroll-offset:var(--settings-desktop-sticky-top)]");
    expect(pageLayout.className).toContain("[--settings-section-scroll-offset:calc(var(--settings-mobile-header-offset)+var(--settings-mobile-sticky-gap)+var(--settings-mobile-header-height)+0.5rem)]");
    expect(pageLayout.className).toContain("lg:[--settings-section-scroll-offset:var(--settings-desktop-section-scroll-offset)]");
    expect(content).toHaveClass("grid", "min-w-0", "gap-4", "lg:gap-5");
    expect(content).not.toHaveClass("lg:overflow-y-auto");
    expect(content.querySelector(".-mx-4")).toBeNull();
    expect(content.querySelector(".overflow-x-auto")).toBeNull();

    SETTINGS_SECTION_IDS.forEach((id) => {
      const section = container.querySelector(`section#${id}`);
      expect(section).toHaveClass(
        "min-w-0",
        "w-full",
        "rounded-lg",
        "border",
        "bg-card",
        "p-4",
        "sm:p-5",
        "scroll-mt-(--settings-section-scroll-offset)",
      );
      expect(section).not.toHaveClass("lg:scroll-mt-24");
      expect(section).not.toHaveClass("p-6");
      if (id === "settings-account") expect(section).not.toHaveClass("hidden");
      else expect(section).toHaveClass("hidden");
    });
  });

  it("shows discard and save actions only when there are unsaved changes", async () => {
    const user = userEvent.setup();
    const controller = createControllerState({
      hasUnsavedChanges: true,
    });
    mocks.useSettingsFormController.mockReturnValue(controller);

    renderSettingsScreen();

    expect(screen.getByText("有未保存更改")).toBeInTheDocument();
    expect(screen.getByTestId("settings-main")).toHaveClass("h5-bottom-bar-space");
    const bottomBar = screen.getByText("有未保存更改").closest(".h5-bottom-bar");
    expect(bottomBar).not.toBeNull();
    await user.click(within(bottomBar as HTMLElement).getByRole("button", { name: "放弃更改" }));
    expect(controller.handleDiscardChanges).toHaveBeenCalled();
    await user.click(within(bottomBar as HTMLElement).getByRole("button", { name: "保存更改" }));
    expect(controller.handleSaveChanges).toHaveBeenCalled();
  });

  it("shows loading state on the save changes button", () => {
    mocks.useSettingsFormController.mockReturnValue(createControllerState({
      hasUnsavedChanges: true,
      isSavingSettings: true,
    }));

    renderSettingsScreen();

    const saveButton = screen.getByRole("button", { name: "保存中..." });
    expect(saveButton).toBeDisabled();
    expect(saveButton).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("button", { name: "保存所有设置" })).not.toBeInTheDocument();
  });
});
