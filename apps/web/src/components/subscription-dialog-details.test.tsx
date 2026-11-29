import { makeSubscription, setupUser } from "./subscription-dialog.test-setup";
// 订阅弹窗测试覆盖新增/编辑状态机、默认货币同步和 date-only 自动推算边界。
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { assertDateOnly } from "@/lib/time/date-only";
import type { Subscription } from "@/types/subscription";
import { SubscriptionDialog } from "./subscription-dialog";

describe("SubscriptionDialog continued", () => {

  it("keeps explicit reminder days when editing historical subscriptions", () => {
    render(
      <TooltipProvider delayDuration={0}>
        <SubscriptionDialog
          loadingPreview={null}
          mode="edit"
          open
          onOpenChange={vi.fn()}
          onSubmit={vi.fn()}
          subscription={makeSubscription({ reminderDays: 30 })}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("combobox", { name: "到期提醒" })).toHaveTextContent("提前 30 天");
  });

  it("shows inherited reminder selections when editing inherited subscriptions", () => {
    render(
      <TooltipProvider delayDuration={0}>
        <SubscriptionDialog
          loadingPreview={null}
          mode="edit"
          open
          onOpenChange={vi.fn()}
          onSubmit={vi.fn()}
          subscription={makeSubscription({ reminderDays: -1 })}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("combobox", { name: "到期提醒" })).toHaveTextContent("默认值从设置中获取（提前 5 天）");
  });

  it("shows disabled reminders and hides repeat reminder controls when editing quiet subscriptions", () => {
    render(
      <TooltipProvider delayDuration={0}>
        <SubscriptionDialog
          loadingPreview={null}
          mode="edit"
          open
          onOpenChange={vi.fn()}
          onSubmit={vi.fn()}
          subscription={makeSubscription({ reminderDays: -2, repeatReminderEnabled: true })}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("switch", { name: "到期提醒" })).not.toBeChecked();
    expect(screen.queryByRole("combobox", { name: "到期提醒" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("重复提醒")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "间隔" })).not.toBeInTheDocument();
  });

  it("opens the date picker on the month of the selected field value", async () => {
    const user = setupUser();
    const subscription: Subscription = {
      id: "sub-1",
      name: "OpenAI",
      logo: undefined,
      price: "20",
      currency: "USD",
      billingCycle: "monthly",
      customDays: undefined,
      customCycleUnit: undefined,
      category: "productivity",
      status: "active",
      publicHidden: false,
      pinned: false,
      paymentMethod: "alipay",
      startDate: assertDateOnly("2026-04-16"),
      nextBillingDate: assertDateOnly("2026-05-16"),
      autoRenew: false,
      autoCalculateNextBillingDate: false,
      trialEndDate: undefined,
      website: undefined,
      notes: undefined,
      reminderDays: 3,
      tags: [],
      repeatReminderEnabled: true,
      repeatReminderInterval: "1h",
      repeatReminderWindow: "72h",
      extra: {},
    };

    render(
      <TooltipProvider delayDuration={0}>
        <SubscriptionDialog
          loadingPreview={null}
          mode="edit"
          open
          onOpenChange={vi.fn()}
          onSubmit={vi.fn()}
          subscription={subscription}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: /2026年4月16日/ }));
    expect(await screen.findByRole("button", { name: "2026年" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "四月" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /2026年4月16日.*selected/ })).toBeInTheDocument();
  });

  it("shows an inline error for historical subscriptions whose renewal date is before the start date", async () => {
    const user = setupUser();
    const onSubmit = vi.fn();

    render(
      <TooltipProvider delayDuration={0}>
        <SubscriptionDialog
          loadingPreview={null}
          mode="edit"
          open
          onOpenChange={vi.fn()}
          onSubmit={onSubmit}
          subscription={makeSubscription({
            startDate: assertDateOnly("2026-05-14"),
            nextBillingDate: assertDateOnly("2026-05-13"),
            autoCalculateNextBillingDate: false,
          })}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(screen.getByText("到期日期不能早于开始日期")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("disables manual renewal dates before the selected start date", async () => {
    const user = setupUser();

    render(
      <TooltipProvider delayDuration={0}>
        <SubscriptionDialog
          loadingPreview={null}
          mode="edit"
          open
          onOpenChange={vi.fn()}
          onSubmit={vi.fn()}
          subscription={makeSubscription({
            startDate: assertDateOnly("2026-05-14"),
            nextBillingDate: assertDateOnly("2026-05-20"),
            autoCalculateNextBillingDate: false,
          })}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: /2026年5月20日/ }));
    expect(await screen.findByRole("button", { name: "五月" })).toBeInTheDocument();
    const calendar = screen.getByRole("grid");
    expect(within(calendar).getByRole("button", { name: /2026年5月13日/ })).toBeDisabled();
    expect(within(calendar).getByRole("button", { name: /2026年5月14日/ })).not.toBeDisabled();
  });

  it("shows website and notes fields for an edited subscription", async () => {
    const user = setupUser();
    render(
      <TooltipProvider delayDuration={0}>
        <SubscriptionDialog
          loadingPreview={null}
          mode="edit"
          open
          onOpenChange={vi.fn()}
          onSubmit={vi.fn()}
          subscription={makeSubscription({
            website: "https://billing.example.com",
            notes: "团队年度订阅",
          })}
        />
      </TooltipProvider>,
    );
    await user.click(screen.getByRole("tab", { name: "网站与备注" }));
    expect(screen.getByLabelText("网站")).toHaveValue("https://billing.example.com");
    expect(screen.getByLabelText("备注")).toHaveValue("团队年度订阅");
  });

  it("reuses existing tags and creates new tags when editing", async () => {
    const user = setupUser();
    const onSubmit = vi.fn();

    render(
      <TooltipProvider delayDuration={0}>
        <SubscriptionDialog
          loadingPreview={null}
          mode="edit"
          open
          onOpenChange={vi.fn()}
          onSubmit={onSubmit}
          subscription={makeSubscription({ tags: ["Infra"] })}
          availableTags={["Security", "Docs", "Infra"]}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("tab", { name: "网站与备注" }));
    const tagInput = screen.getByLabelText("标签");
    expect(screen.getByText("Infra")).toBeInTheDocument();

    await user.click(tagInput);
    await user.click(await screen.findByText("Security"));
    const refreshedTagInput = screen.getByLabelText("标签");
    await user.type(refreshedTagInput, "AI");
    expect(refreshedTagInput).toHaveValue("AI");
    await user.keyboard("{Enter}");
    await user.type(refreshedTagInput, "Infra");
    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      tags: ["Infra", "Security", "AI"],
    }));
  });

  it("commits pending tag text when submitting without Enter", async () => {
    const user = setupUser();
    const onSubmit = vi.fn();

    render(
      <TooltipProvider delayDuration={0}>
        <SubscriptionDialog
          loadingPreview={null}
          mode="edit"
          open
          onOpenChange={vi.fn()}
          onSubmit={onSubmit}
          subscription={makeSubscription({ tags: ["Infra"] })}
          availableTags={["Infra"]}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("tab", { name: "网站与备注" }));
    await user.type(screen.getByLabelText("标签"), "AI");
    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      tags: ["Infra", "AI"],
    }));
  });

  it("removes an edited tag chip before submitting", async () => {
    const user = setupUser();
    const onSubmit = vi.fn();

    render(
      <TooltipProvider delayDuration={0}>
        <SubscriptionDialog
          loadingPreview={null}
          mode="edit"
          open
          onOpenChange={vi.fn()}
          onSubmit={onSubmit}
          subscription={makeSubscription({ tags: ["Infra", "Security"] })}
          availableTags={["Infra", "Security"]}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("tab", { name: "网站与备注" }));
    await user.click(screen.getByRole("button", { name: "移除标签 Infra" }));
    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      tags: ["Security"],
    }));
  });

  it("submits editable website and notes without leaking read-model identity", async () => {
    const user = setupUser();
    const onSubmit = vi.fn();

    render(
      <TooltipProvider delayDuration={0}>
        <SubscriptionDialog
          loadingPreview={null}
          mode="edit"
          open
          onOpenChange={vi.fn()}
          onSubmit={onSubmit}
          subscription={makeSubscription({
            id: "sub-edit-website-notes",
            website: "https://old.example.com",
            notes: "旧备注",
          })}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("tab", { name: "网站与备注" }));
    await user.clear(screen.getByLabelText("网站"));
    await user.type(screen.getByLabelText("网站"), "https://new.example.com");
    await user.clear(screen.getByLabelText("备注"));
    await user.type(screen.getByLabelText("备注"), "新备注");
    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      website: "https://new.example.com",
      notes: "新备注",
    }));
    expect(onSubmit.mock.calls[0]?.[0]).not.toHaveProperty("id");
  });
});
