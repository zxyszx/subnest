import { mocks, mockSubscriptionsPageSettings } from "./subscriptions.test-setup";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
// 订阅页测试覆盖筛选、导入导出、分页与卡片交互，防止页面组合层绕过领域 hook 的缓存契约。
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  installPointerCaptureMocks,
  manySubscriptions,
  mockMobileTagFilterMatch,
  renderSubscriptionsPage,
  visibleSubscriptionNames,
} from "./subscriptions.test-support";

describe("Subscriptions desktop workspace", () => {
  beforeAll(installPointerCaptureMocks);
  it("shows the full scrollable index and retains search and edit actions", async () => {
    mockMobileTagFilterMatch(false, 1280);
    mockSubscriptionsPageSettings();
    mocks.useInfiniteSubscriptions.mockReturnValue({ subscriptions: manySubscriptions(30), isPending: false });
    renderSubscriptionsPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "切换到列表" }));
    expect(screen.getByTestId("subscription-workspace-list")).toBeInTheDocument();
    expect(screen.getAllByTestId("subscription-workspace-row")).toHaveLength(30);
    expect(screen.queryByRole("navigation", { name: "分页" })).not.toBeInTheDocument();
    await user.type(screen.getByPlaceholderText("搜索序号、订阅、标签或备注..."), "30");
    expect(screen.getAllByTestId("subscription-workspace-row")).toHaveLength(1);
    expect(screen.getByTestId("subscription-workspace-row")).toHaveTextContent("Service 029");
    await user.click(screen.getByRole("button", { name: "编辑" }));
    expect(mocks.handleEditSubscription).toHaveBeenCalledWith("service-029");
  });
});

describe("Subscriptions tablet page virtualization", () => {
  beforeAll(installPointerCaptureMocks);

  beforeEach(() => {
    mockMobileTagFilterMatch(false, 1000);
    mockSubscriptionsPageSettings();
    mocks.useInfiniteSubscriptions.mockReturnValue({
      subscriptions: manySubscriptions(90),
      isPending: false,
    });
  });

  it("uses one virtualized list model while preserving sorting and filtering", async () => {
    const user = userEvent.setup();
    renderSubscriptionsPage();
    expect(screen.getByTestId("virtualized-subscription-list")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByTestId("subscription-card").length).toBeGreaterThan(0);
    });
    expect(screen.getAllByTestId("subscription-card").length).toBeLessThan(90);
    expect(visibleSubscriptionNames()[0]).toBe("Service 000");
    expect(screen.getAllByTestId("subscription-card-reminder")[0]).toHaveTextContent("5");
    expect(screen.getAllByTestId("subscription-card-reference")[0]).toHaveTextContent("USD");

    await user.click(screen.getByRole("combobox", { name: "排序" }));
    await user.click(await screen.findByRole("option", { name: "序号倒序" }));

    await waitFor(() => {
      expect(visibleSubscriptionNames()[0]).toBe("Service 089");
    });

    await user.type(screen.getByPlaceholderText("搜索序号、订阅、标签或备注..."), "Service 042");

    await waitFor(() => {
      expect(visibleSubscriptionNames()).toEqual(["Service 042"]);
    });
    expect(screen.getByTestId("virtualized-subscription-list")).toBeInTheDocument();
  });

  it("keeps the same virtualized list model when the complete sorted index grows", async () => {
    const firstPageSubscriptions = manySubscriptions(50);
    const nextPageSubscriptions = manySubscriptions(100);
    let queryState = {
      subscriptions: firstPageSubscriptions,
      isPending: false,
    };
    mocks.useInfiniteSubscriptions.mockImplementation(() => queryState);
    const { rerenderSubscriptionsPage } = renderSubscriptionsPage();
    const virtualizedList = screen.getByTestId("virtualized-subscription-list");
    expect(virtualizedList).toBeInTheDocument();
    expect(screen.getAllByTestId("subscription-card").length).toBeLessThan(50);

    queryState = {
      ...queryState,
      subscriptions: nextPageSubscriptions,
    };
    rerenderSubscriptionsPage();
    expect(screen.getByTestId("virtualized-subscription-list")).toBe(virtualizedList);
    expect(screen.getAllByTestId("subscription-card").length).toBeLessThan(100);
  });

  it("does not re-read settings when virtualized rows change on scroll", async () => {
    renderSubscriptionsPage();
    const root = document.getElementById("root");
    if (!root) throw new Error("Expected #root test scroll container");

    await waitFor(() => {
      expect(screen.getAllByTestId("subscription-card").length).toBeGreaterThan(0);
    });
    const settingsCallsAfterMount = mocks.useSettingsEnvelope.mock.calls.length;

    root.scrollTop = 1200;
    fireEvent.scroll(root);

    await waitFor(() => {
      expect(screen.getAllByTestId("subscription-card").length).toBeGreaterThan(0);
    });
    expect(mocks.useSettingsEnvelope).toHaveBeenCalledTimes(settingsCallsAfterMount);
  });
});
