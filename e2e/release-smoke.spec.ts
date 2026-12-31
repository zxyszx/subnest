import type { Page } from "@playwright/test";
import { expect, installE2EPageGuards, test } from "./support/test";
import { loginThroughProductUI } from "./support/auth";
import { createProductSubscriptionSeed, createAdminManagedUser, deleteProductSubscriptionsByName, updateProductSettings } from "./support/product-api";
import { subscriptionCard, uniqueE2EName } from "./support/subscriptions";
import { createStoredZip } from "./support/zip";

test("general inbox links require folders and provide seat-scoped member links", async ({ page }, testInfo) => {
  let enabled = true;
  const account = { id: "inbox-account", subscription: { id: "inbox-subscription", name: "Netflix", platformName: "Netflix", logo: null, status: "active" }, name: "Netflix", accountNumber: 17, loginAccount: "shared@example.test", hasPassword: true, verificationLink: null, familySharingEnabled: true, monthlyCost: "10", currency: "CNY", nextBillingDate: "2099-01-01", paymentMethod: null, cardLast4: null, capacity: 5, occupiedSeats: 0, monthlyRevenue: "0", monthlyRevenueByCurrency: {}, outstandingAmount: "0", monthlyProfit: -10, status: "active", notes: null, createdAt: "2026-01-01" };
  const seats = [1, 2].map((number) => ({ id: `seat-${number}`, seatNumber: number, memberName: `Member ${number}`, contact: null, contactType: null, monthlyPrice: "5", currency: "CNY", billingMonths: 1, startDate: "2026-01-01", expiresAt: "2099-01-01", status: "active", notes: null, currentReceivable: null }));
  type Link = { id: string; seatId: string | null; shortUrl: string; mailboxId: string; mailboxAddress: string; folderIds: string[]; windowMinutes: number; expiresAt: string | null; status: string; createdAt: string; updatedAt: string };
  let links: Link[] = [];
  const revoked: string[] = [];
  await page.route("**/api/app/admin/newszxcn**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const data = path.endsWith("/mailboxes") ? { items: [{ id: "inbox-mailbox", address: "shared@example.test" }] } : path.endsWith("/folders") ? { items: [{ id: "inbox", name: "Inbox", role: "inbox" }] } : { integration: { baseUrl: "https://mail.newszxcn.com", tokenMask: "masked", tokenSet: true } };
    await route.fulfill({ json: { ok: true, data } });
  });
  await page.route("**/api/app/sharing/accounts**", async (route) => {
    const activeGeneric = links.find((link) => !link.seatId && link.status === "active");
    const currentAccount = { ...account, familySharingEnabled: enabled, verificationLink: activeGeneric?.shortUrl ?? null, occupiedSeats: seats.length };
    if (new URL(route.request().url()).pathname.endsWith(`/${account.id}`)) await route.fulfill({ json: { ok: true, data: { account: currentAccount, seats, totals: { monthlyRevenue: "10", contractedRevenue: "10", collectedRevenue: "10", outstandingAmount: "0", monthlyProfit: 0 } } } });
    else await route.fulfill({ json: { ok: true, data: { accounts: [currentAccount], total: 1 } } });
  });
  await page.route("**/api/app/admin/shared-inbox-links**", async (route) => {
    if (route.request().method() === "DELETE") {
      const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
      revoked.push(id); links = links.map((link) => link.id === id ? { ...link, status: "revoked" } : link);
      await route.fulfill({ json: { ok: true, data: {} } });
    } else if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { replaceLinkId?: string; seatId?: string; folderIds: string[]; windowMinutes: number };
      expect(body.folderIds).toEqual(["inbox"]);
      if (body.replaceLinkId) { revoked.push(body.replaceLinkId); links = links.map((link) => link.id === body.replaceLinkId ? { ...link, status: "revoked" } : link); }
      const suffix = body.seatId ?? "general";
      const link: Link = { id: `${suffix}-${links.length}`, seatId: body.seatId ?? null, shortUrl: `http://127.0.0.1:45173/s/${suffix}-${links.length}`, mailboxId: "inbox-mailbox", mailboxAddress: account.loginAccount, folderIds: body.folderIds, windowMinutes: body.windowMinutes, expiresAt: body.seatId ? "2099-01-01T23:59:00.000Z" : null, status: "active", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
      links.unshift(link);
      await route.fulfill({ status: 201, json: { ok: true, data: { link } } });
    } else await route.fulfill({ json: { ok: true, data: { links } } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/shared-inboxes");
  await expect(page.getByRole("button", { name: "车位链接", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "管理分享", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "管理共享收件箱" });
  await expect(dialog.getByRole("button", { name: "开启分享", exact: true })).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "开启分享", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "重置链接", exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "重置链接", exact: true }).click();
  const resetConfirmation = page.getByRole("alertdialog", { name: "确认重置链接？" });
  await expect(resetConfirmation).toBeVisible();
  await resetConfirmation.getByRole("button", { name: "确认", exact: true }).click();
  await expect.poll(() => revoked).toEqual(["general-0"]);
  await expect(dialog.getByRole("button", { name: "重置链接", exact: true })).toBeEnabled();
  await dialog.screenshot({ path: testInfo.outputPath("general-inbox-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1)).toBe(true);
  await dialog.screenshot({ path: testInfo.outputPath("general-inbox-mobile.png") });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/sharing");
  await page.getByRole("button", { name: /^账号资料 ·/ }).click();
  await page.getByRole("dialog", { name: "管理车友", exact: true }).getByRole("button", { name: "辅助验证", exact: true }).click();
  const view = page.getByRole("dialog", { name: "辅助验证", exact: true });
  await expect(view.locator("input[readonly]").first()).toHaveValue(links[0]!.shortUrl);
  await expect(view.getByRole("button", { name: "生成链接", exact: true })).toHaveCount(2);
  await view.getByRole("button", { name: "生成链接", exact: true }).first().click();
  await expect(view.locator("[data-seat-links-table]").getByRole("button", { name: "复制链接", exact: true })).toBeVisible();
  expect(links.find((link) => link.seatId === "seat-1")).toMatchObject({ folderIds: ["inbox"], windowMinutes: 30 });
  await view.screenshot({ path: testInfo.outputPath("seat-inbox-links-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  const seatScrollArea = view.locator("[data-seat-links-scroll]").first();
  expect(await seatScrollArea.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await expect(seatScrollArea).toHaveCSS("overflow-y", "auto");
  await expect(seatScrollArea.locator("[data-seat-links-cards]")).toBeVisible();
  await expect.poll(() => seatScrollArea.evaluate(element => {
    element.scrollTop = element.scrollHeight;
    return element.clientHeight > 0 && (element.scrollHeight <= element.clientHeight || element.scrollTop > 0);
  })).toBe(true);
  await view.screenshot({ path: testInfo.outputPath("seat-inbox-links-mobile.png") });
  await view.locator("[data-dialog-close]").click();
  enabled = false;
  links = links.map((link) => ({ ...link, status: "revoked" }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await page.getByRole("button", { name: /^账号资料 ·/ }).click();
  await page.getByRole("dialog", { name: "管理车友", exact: true }).getByRole("button", { name: "辅助验证", exact: true }).click();
  await expect(view.getByRole("heading", { name: "未设置验证码链接" })).toBeVisible();
  await expect(view.locator("input[readonly]")).toHaveCount(0);
  await view.locator("[data-dialog-close]").click();
});

test.describe("release smoke", () => {
  // Release smoke 共享 setup 产出的唯一管理员库状态；串行执行能避免导入、设置和账号安全旅程互相抢会话。
  test.describe.configure({ mode: "serial" });

  test("release smoke @release keeps the initialized admin session usable", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("月均支出")).toBeVisible();

    await page.goto("/subscriptions");
    await expect(page.getByRole("heading", { name: "订阅列表" })).toBeVisible();

    await page.goto("/settings");
    await expect(page.getByTestId("settings-current-section-header").getByRole("heading", { name: "账户设置" })).toBeVisible();
  });

  test("release smoke @release restores a Renewlet ZIP export", async ({ page }, testInfo) => {
    const subscriptionName = uniqueE2EName(testInfo, "Release Zip Restore");
    try {
      // 最小 Renewlet ZIP 仍包含 manifest，守住真实导入恢复契约，而不是只测裸 JSON happy path。
      const zip = createStoredZip([
        {
          name: "data.json",
          content: JSON.stringify(createRenewletExport(subscriptionName)),
        },
        {
          name: "manifest.json",
          content: JSON.stringify({
            kind: "renewlet-export",
            schemaVersion: 1,
            exportedAt: "2026-08-05T00:00:00.000Z",
            subscriptions: 1,
            assets: 0,
            missingAssets: [],
          }),
        },
      ]);

      await page.goto("/subscriptions");
      await expect(page.getByRole("heading", { name: "订阅列表" })).toBeVisible();
      await page.getByRole("button", { name: "导入数据" }).click();

      const dialog = page.getByRole("dialog", { name: "导入数据" });
      await expect(dialog).toBeVisible();
      const previewResponsePromise = page.waitForResponse((response) =>
        response.url().includes("/api/app/import/preview") && response.request().method() === "POST",
      );
      await dialog.locator('input[type="file"]').setInputFiles({
        name: "renewlet-release-smoke.zip",
        mimeType: "application/zip",
        buffer: zip,
      });
      const previewResponse = await previewResponsePromise;
      expect(previewResponse.ok(), await previewResponse.text()).toBe(true);
      await expect(dialog.getByRole("heading", { name: "预览结果" })).toBeVisible();
      await expect(dialog.getByText(subscriptionName)).toBeVisible();

      const applyResponsePromise = page.waitForResponse((response) =>
        response.url().includes("/api/app/import/apply") && response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "执行导入" }).click();
      const applyResponse = await applyResponsePromise;
      expect(applyResponse.ok(), await applyResponse.text()).toBe(true);
      await expect(dialog).toBeHidden();
      await page.keyboard.press("/");
      await page.getByRole("searchbox").fill(subscriptionName);
      await expect(subscriptionCard(page, subscriptionName)).toBeVisible();
    } finally {
      await deleteProductSubscriptionsByName(page, [subscriptionName]);
    }
  });

  test("release smoke @release imports an AI mocked SSE draft through preview", async ({ page }, testInfo) => {
    const subscriptionName = uniqueE2EName(testInfo, "Release AI Draft");
    try {
      await page.goto("/");
      await expect(page.getByText("月均支出")).toBeVisible();
      await updateProductSettings(page, {
        aiRecognition: {
          providerType: "openai",
          transportProtocol: "openai-chat",
          model: "gpt-5-mini",
          modelInputMode: "manual",
          baseUrl: "",
          apiKey: "sk-e2e-mocked",
          defaultThinkingControl: null,
        },
      });
      await page.reload();
      await installAIRecognitionSSEMock(page, subscriptionName);

      await page.goto("/subscriptions");
      await expect(page.getByRole("heading", { name: "订阅列表" })).toBeVisible();
      await page.getByRole("button", { name: "AI 识别添加" }).click();

      const dialog = page.getByRole("dialog", { name: "AI 识别订阅" });
      await expect(dialog).toBeVisible();
      await dialog.getByPlaceholder("粘贴记事本、备忘录或从 Excel 复制出的订阅列表...").fill(`${subscriptionName} USD 18 monthly 2026-09-05`);

      const streamResponsePromise = page.waitForResponse((response) =>
        response.url().includes("/api/app/ai/subscriptions/recognize/stream") && response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "生成订阅草稿" }).click();
      const streamResponse = await streamResponsePromise;
      expect(streamResponse.ok(), await streamResponse.text()).toBe(true);
      await expect(dialog.getByRole("heading", { name: "识别草稿" })).toBeVisible();
      await expect(dialog.getByText(subscriptionName)).toBeVisible();

      const previewResponsePromise = page.waitForResponse((response) =>
        response.url().includes("/api/app/import/preview") && response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "生成导入预览" }).click();
      const previewResponse = await previewResponsePromise;
      expect(previewResponse.ok(), await previewResponse.text()).toBe(true);
      await expect(dialog.getByRole("heading", { name: "预览结果" })).toBeVisible();

      const applyResponsePromise = page.waitForResponse((response) =>
        response.url().includes("/api/app/import/apply") && response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "确认添加" }).click();
      const applyResponse = await applyResponsePromise;
      expect(applyResponse.ok(), await applyResponse.text()).toBe(true);
      await expect(dialog).toBeHidden();
      await page.keyboard.press("/");
      await page.getByRole("searchbox").fill(subscriptionName);
      await expect(subscriptionCard(page, subscriptionName)).toBeVisible();
    } finally {
      await deleteProductSubscriptionsByName(page, [subscriptionName]);
    }
  });

  test("release smoke @release changes a managed user password and signs in again", async ({ page, browser, baseURL }, testInfo) => {
    const suffix = uniqueE2EName(testInfo, "release-user").toLowerCase();
    const email = `${suffix}@example.com`;
    const initialPassword = "password123";
    const nextPassword = "password456";

    await page.goto("/");
    await expect(page.getByText("月均支出")).toBeVisible();
    await createAdminManagedUser(page, {
      name: "Release User",
      email,
      password: initialPassword,
    });

    const userContext = await browser.newContext({
      baseURL: baseURL ?? "http://127.0.0.1:45173",
      locale: "zh-CN",
      // 新用户旅程必须从空浏览器态开始；继承管理员 storageState 会把改密测试伪装成已登录。
      storageState: { cookies: [], origins: [] },
      timezoneId: "Asia/Shanghai",
    });
    const userPage = await userContext.newPage();
    const userPageGuards = await installE2EPageGuards(userPage);
    try {
      await loginThroughProductUI(userPage, email, initialPassword);
      await changeCurrentUserPassword(userPage, initialPassword, nextPassword);
      await logoutThroughProductUI(userPage);
      await loginThroughProductUI(userPage, email, nextPassword);
      await changeCurrentUserPassword(userPage, nextPassword, initialPassword);
    } finally {
      try {
        await userPageGuards.close();
      } finally {
        await userContext.close();
      }
    }

    await page.goto("/settings");
    await expect(page.getByTestId("settings-current-section-header").getByRole("heading", { name: "账户设置" })).toBeVisible();
  });
});

function createRenewletExport(subscriptionName: string) {
  // 这里构造的是导入 wire fixture；字段保持和 shared import schema 对齐，避免 release smoke 依赖当前表单默认值。
  return {
    kind: "renewlet-export",
    schemaVersion: 1,
    exportedAt: "2026-08-05T00:00:00.000Z",
    data: {
      subscriptions: [{
        id: `rel_${subscriptionName.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 60)}`,
        name: subscriptionName,
        price: "18",
        currency: "USD",
        billingCycle: "monthly",
        category: "developer_tools",
        status: "active",
        pinned: false,
        publicHidden: false,
        startDate: "2026-08-01",
        nextBillingDate: "2026-09-01",
        autoRenew: false,
        autoCalculateNextBillingDate: true,
        tags: ["release-smoke"],
        reminderDays: 3,
        repeatReminderEnabled: false,
        repeatReminderInterval: "1h",
        repeatReminderWindow: "72h",
        extra: {},
      }],
      assets: [],
    },
  };
}

async function installAIRecognitionSSEMock(page: Page, subscriptionName: string) {
  // Release E2E 只验证 Renewlet SSE 消费和导入状态机；第三方 AI provider 必须 mock，避免 tag 发布依赖外部密钥或配额。
  await page.route("**/api/app/ai/subscriptions/recognize/stream", async (route) => {
    const response = createAIRecognitionResponse(subscriptionName);
    const events = [
      { type: "recognition/progress", stage: "model-start" },
      { type: "recognition/partial", subscriptionsSeen: 1, warningsSeen: 0 },
      { type: "recognition/final", response },
    ];
    await route.fulfill({
      status: 200,
      headers: {
        "cache-control": "no-cache",
        "content-type": "text/event-stream; charset=utf-8",
      },
      body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
    });
  });
}

function createAIRecognitionResponse(subscriptionName: string) {
  return {
    providerType: "openai",
    transportProtocol: "openai-chat",
    model: "gpt-5-mini",
    subscriptions: [{
      name: subscriptionName,
      price: "18",
      currency: "USD",
      billingCycle: "monthly",
      customDays: null,
      customCycleUnit: null,
      oneTimeTermCount: null,
      oneTimeTermUnit: null,
      category: "developer_tools",
      status: "active",
      paymentMethod: null,
      startDate: "2026-08-01",
      nextBillingDate: "2026-09-05",
      autoCalculateNextBillingDate: true,
      trialEndDate: null,
      website: null,
      notes: { value: "Release smoke subscription recognized from mocked billing text.", source: "suggested" },
      tags: ["release-smoke"],
      reminderDays: null,
      repeatReminderEnabled: null,
      repeatReminderInterval: null,
      repeatReminderWindow: null,
      confidence: "high",
      warnings: [],
    }],
    warnings: [],
    diagnostics: {
      schemaVersion: "1",
      promptVersion: "release-smoke",
      schemaName: "release-smoke",
      prompt: {
        system: { value: "", truncated: false },
        user: { value: "", truncated: false },
      },
      output: {
        rawModelText: null,
        rawObjectJson: null,
      },
      request: {
        providerType: "openai",
        transportProtocol: "openai-chat",
        model: "gpt-5-mini",
        thinkingControl: null,
        maxOutputTokens: 4096,
        textCharCount: 0,
        images: [],
      },
      response: {
        usage: null,
        finishReason: null,
        providerMetadata: null,
      },
    },
  };
}

async function changeCurrentUserPassword(page: Page, currentPassword: string, newPassword: string) {
  await page.goto("/settings");
  await expect(page.getByTestId("settings-current-section-header").getByRole("heading", { name: "账户设置" })).toBeVisible();
  await page.getByRole("button", { name: "修改密码" }).click();
  const dialog = page.getByRole("dialog", { name: "修改密码" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("当前密码", { exact: true }).fill(currentPassword);
  await dialog.getByLabel("新密码", { exact: true }).fill(newPassword);
  await dialog.getByLabel("确认密码", { exact: true }).fill(newPassword);

  const passwordResponsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/app/account/password") && response.request().method() === "PUT",
  );
  await dialog.getByRole("button", { name: "保存新密码" }).click();
  const passwordResponse = await passwordResponsePromise;
  expect(passwordResponse.ok(), await passwordResponse.text()).toBe(true);
  await expect(dialog).toBeHidden();
}

async function logoutThroughProductUI(page: Page) {
  const logoutResponsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/app/auth/logout") && response.request().method() === "POST",
  );
  await page.getByTestId("account-menu-trigger").locator("visible=true").click();
  await page.getByRole("menuitem", { name: "退出登录" }).click();
  const logoutResponse = await logoutResponsePromise;
  expect(logoutResponse.ok(), await logoutResponse.text()).toBe(true);
  await expect(page).toHaveURL(/\/login(?:\?.*)?$/);
}


test("release smoke @release task windows stay centered and do not stack", async ({ page }, testInfo) => {
  const name = uniqueE2EName(testInfo, "task-window");
  await page.goto("/subscriptions");
  await createProductSubscriptionSeed(page, {
    name, price: "10", currency: "CNY", billingCycle: "monthly",
    startDate: "2026-11-01", nextBillingDate: "2099-01-01",
    autoCalculateNextBillingDate: false,
    familySharing: { enabled: true, loginAccount: `${name}@example.test`, capacity: 2 },
  });
  try {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/sharing");
      const account = page.getByTestId("sharing-mobile-account").filter({ hasText: name });
      await account.getByRole("button", { name: /^账号资料 ·/ }).click();
      const parent = page.getByRole("dialog", { name: "管理车友", exact: true });
      await expect(parent).toBeVisible();
      const rect = await parent.boundingBox();
      expect(rect).not.toBeNull();
      expect(Math.abs(rect!.x + rect!.width / 2 - width / 2)).toBeLessThan(3);
      await parent.getByRole("button", { name: "添加成员", exact: true }).first().click();
      const editor = page.getByRole("dialog", { name: /^添加成员/ });
      await expect(editor).toBeVisible();
      await expect(parent).toBeHidden();
      await expect(page.locator("[data-modal-content][data-modal-front]:visible")).toHaveCount(1);
      await expect(page.locator("[data-modal-overlay][data-modal-front]:visible")).toHaveCount(1);
      await editor.getByRole("combobox").first().click();
      await expect(page.getByRole("listbox")).toBeVisible();
      await expect(editor.locator("[data-mobile-overlay-backdrop]")).toHaveCount(0);
      await page.getByRole("option").first().click();
      await expect(page.getByRole("listbox")).toBeHidden();
      await expect(editor.getByRole("heading", { name: /^添加成员/ })).toBeVisible();
      await expect(editor).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`task-window-${width}.png`) });
      await editor.getByRole("button", { name: "取消", exact: true }).first().click();
      await expect(parent).toBeVisible();
      await expect(page.locator("[data-modal-content][data-modal-front]:visible")).toHaveCount(1);
      await parent.getByRole("button", { name: "取消", exact: true }).click();
      await expect(page.locator("[data-modal-content]:visible")).toHaveCount(0);
    }
  } finally {
    await deleteProductSubscriptionsByName(page, [name]);
  }
});

test("funds records balances, pools subscriptions and adapts to mobile", async ({ page }, testInfo) => {
  await page.goto("/funds");
  const today = new Date().toISOString().slice(0, 10);
  const names = ["Video", "Music"].map(name => uniqueE2EName(testInfo, name));
  try {
    for (const name of names) {
      await createProductSubscriptionSeed(page, {
        name, price: "14750", currency: "NGN", paymentMethod: "gomoney",
        startDate: today, nextBillingDate: today, autoRenew: false,
      });
    }
    await page.reload();
    const row = page.locator("article").filter({ hasText: "gomoney" }).filter({ hasText: "NGN" });
    await expect(row).toContainText("29,500");
    await row.getByRole("button", { name: "录入余额" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("spinbutton").first().fill("500");
    await dialog.getByRole("button", { name: "保存" }).click();
    await expect(row).toContainText("29,000");
    for (const width of [1340, 375]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `test-results/funds-${width}.png`, fullPage: true });
    }
    await expect(row.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    await row.getByRole("button", { name: /gomoney/i }).click();
    await expect(row).toContainText("-14,250");
    await row.getByRole("button", { name: /编辑/ }).first().click();
    await expect(dialog.getByRole("status").filter({ hasText: "账面余额" })).toContainText("NGN");
    await expect(dialog.getByRole("status").filter({ hasText: "账面余额" })).toContainText("500");
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    await page.getByRole("button", { name: "按币种汇总" }).click();
    await page.getByRole("button", { name: /gomoney.*29,000/i }).click();
    await dialog.getByRole("spinbutton").first().fill("12");
    await dialog.getByRole("button", { name: /填入补款金额/ }).click();
    await expect(dialog.getByRole("spinbutton").first()).toHaveValue("29000");
    await page.keyboard.press("Escape");
    await row.getByRole("button", { name: "充值" }).click();
    await dialog.getByRole("button", { name: "保存" }).click();
    await expect(row).toContainText("充足");
    await page.goto("/funds?period=week&filter=short");
    await expect(page.getByRole("button", { name: /需补款/ })).toHaveAttribute("aria-pressed", "true");
    await expect(row).toHaveCount(0);
    await page.goto("/funds");
    await expect(row).toContainText("充足");
  } finally {
    await deleteProductSubscriptionsByName(page, names);
  }
});

test("funds finds unbound subscriptions, edits them and retains next-month links", async ({ page }, testInfo) => {
  await page.goto("/funds");
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 5)).toISOString().slice(0, 10);
  const name = uniqueE2EName(testInfo, "Future");
  const other = uniqueE2EName(testInfo, "Other account");
  try {
    await createProductSubscriptionSeed(page, {
      name, price: "1100", currency: "PHP", startDate: today, nextBillingDate: next, autoRenew: false,
    });
    await createProductSubscriptionSeed(page, {
      name: other, price: "12", currency: "USD", paymentMethod: "paypal", startDate: today, nextBillingDate: today,
    });
    await page.reload();
    await page.getByRole("button", { name: /未绑定支付方式/ }).click();
    await page.getByRole("searchbox").fill(name);
    await expect(page.getByText(name, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "绑定支付方式", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("#edit-paymentMethod").click({ timeout: 10000 });
    await page.getByRole("option", { name: "借记卡" }).click();
    await dialog.getByRole("button", { name: "保存修改" }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByText(name, { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: /全部账户/ }).click();
    await page.getByRole("searchbox").fill(name);
    const row = page.locator("article").filter({ hasText: "借记卡" });
    await row.getByRole("button", { name: /借记卡/ }).click();
    await expect(row).toContainText(name);
    await expect(row).toContainText("本期无扣款");
    await page.getByRole("button", { name: "下月", exact: true }).click();
    await expect(row).toContainText("1,100");
    await expect(row).not.toContainText("本期无扣款");
    await page.getByRole("searchbox").clear();
    await page.getByRole("combobox", { name: "币种", exact: true }).click();
    await page.getByRole("option", { name: "PHP", exact: true }).click();
    await expect(page.getByRole("button", { name: /全部账户/ })).toHaveText("全部账户1");
    await page.getByRole("button", { name: /^待录余额\s*1$/ }).click();
    await expect(page.locator("article")).toHaveCount(1);
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: /借记卡/ }).click();
    for (const width of [320, 768, 1340]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  } finally {
    await deleteProductSubscriptionsByName(page, [name, other]);
  }
});
