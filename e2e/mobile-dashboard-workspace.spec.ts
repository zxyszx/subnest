import { expect, test } from "./support/test";
import {
  createProductSubscriptionSeed,
  deleteProductSubscriptionsByName,
} from "./support/product-api";
import { mkdir } from "node:fs/promises";
import { expectNoHorizontalOverflow } from "./support/layout";

for (const mode of ["light", "dark"] as const) {
  test(`interface styles render in ${mode} mode and persist after reload`, async ({ page }, testInfo) => {
    const mobile = testInfo.project.name === "mobile";
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 2560, height: 1402 });
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("subnest_interface_style", "classic"));
    await page.reload();
    await expect(page.getByRole("heading", { name: "续费提醒" })).toBeVisible();
    const root = page.locator("html");
    await expect(root).toHaveAttribute("data-interface-style", "pixel");
    const menuTrigger = page.getByTestId("account-menu-trigger");
    if (await root.evaluate((element) => element.classList.contains("dark")) !== (mode === "dark")) {
      await menuTrigger.click();
      await page.getByRole("menuitem", { name: "切换主题", exact: true }).click();
      await expect(menuTrigger).toHaveAttribute("aria-expanded", "false");
    }
    const workspace = page.locator(".workspace-shell");
    const panel = page.locator(".dashboard-renewal-panel").first();
    const panelHeading = panel.locator(".dashboard-renewal-heading");
    const header = page.getByTestId("app-header");
    const appearances = new Set<string>();
    const headerAppearances = new Set<string>();
    const controlRadii: Readonly<Record<string, string>> = { flat: "6px", glass: "10px", meow: "12px", naive: "14px", ink: "10px" };
    await menuTrigger.click();
    await expect(page.locator(".interface-style-menu").getByRole("menuitemradio")).toHaveCount(8);

    for (const [label, style, wallpaper, radius] of [
      ["妙妙屋像素", "pixel", /radial-gradient/, "0px"], ["扁平", "flat", "none", "10px"],
      ["幻想", "anime", /repeating-conic-gradient/, "14px"],
      ["高级黑金", "premium", /radial-gradient/, "2px"],
      ["液态玻璃", "glass", /radial-gradient.*radial-gradient/, "12px"],
      ["Meow", "meow", "none", "24px"], ["天真", "naive", /radial-gradient/, "28px"],
      ["素墨", "ink", "none", "14px"],
    ] as const) {
      const option = page.getByRole("menuitemradio", { name: label, exact: true });
      await option.click();
      await expect(option).toHaveAttribute("aria-checked", "true");
      await expect(page.locator("html")).toHaveAttribute("data-interface-style", style);
      await expect(workspace).toHaveCSS("background-image", wallpaper);
      if (style === "anime") {
        await expect(workspace).toHaveCSS("background-size", "72px 72px");
        await expect(workspace).toHaveCSS("background-image", mode === "dark" ? /rgb\(28, 22, 54\)/ : /rgb\(229, 222, 251\)/);
      }
      await expect(panel).toHaveCSS("border-radius", radius);
      const controlRadius = controlRadii[style] ?? radius;
      await expect(menuTrigger).toHaveCSS("border-radius", controlRadius);
      const addSubscription = header.locator("[data-add-subscription-trigger]");
      await expect(addSubscription).toHaveCSS("border-radius", controlRadius);
      headerAppearances.add(await menuTrigger.evaluate((element) => {
        const style = getComputedStyle(element);
        return JSON.stringify([style.borderRadius, style.backgroundColor, style.borderColor, style.boxShadow]);
      }));
      const selectedColor = await option.evaluate((element) => {
        const sample = document.createElement("span");
        sample.style.color = "hsl(var(--primary))";
        element.append(sample);
        const color = getComputedStyle(sample).color;
        sample.remove();
        return color;
      });
      await expect(option).toHaveCSS("background-color", selectedColor);
      await expectNoHorizontalOverflow(page, `${mode} ${style} dashboard`);
      // The panel header and shape must change independently of the page wallpaper.
      const heading = await panelHeading.evaluate((element) => {
        const style = getComputedStyle(element);
        return [style.backgroundColor, style.backgroundImage, style.borderBottomWidth];
      });
      appearances.add(JSON.stringify([heading, radius]));
      await page.screenshot({ path: testInfo.outputPath(`style-${style}.png`), animations: "disabled" });
    }
    expect(appearances.size).toBe(8);
    expect(headerAppearances.size).toBe(8);

    await page.getByRole("menuitemradio", { name: "液态玻璃", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-interface-style", "glass");
    await expect(panel).toBeVisible();
    await expectNoHorizontalOverflow(page, "mobile dashboard with glass interface");
    await page.screenshot({ path: testInfo.outputPath("style-glass-mobile.png") });
  });
}

test("the account menu keeps its version and logout actions reachable in a short window", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Desktop popover geometry");
  await page.setViewportSize({ width: 1280, height: 420 });
  await page.goto("/");
  await page.getByTestId("account-menu-trigger").click();
  const menu = page.locator(".account-menu");
  await menu.getByRole("menuitemradio", { name: "English", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
  await menu.getByRole("menuitemradio", { name: "中文", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  const logout = menu.getByRole("menuitem", { name: "退出登录" });
  await logout.scrollIntoViewIfNeeded();
  await expect(logout).toBeInViewport({ ratio: 1 });
  const check = menu.getByRole("menuitem", { name: "检查更新" });
  await expect(check).toContainText(/v\d+\.\d+/);
  await check.click();
  await expect(page.getByText("当前版本", { exact: true })).toBeVisible();
});

test("dashboard supports horizontal desktop navigation, manual renewal and mobile navigation", async ({
  page,
}, testInfo) => {
  await page.clock.setFixedTime(new Date("2026-10-15T04:00:00Z"));
  // The browser uses a fixed billing date; the server only captures its real current month.
  // Keep report persistence deterministic without weakening the server's month validation.
  await page.route(/\/api\/app\/exchange-rate-snapshots\/\d{4}-\d{2}$/, async (route) => {
    const month = new URL(route.request().url()).pathname.split("/").at(-1);
    await route.fulfill({ json: { ok: true, data: { snapshot: {
      ...route.request().postDataJSON(), schemaVersion: 1, month, capturedAt: "2026-10-15T04:00:00Z",
    } } } });
  });
  const names = ["Netflix", "YouTube", "ChatGPT", "PrimeVideo", "Spotify"];
  const accounts = names.map((name, index) => ({
    id: `dashboard-account-${index}`,
    subscription: {
      id: `dashboard-sub-${index}`,
      name,
      platformName: name,
      logo: null,
      status: "active",
    },
    name,
    accountNumber: index + 1,
    loginAccount: `member${index}@example.test`,
    hasPassword: false,
    additionalCredential: null,
    verificationLink: null,
    familySharingEnabled: false,
    monthlyCost: String(25 + index * 10),
    currency: "CNY",
    nextBillingDate: "2026-10-20",
    paymentMethod: null,
    cardLast4: null,
    capacity: 5,
    occupiedSeats: 4,
    monthlyRevenue: String(60 + index * 20),
    monthlyRevenueByCurrency: { CNY: String(60 + index * 20) },
    outstandingAmount: "0",
    monthlyProfit: 35 + index * 10,
    status: "active",
    notes: null,
    createdAt: "2026-10-12T08:00:00Z",
  }));
  await page.route("**/api/app/funds", route => route.fulfill({ json: {
    ok: true, data: { accounts: [
      { method: "gomoney", currency: "CNY", balance: 200_000_000, reserve: 0, revision: 1 },
    ] },
  } }));
  let memberDueSoon = false;
  await page.route("**/api/app/sharing/accounts**", async (route) => {
    const account = accounts.find((item) =>
      new URL(route.request().url()).pathname.endsWith("/" + item.id),
    );
    await route.fulfill({
      json: {
        ok: true,
        data: account
          ? {
              account,
              seats: [1, 2, 3, 4, 5].map((seatNumber) => ({
                id: `${account.id}-${seatNumber}`,
                seatNumber,
                memberName: seatNumber < 5 ? `Member ${seatNumber}` : null,
                contact: null,
                contactType: null,
                monthlyPrice: "15",
                currency: "CNY",
                billingMonths: 3,
                startDate: "2026-09-01",
                expiresAt: memberDueSoon && seatNumber === 1 ? "2026-10-16" : "2026-12-01",
                status: seatNumber < 5 ? "active" : "vacant",
                notes: null,
                currentReceivable: null,
              })),
              totals: {
                monthlyRevenue: account.monthlyRevenue,
                contractedRevenue: "180",
                collectedRevenue: "180",
                outstandingAmount: "0",
                monthlyProfit: account.monthlyProfit,
              },
            }
          : { accounts, total: accounts.length },
      },
    });
  });
  await page.goto("/");
  await deleteProductSubscriptionsByName(page, [
    ...names,
    "Renew Today",
    "Renew Overdue",
  ]);
  for (const name of names)
    await createProductSubscriptionSeed(page, {
      name,
      price: "40", paymentMethod: "gomoney",
      startDate: "2026-10-01",
      nextBillingDate: "2026-10-16",
      autoRenew: false,
      familySharing: { enabled: true, loginAccount: `dashboard-${name.toLowerCase()}@example.test`, capacity: 5 },
    });
  await createProductSubscriptionSeed(page, {
    name: "Renew Today",
    cardLast4: "0456",
    notes: "域名：renew.example.org\nprivate memo",
    price: "40", paymentMethod: "gomoney",
    startDate: "2026-10-01",
    nextBillingDate: "2026-10-15",
    autoRenew: false,
  });
  await createProductSubscriptionSeed(page, {
    name: "Renew Overdue",
    notes: "very-long-subdomain-for-a-narrow-screen.example.org",
    price: "40", paymentMethod: "gomoney",
    startDate: "2026-10-01",
    nextBillingDate: "2026-10-14",
    autoRenew: false,
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "续费提醒" })).toBeVisible();
  await expect(page.getByTestId("dashboard-revenue-chart")).toHaveCount(0);
  await expect(page.getByText("扣款失败", { exact: true })).toHaveCount(0);
  const output = "artifacts/dashboard";
  await mkdir(output, { recursive: true });
  await expect(page.locator("#dashboard-subscription-renewals").getByRole("link",{name:/1 个账户余额不足/})).toHaveAttribute("href","/funds?period=week&filter=short");
  await page.locator("#dashboard-subscription-renewals").getByRole("link", { name: /账户余额不足/ }).click();
  await expect(page.getByRole("button", { name: /需补款/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("article")).toHaveCount(1);
  await expect(page.locator("article")).toContainText("-80");
  await page.goto("/");
  const originalViewport = page.viewportSize()!;
  for (const path of ["/", "/subscriptions", "/sharing"]) {
    await page.goto(path);
    for (const width of [1280, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator("main.app-main")).toHaveCSS("max-width", "none");
      const main = await page.locator("main.app-main").boundingBox();
      const header = await page.getByTestId("app-header-inner").boundingBox();
      expect(main?.width).toBeGreaterThan(width - 20);
      expect(header?.width).toBeGreaterThan(width - 20);
      const nav = page.getByTestId("app-header-desktop-nav");
      await expect(nav.locator('a[href="/"]')).toBeVisible();
      if (width >= 1536) {
        await expect(nav.locator('a[href="/settings"]')).toBeVisible();
        await expect(nav.getByRole("button", { name: "更多", exact: true })).toHaveCount(0);
      }
      await expectNoHorizontalOverflow(page, `${path} ${width}px`);
    }
    if (path === "/sharing") {
      await page.getByTestId("sharing-mobile-account").first().getByRole("button", { name: /账号资料/ }).click();
      const accountDialog = page.getByRole("dialog", { name: "管理车友", exact: true });
      await expect(accountDialog.getByRole("tab")).toHaveCount(0);
      await expect(accountDialog.getByTestId("sharing-account-credentials")).toBeVisible();
      await expect(accountDialog.locator("details")).toHaveCount(0);
      await expect(accountDialog.getByTestId("sharing-account-scroll")).toBeVisible();
      await accountDialog.getByRole("button", { name: "取消", exact: true }).click();
    }
    await page.screenshot({ path: `${output}/screenshot-wide-${path.slice(1) || "dashboard"}.png`, animations: "disabled" });
  }
  await page.goto("/subscriptions");
  const mobileCards = testInfo.project.name === "mobile";
  await page.setViewportSize({ width: mobileCards ? 320 : 1248, height: 880 });
  const todayCard = page.getByTestId("subscription-card").filter({ hasText: "Renew Today" });
  await expect(todayCard.getByText("renew.example.org")).toBeVisible();
  await expect(todayCard.getByText(/0456/).filter({ visible: true }).first()).toBeVisible();
  const longDomain = page.getByText("very-long-subdomain-for-a-narrow-screen.example.org", { exact: true });
  await expect(longDomain).toBeVisible();
  expect(await longDomain.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expectNoHorizontalOverflow(page, "subscription domains");
  for (const mode of ["light", "dark"]) {
    await page.evaluate(mode => {
      document.documentElement.dataset.interfaceStyle = "glass";
      document.documentElement.classList.toggle("dark", mode === "dark");
    }, mode);
    await page.screenshot({ path: `${output}/subscriptions-${testInfo.project.name}-${mode}.png`, animations: "disabled" });
  }
  await page.goto("/");
  await page.setViewportSize(originalViewport);
  const sidebar = page.getByTestId("workspace-sidebar");
  await expect(page.locator("time.dashboard-period")).toHaveText(/^\d{2}:00:00$/);
  const renewalWorkspace = page.getByTestId("dashboard-renewal-workspace");
  await expect(renewalWorkspace).toBeVisible();
  await expect(renewalWorkspace).toHaveCSS("border-top-width", "0px");
  for (const selector of ["#dashboard-subscription-renewals", "#dashboard-member-renewals"]) {
    await expect(page.locator(selector).locator("h2")).toBeVisible();
    await expect(page.locator(selector).locator("h2").locator("..")).toHaveCSS("border-bottom-width", "1px");
  }
  if (testInfo.project.name === "mobile") {
    await page.setViewportSize({ width: 320, height: 740 });
    for (const path of ["/sharing", "/subscriptions"]) {
      await page.goto(path);
      const platforms = page.getByRole("combobox", { name: /平台筛选/ });
      await expect(platforms).toBeVisible();
      await platforms.click();
      await page.getByRole("option", { name: "Netflix", exact: true }).click();
      await expect(platforms).toHaveText("Netflix");
      await page.screenshot({ path: `${output}/screenshot-mobile-${path.slice(1)}-netflix.png`, fullPage: true });
      await platforms.click();
      await page.getByRole("option", { name: "全部平台", exact: true }).click();
    }
    await page.goto("/");
  }
  if (testInfo.project.name === "desktop") {
    await page.setViewportSize({ width: 1366, height: 768 });
    await expect(sidebar).toHaveCount(0);
    const nav = page.getByTestId("app-header-desktop-nav");
    await expect(nav).toBeVisible();
    await expect(nav.getByRole("link", { name: "仪表盘", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link", { name: "订阅服务", exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page, "dashboard desktop");
    await expect(page.getByRole("button", { name: "打开系统更新", exact: true })).toHaveCount(0);
    await page.getByTestId("account-menu-trigger").click();
    await page.getByRole("menuitem", { name: "检查更新" }).click();
    await expect(page.getByText("当前版本", { exact: true }).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByTestId("account-menu-trigger").click();
    await expect(page.getByRole("menuitem", { name: "设置", exact: true })).toHaveCount(1);
    await page.getByRole("menuitem", { name: "切换主题", exact: true }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await page.screenshot({ path: `${output}/screenshot-desktop-light.png`, fullPage: true, animations: "disabled" });
    await page.getByTestId("account-menu-trigger").click();
    await page.getByRole("menuitem", { name: "切换主题", exact: true }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectNoHorizontalOverflow(page, "dashboard desktop");
    await page.screenshot({ path: `${output}/screenshot-desktop-dark.png`, fullPage: true, animations: "disabled" });
    await page.emulateMedia({ reducedMotion: "no-preference" });
  } else {
    await expect(sidebar).not.toBeVisible();
    await page.getByTestId("app-header").getByTestId("account-menu-trigger").click();
    await expect(page.getByRole("menuitem", { name: "设置", exact: true })).toHaveCount(1);
    await page.screenshot({ path: `${output}/screenshot-account-menu-mobile.png`, animations: "disabled" });
    await page.getByRole("menuitem", { name: "设置", exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await page.goto("/");
    await page.screenshot({
      path: `${output}/screenshot-mobile.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 320, height: 740 });
    await expect(sidebar).not.toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `${output}/screenshot-small-mobile.png`,
      fullPage: true,
    });
  }
  const renewButtons = page
    .locator("#dashboard-subscription-renewals")
    .getByRole("button", { name: "续费", exact: true });
  await expect(renewButtons.first()).toBeVisible();
  const renewalButtonEdges = await renewButtons.evaluateAll((buttons) =>
    buttons.map((button) => button.getBoundingClientRect().right),
  );
  for (const edge of renewalButtonEdges) {
    expect(edge).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  for (const [label, name, excluded] of [
    ["今日续费", "Renew Today", "Renew Overdue"],
    ["逾期订阅", "Renew Overdue", "Renew Today"],
  ]) {
    await page
      .getByRole("button", { name: new RegExp(`${label}\\s*1`) })
      .click();
    const dialog = page.getByRole("dialog", { name: label });
    await expect(dialog.getByText(name, { exact: true })).toBeVisible();
    await expect(dialog.getByText(excluded, { exact: true })).toHaveCount(0);
    await expect(dialog.getByText("Netflix", { exact: true })).toHaveCount(0);
    await expect(dialog.locator(".subscription-logo-contrast")).toHaveCount(0);
    await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  }
  await page.getByRole("button", { name: /订阅续费\s*7/ }).click();
  const worklist = page.getByRole("dialog", { name: "订阅续费" });
  await expect(worklist).toBeVisible();
  await expect(worklist.getByText(/余额不足 · 累计差/)).toHaveCount(2);
  await expect(worklist.getByText(/余额不足 · 累计差 CNY 40/)).toBeVisible();
  await expect(worklist.getByText(/余额不足 · 累计差 CNY 80/)).toBeVisible();
  await expect(
    worklist.getByRole("button", { name: "续费", exact: true }),
  ).toHaveCount(7);
  await page.screenshot({
    path: `${output}/screenshot-renewals-${testInfo.project.name}.png`,
    fullPage: true,
    animations: "disabled",
  });
  for (const button of await worklist
    .getByRole("button", { name: "续费", exact: true })
    .all()) {
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    const panel = (await worklist.boundingBox())!;
    expect(box.x + box.width).toBeLessThan(panel.x + panel.width - 12);
  }
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "关闭", exact: true })
    .click();
  await page.getByRole("link", { name: /可招募车位/ }).click();
  await expect(page).toHaveURL(/\/sharing\?status=available/);
  if (testInfo.project.name === "desktop")
    await expect(
      page.getByRole("button", { name: "有空位", exact: true }),
    ).toBeVisible();
  if (testInfo.project.name === "desktop") {
    await expect(page.getByRole("navigation", { name: "分页" })).toHaveCount(0);
    await expect(page.getByTestId("sharing-mobile-account")).toHaveCount(5);
    await page.keyboard.press("/");
    await page.getByRole("searchbox").fill("1");
    await expect(page.getByTestId("sharing-mobile-account")).toHaveCount(1);
    await expect(page.getByTestId("sharing-mobile-account")).toContainText("member0@example.test");
    await page.getByRole("searchbox").fill("");
    await page.screenshot({ path: `${output}/screenshot-sharing-workspace.png`, animations: "disabled" });
    await page.goto("/subscriptions");
    await expect(page.getByTestId("virtualized-subscription-list")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "分页" })).toHaveCount(0);
    await expect(page.getByTestId("subscription-card")).toHaveCount(7);
    await page.getByRole("button", { name: "逾期订阅", exact: true }).click();
    await expect(page.getByTestId("subscription-card")).toHaveCount(1);
    await expect(page.getByTestId("subscription-card")).toContainText("Renew Overdue");
    await page.getByRole("button", { name: "今日续费", exact: true }).click();
    await expect(page.getByTestId("subscription-card")).toHaveCount(1);
    await expect(page.getByTestId("subscription-card")).toContainText("Renew Today");
    await expect(page.getByTestId("subscription-card")).toContainText("renew.example.org");
    await expect(page.getByTestId("subscription-card")).not.toContainText("private memo");
    await page.getByRole("button", { name: "全部状态", exact: true }).click();
    await page.screenshot({ path: `${output}/screenshot-subscriptions-workspace.png`, animations: "disabled" });
    await expect(page.getByTestId("virtualized-subscription-list")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "分页" })).toHaveCount(0);
    await page.mouse.move(900, 600);
    await page.mouse.wheel(0, 1200);
    await expect.poll(() => page.evaluate(() => document.getElementById("root")!.scrollTop)).toBeGreaterThan(0);
    await page.screenshot({ path: `${output}/screenshot-subscriptions-cards-scrolled.png`, animations: "disabled" });
    memberDueSoon = true;
    await page.setViewportSize({ width: 1590, height: 1100 });
    await page.goto("/");
    await expect(page.locator("#dashboard-member-renewals [data-renewal-details]")).not.toHaveCount(0);
    await expect(page.locator("#dashboard-subscription-renewals [data-renewal-details]")).not.toHaveCount(0);
    await expect(page.locator("#dashboard-subscription-renewals [data-testid=renewal-login-account]").first()).toBeVisible();
    await expect(page.locator("#dashboard-member-renewals [data-testid=renewal-login-account]").first()).toHaveText("member0@example.test");
    for (const id of ["dashboard-subscription-renewals", "dashboard-member-renewals"]) {
      const rows = page.locator(`#${id} [data-renewal-details]`);
      for (const details of await rows.all()) {
        const row = details.locator("..").locator("..");
        await expect(row).toHaveCSS("border-left-width", "0px");
        await expect(row).toHaveCSS("border-right-width", "0px");
        await expect(row).toHaveCSS("border-radius", "0px");
        expect(await details.evaluate((element) => {
          const text = element.firstChild;
          if (!text) return false;
          const range = document.createRange();
          range.selectNodeContents(element);
          const heading = element.parentElement!.firstElementChild!.lastElementChild;
          return heading && Math.abs(range.getBoundingClientRect().x - heading.getBoundingClientRect().x) < 2;
        })).toBe(true);
      }
    }
    await expect(page.getByRole("navigation", { name: "分页" })).toHaveCount(0);
    await page.screenshot({ path: `${output}/screenshot-renewal-cards-populated.png`, fullPage: true, animations: "disabled" });
    await page.getByTestId("account-menu-trigger").click();
    await page.getByRole("menuitem", { name: "切换主题", exact: true }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await page.screenshot({ path: `${output}/screenshot-renewal-lists-light.png`, fullPage: true, animations: "disabled" });
    await page.setViewportSize({ width: 375, height: 844 });
    for (const id of ["dashboard-subscription-renewals", "dashboard-member-renewals"]) {
      const account = page.locator(`#${id} [data-testid=renewal-login-account]`).first();
      await account.scrollIntoViewIfNeeded();
      await expect(account).toBeVisible();
      expect(await account.evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(375);
    }
    await expectNoHorizontalOverflow(page, "dashboard renewal accounts");
    await page.screenshot({ path: `${output}/screenshot-renewal-accounts-mobile.png`, fullPage: true, animations: "disabled" });
    await page.setViewportSize({ width: 844, height: 375 });
    await expectNoHorizontalOverflow(page, "dashboard renewal landscape");
    await page.route("**/api/app/sharing/seats/dashboard-account-0-1/renewal-bills?*", route =>
      route.fulfill({ json: { ok: true, data: { bills: [] } } }));
    await page.locator("#dashboard-member-renewals").getByRole("button", { name: "续费", exact: true }).first().click();
    const memberForm = page.getByRole("dialog", { name: "续费 #1" });
    await expect(memberForm).toContainText("member0@example.test");
    await expect(memberForm).toContainText("从原到期日期开始顺延");
  }
});
