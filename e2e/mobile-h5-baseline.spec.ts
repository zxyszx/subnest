// H5 基线 E2E 覆盖登录、设置、订阅弹窗、Logo sheet 和 Select sheet，是移动端布局回归的总闸。
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/test";
import {
  createSubscription,
  openAddSubscriptionDialog,
  openSubscriptionEditDialog,
  uniqueE2EName,
} from "./support/subscriptions";
import {
  captureLogoSheetScrollMetrics,
  expectActionNearContainerBottom,
  expectNoHorizontalOverflow,
  expectScrollContentNearFooter,
  expectTouchTarget,
  expectTouchTargetsDoNotOverlap,
  getRequiredLocatorBoundingBox,
} from "./support/layout";
import { installLogoCandidateRoute } from "./support/media-candidates";
import {
  fillChangedTestPhone,
  getSettingsDiscardButton,
  getSettingsSaveButton,
  gotoSettingsSectionAfterHydration,
} from "./support/settings";

async function expectPanelInsideViewport(page: Page, locatorLabel: string) {
  const panel = page.getByRole("dialog").first();
  await expectLocatorInsideViewport(page, panel, locatorLabel);
}

async function expectLocatorInsideViewport(page: Page, locator: Locator, locatorLabel: string) {
  const box = await getRequiredLocatorBoundingBox(locator, locatorLabel);
  const viewport = page.viewportSize();
  if (!viewport) {
    throw new Error("Missing viewport size");
  }

  expect(box.x, `${locatorLabel}: left edge`).toBeGreaterThanOrEqual(0);
  expect(box.y, `${locatorLabel}: top edge`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${locatorLabel}: right edge`).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height, `${locatorLabel}: bottom edge`).toBeLessThanOrEqual(viewport.height + 1);
}

async function waitForSheetAnimation(sheet: Locator) {
  // 布局断言等待任务窗口进出场动画结束。
  await sheet.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
  });
}

async function expectMobileTaskWindowChrome(sheet: Locator, label: string) {
  if (await sheet.getAttribute("data-vaul-drawer") !== null) {
    await expect(sheet.locator("[data-vaul-handle]").first(), `${label}: handle`).toBeVisible();
  } else {
    await expect(sheet, `${label}: anchored to task`).toHaveAttribute("data-task-picker");
  }
}

async function captureSearchableSheetListMetrics(sheet: Locator, optionLabel: string) {
  return sheet.evaluate((element, label) => {
    const list = element.querySelector<HTMLElement>("[cmdk-list]");
    const option = Array.from(element.querySelectorAll<HTMLElement>("[cmdk-item]"))
      .find((item) => item.textContent?.includes(label));
    if (!list || !option) {
      throw new Error(`Missing searchable sheet list or option: ${label}`);
    }

    const probe = element.ownerDocument.createElement("span");
    probe.style.color = "hsl(var(--foreground))";
    element.ownerDocument.body.append(probe);
    const foregroundColor = window.getComputedStyle(probe).color;
    probe.remove();

    return {
      sheetHeight: Math.round(element.getBoundingClientRect().height),
      listHeight: Math.round(list.getBoundingClientRect().height),
      optionColor: window.getComputedStyle(option).color,
      optionOpacity: window.getComputedStyle(option).opacity,
      foregroundColor,
      dataDisabled: option.getAttribute("data-disabled"),
      ariaDisabled: option.getAttribute("aria-disabled"),
    };
  }, optionLabel);
}

async function captureMobileSelectSheetMetrics(sheet: Locator, locatorLabel: string) {
  return sheet.evaluate((element, label) => {
    const viewport = element.querySelector<HTMLElement>(".h5-mobile-select-viewport");
    if (!viewport) {
      throw new Error(`Missing mobile select viewport: ${label}`);
    }

    const scrollButtons = Array.from(element.querySelectorAll<HTMLElement>(".h5-mobile-select-scroll-button"));
    const sheetRect = element.getBoundingClientRect();
    const viewportRect = viewport.getBoundingClientRect();

    return {
      sheetHeight: Math.round(sheetRect.height),
      viewportHeight: Math.round(viewportRect.height),
      scrollTop: Math.round(viewport.scrollTop),
      scrollHeight: Math.round(viewport.scrollHeight),
      clientHeight: Math.round(viewport.clientHeight),
      scrollButtonDisplays: scrollButtons.map((button) => window.getComputedStyle(button).display),
    };
  }, locatorLabel);
}

async function expectMobileSelectSheetStableWhileScrolling(sheet: Locator, locatorLabel: string) {
  const scrollButtons = sheet.locator(".h5-mobile-select-scroll-button");
  const scrollButtonCount = await scrollButtons.count();
  expect(scrollButtonCount, `${locatorLabel}: Radix mounted at least one scroll affordance`).toBeGreaterThan(0);
  for (let index = 0; index < scrollButtonCount; index += 1) {
    await expect(scrollButtons.nth(index), `${locatorLabel}: mobile scroll button ${index} display`).toHaveCSS(
      "display",
      "none",
    );
  }

  const before = await captureMobileSelectSheetMetrics(sheet, locatorLabel);
  expect(before.scrollHeight, `${locatorLabel}: viewport must be internally scrollable`).toBeGreaterThan(before.clientHeight);

  await sheet.locator(".h5-mobile-select-viewport").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    element.dispatchEvent(new Event("scroll", { bubbles: true }));
  });

  await expect
    .poll(async () => (await captureMobileSelectSheetMetrics(sheet, locatorLabel)).scrollTop)
    .toBeGreaterThan(0);
  const after = await captureMobileSelectSheetMetrics(sheet, locatorLabel);

  expect(Math.abs(after.sheetHeight - before.sheetHeight), `${locatorLabel}: sheet height after scroll`).toBeLessThanOrEqual(1);
  expect(Math.abs(after.viewportHeight - before.viewportHeight), `${locatorLabel}: viewport height after scroll`).toBeLessThanOrEqual(1);
  expect(after.scrollButtonDisplays, `${locatorLabel}: mobile scroll buttons must not affect layout`).toEqual(
    Array.from({ length: after.scrollButtonDisplays.length }, () => "none"),
  );
}

type UploadedLogoRouteRecord = {
  id: string;
  kind: "logo";
  originalName: string;
};

async function captureLogoSheetViewportMetrics(sheet: Locator, viewportTestId: string) {
  return sheet.evaluate((element, testId) => {
    const results = element.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    if (!results) {
      throw new Error(`Missing Logo sheet viewport: ${testId}`);
    }

    return {
      sheetHeight: Math.round(element.getBoundingClientRect().height),
      resultsHeight: Math.round(results.getBoundingClientRect().height),
    };
  }, viewportTestId);
}

async function installUploadedLogoAssetsRoute(page: Page) {
  let records: UploadedLogoRouteRecord[] = [];

  await page.route("**/api/app/assets?**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        data: {
          page: 1,
          totalPages: records.length > 0 ? 1 : 0,
          items: records.map((record) => ({
            id: record.id,
            url: `/api/app/assets/${record.id}`,
            kind: record.kind,
            originalName: record.originalName,
            mimeType: "image/svg+xml",
            sizeBytes: 128,
            created: "2026-05-18 00:00:00.000Z",
            updated: "2026-05-18 00:00:00.000Z",
          })),
        },
      }),
    });
  });

  await page.route("**/api/app/assets/e2e-logo-1", async (route) => {
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#22c55e"/><path d="M18 34h28v8H18zM18 22h28v8H18z" fill="white"/></svg>',
    });
  });

  return {
    setRecords(nextRecords: UploadedLogoRouteRecord[]) {
      records = nextRecords;
    },
  };
}

test.describe("public H5 chrome", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("login and setup routes keep native mobile viewport constraints", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "SubNest" })).toBeVisible();
    await expect(page.getByRole("button", { name: "中文", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Passkey|通行密钥/i })).toBeVisible();

    const viewportMeta = await page.locator('meta[name="viewport"]').getAttribute("content");
    expect(viewportMeta).toContain("viewport-fit=cover");
    expect(viewportMeta).toContain("interactive-widget=resizes-content");
    await expectNoHorizontalOverflow(page, "mobile login");
    const emailInput = page.getByRole("textbox", { name: "邮箱", exact: true });
    await expect(emailInput).toHaveAttribute("inputmode", "email");
    await expect(emailInput).toHaveAttribute("enterkeyhint", "next");
    await expect(page.getByLabel("密码", { exact: true })).toHaveAttribute("enterkeyhint", "done");
    await expectTouchTarget(page.getByRole("button", { name: "登录", exact: true }), "login submit");

    await page.goto("/setup");
    await expectNoHorizontalOverflow(page, "mobile setup completed state");
  });
});

const H5_CORE_VIEWPORT_MATRIX = [
  { width: 360, height: 740, label: "narrow" },
  { width: 390, height: 720, label: "baseline" },
  { width: 430, height: 760, label: "large phone" },
  { width: 640, height: 360, label: "landscape" },
  { width: 900, height: 700, label: "tablet" },
] as const;

const H5_CORE_ROUTES = [
  { path: "/", label: "dashboard" },
  { path: "/subscriptions", label: "subscriptions" },
  { path: "/calendar", label: "calendar" },
  { path: "/statistics", label: "statistics" },
  { path: "/settings", label: "settings" },
] as const;

// 每个 viewport 独立占用测试预算，避免跨路由导航的累计耗时把 runner 波动误判成布局回归。
for (const viewport of H5_CORE_VIEWPORT_MATRIX) {
  test(
    `core authenticated H5 pages do not overflow at ${viewport.label} ${viewport.width}x${viewport.height}`,
    async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });

      for (const route of H5_CORE_ROUTES) {
        await test.step(`${route.label} ${route.path}`, async () => {
          await page.goto(route.path);
          await expect(page.getByTestId("app-header")).toBeVisible();
          await expectNoHorizontalOverflow(page, `${viewport.label} ${route.label}`);
        });
      }
    },
  );
}

test("short H5 viewport keeps dialogs and bottom actions operable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 560 });

  await page.goto("/subscriptions");
  const subscriptionDialog = await openAddSubscriptionDialog(page);
  await expectPanelInsideViewport(page, "subscription dialog");
  await expectNoHorizontalOverflow(page, "mobile subscription dialog");
  const cancelSubscriptionButton = subscriptionDialog.getByRole("button", { name: "取消" });
  const submitSubscriptionButton = subscriptionDialog.getByRole("button", { name: "添加订阅" });
  await expectTouchTarget(cancelSubscriptionButton, "subscription dialog cancel");
  await expectTouchTarget(submitSubscriptionButton, "subscription dialog submit");
  await expectTouchTargetsDoNotOverlap(
    cancelSubscriptionButton,
    submitSubscriptionButton,
    "subscription dialog actions",
  );
  await expectActionNearContainerBottom(
    subscriptionDialog,
    subscriptionDialog.getByRole("button", { name: "添加订阅" }),
    "mobile subscription dialog submit",
  );
  await expectScrollContentNearFooter(
    subscriptionDialog.locator("[data-subscription-dialog-scroll]"),
    "mobile subscription dialog scroll end",
  );
  await subscriptionDialog.getByRole("button", { name: "取消" }).click();
  await expect(subscriptionDialog).toBeHidden();

  await gotoSettingsSectionAfterHydration(page, "settings-notifications");
  const testPhoneInput = page.getByLabel("第三方 API 测试号码", { exact: true });
  await fillChangedTestPhone(testPhoneInput);
  const saveButton = getSettingsSaveButton(page);
  const discardButton = getSettingsDiscardButton(page);
  await expect(saveButton).toBeVisible();
  await expect(discardButton).toBeVisible();
  await expectTouchTarget(saveButton, "settings save button");
  await expectTouchTarget(discardButton, "settings discard button");
  await expectTouchTargetsDoNotOverlap(saveButton, discardButton, "settings bottom actions");
  await expectNoHorizontalOverflow(page, "mobile settings bottom bar");
});

test("mobile sheets keep Logo and currency search stable while typing", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 640 });
  const uploadedLogoAssetsRoute = await installUploadedLogoAssetsRoute(page);
  await installLogoCandidateRoute(page);

  await page.goto("/subscriptions");
  const addDialog = await openAddSubscriptionDialog(page);
  await addDialog.getByRole("button", { name: "已上传" }).click();
  const emptyUploadedLogoSheet = page.getByTestId("uploaded-logo-sheet");
  await expect(emptyUploadedLogoSheet).toBeVisible();
  await expect(emptyUploadedLogoSheet).toHaveClass(/h5-logo-sheet/);
  await waitForSheetAnimation(emptyUploadedLogoSheet);
  await expect(emptyUploadedLogoSheet.getByText("还没有上传过自定义 Logo")).toBeVisible();
  const uploadedLogoSheetEmpty = await captureLogoSheetViewportMetrics(
    emptyUploadedLogoSheet,
    "uploaded-logo-results",
  );
  await page.keyboard.press("Escape");
  await expect(emptyUploadedLogoSheet).toBeHidden();

  uploadedLogoAssetsRoute.setRecords([
    {
      id: "e2e-logo-1",
      kind: "logo",
      originalName: "stable-logo.svg",
    },
  ]);
  await addDialog.getByRole("button", { name: "已上传" }).click();
  const filledUploadedLogoSheet = page.getByTestId("uploaded-logo-sheet");
  await expect(filledUploadedLogoSheet.getByRole("button", { name: "stable-logo.svg" })).toBeVisible();
  const uploadedLogoSheetFilled = await captureLogoSheetViewportMetrics(
    filledUploadedLogoSheet,
    "uploaded-logo-results",
  );
  expect(uploadedLogoSheetFilled.resultsHeight).toBeGreaterThan(0);
  expect(uploadedLogoSheetEmpty.resultsHeight).toBeGreaterThan(0);
  await expectLocatorInsideViewport(page, filledUploadedLogoSheet, "uploaded Logo results");
  await page.keyboard.press("Escape");
  await expect(filledUploadedLogoSheet).toBeHidden();

  await addDialog.getByRole("button", { name: "搜索" }).click();

  const emptyLogoSheet = page.getByTestId("logo-search-sheet");
  await expect(emptyLogoSheet).toBeVisible();
  await expect(emptyLogoSheet).toHaveClass(/h5-logo-search-sheet/);
  await waitForSheetAnimation(emptyLogoSheet);
  await expectLocatorInsideViewport(page, emptyLogoSheet, "mobile empty logo search sheet");
  await expect(emptyLogoSheet.getByText("输入服务名称、品牌或网址后点击搜索")).toBeVisible();
  const logoSheetBeforeSearch = await captureLogoSheetViewportMetrics(emptyLogoSheet, "logo-search-results");

  const emptyLogoSearchInput = emptyLogoSheet.getByPlaceholder("输入服务名称、品牌或网址...");
  await emptyLogoSearchInput.focus();
  const focusState = await emptyLogoSheet.evaluate((element) => {
    const panel = element.querySelector<HTMLElement>(".media-candidate-search-panel");
    const input = element.querySelector<HTMLInputElement>('input[placeholder="输入服务名称、品牌或网址..."]');
    if (!panel || !input) {
      throw new Error("Missing Logo search panel or input");
    }

    return {
      panelOverflow: window.getComputedStyle(panel).overflow,
      inputLeftInset: Math.round(input.getBoundingClientRect().left - element.getBoundingClientRect().left),
    };
  });
  expect(focusState.panelOverflow, "Logo search panel should not clip the focused input ring").toBe("visible");
  expect(focusState.inputLeftInset, "Logo search input should keep visible left focus inset").toBeGreaterThan(12);
  await emptyLogoSearchInput.fill("Linear");
  await emptyLogoSearchInput.press("Enter");
  await expect(emptyLogoSheet.getByRole("button", { name: /Linear 1/ }).first()).toBeVisible({ timeout: 10_000 });
  const logoSheetAfterSearch = await captureLogoSheetViewportMetrics(emptyLogoSheet, "logo-search-results");
  expect(
    Math.abs(logoSheetAfterSearch.sheetHeight - logoSheetBeforeSearch.sheetHeight),
    "Logo search sheet height should stay fixed between prompt and results",
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(logoSheetAfterSearch.resultsHeight - logoSheetBeforeSearch.resultsHeight),
    "Logo search results viewport should stay fixed between prompt and results",
  ).toBeLessThanOrEqual(1);
  await expectLocatorInsideViewport(page, emptyLogoSheet, "mobile logo search sheet after results");
  const addLogoScroll = await captureLogoSheetScrollMetrics(emptyLogoSheet, "logo-search-results");
  expect(addLogoScroll.scrollHeight, "add Logo search results should overflow with many candidates").toBeGreaterThan(
    addLogoScroll.clientHeight,
  );
  expect(addLogoScroll.scrollTop, JSON.stringify(addLogoScroll, null, 2)).toBeGreaterThanOrEqual(
    addLogoScroll.scrollHeight - addLogoScroll.clientHeight - 1,
  );
  expect(addLogoScroll.lastBottomGap, JSON.stringify(addLogoScroll, null, 2)).toBeGreaterThanOrEqual(8);
  await page.keyboard.press("Escape");
  await expect(emptyLogoSheet).toBeHidden();
  await addDialog.getByRole("button", { name: "取消" }).click();
  await expect(addDialog).toBeHidden();

  const subscriptionName = uniqueE2EName(testInfo, "Mobile Overlay");
  await createSubscription(page, {
    name: subscriptionName,
    price: "16",
    currencyLabel: "USD",
  });

  const editDialog = await openSubscriptionEditDialog(page, subscriptionName);
  await editDialog.getByRole("button", { name: "搜索" }).click();

  const logoSheet = page.getByTestId("logo-search-sheet");
  await expect(logoSheet).toBeVisible();
  await expectMobileTaskWindowChrome(logoSheet, "mobile logo search sheet");
  await waitForSheetAnimation(logoSheet);
  await expectLocatorInsideViewport(page, logoSheet, "mobile logo search sheet");
  await expectNoHorizontalOverflow(page, "mobile logo search sheet");

  const logoSearchInput = logoSheet.getByPlaceholder("输入服务名称、品牌或网址...");
  await logoSearchInput.fill("Linear");
  await logoSearchInput.press("Enter");
  await expect(logoSearchInput).toHaveValue("Linear");
  await expect(logoSheet.getByRole("button", { name: /Linear 1/ }).first()).toBeVisible({ timeout: 10_000 });
  await expectLocatorInsideViewport(page, logoSheet, "mobile logo search sheet after input");
  const editLogoScroll = await captureLogoSheetScrollMetrics(logoSheet, "logo-search-results");
  expect(editLogoScroll.scrollHeight, "edit Logo search results should overflow with many candidates").toBeGreaterThan(
    editLogoScroll.clientHeight,
  );
  expect(editLogoScroll.scrollTop, JSON.stringify(editLogoScroll, null, 2)).toBeGreaterThanOrEqual(
    editLogoScroll.scrollHeight - editLogoScroll.clientHeight - 1,
  );
  expect(editLogoScroll.lastBottomGap, JSON.stringify(editLogoScroll, null, 2)).toBeGreaterThanOrEqual(8);

  await page.keyboard.press("Escape");
  await expect(logoSheet).toBeHidden();

  const rootScrollBefore = await page.evaluate(() => document.getElementById("root")?.scrollTop ?? 0);
  await editDialog.getByRole("combobox", { name: "选择货币" }).click();
  const currencySheet = page.getByTestId("searchable-select-sheet");
  await expect(currencySheet).toBeVisible();
  await expectMobileTaskWindowChrome(currencySheet, "mobile currency sheet");
  await waitForSheetAnimation(currencySheet);
  await expectLocatorInsideViewport(page, currencySheet, "mobile currency sheet");
  const currencySheetBeforeFilter = await captureSearchableSheetListMetrics(currencySheet, "USD");

  const bodyScrollLocked = await page.evaluate(() => document.body.hasAttribute("data-scroll-locked"));
  expect(bodyScrollLocked).toBe(true);
  await currencySheet.getByPlaceholder("搜索货币、代码或符号...").fill("USD");
  await expect(currencySheet.getByText("USD", { exact: false }).first()).toBeVisible();
  const currencySheetAfterFilter = await captureSearchableSheetListMetrics(currencySheet, "USD");
  // Anchored results can shrink after filtering; keep the enabled option visible
  // within the task rather than requiring the old full-height drawer geometry.
  expect(currencySheetBeforeFilter.listHeight).toBeGreaterThan(0);
  expect(currencySheetAfterFilter.listHeight).toBeGreaterThan(0);
  await expectLocatorInsideViewport(page, currencySheet, "filtered currency picker");
  expect(currencySheetAfterFilter.optionColor, "enabled searchable option text color").toBe(
    currencySheetAfterFilter.foregroundColor,
  );
  expect(currencySheetAfterFilter.optionOpacity, "enabled searchable option opacity").toBe("1");
  expect(currencySheetAfterFilter.dataDisabled, "enabled searchable option data-disabled").not.toBe("true");
  expect(currencySheetAfterFilter.ariaDisabled, "enabled searchable option aria-disabled").not.toBe("true");
  const rootScrollAfter = await page.evaluate(() => document.getElementById("root")?.scrollTop ?? 0);
  expect(rootScrollAfter, "filtering currency keeps the page scroll position").toBe(rootScrollBefore);

  await currencySheet.getByText("USD", { exact: false }).first().click();
  await expect(currencySheet).toBeHidden();
  await editDialog.getByRole("button", { name: "取消" }).click();
  await expect(editDialog).toBeHidden();
});

test("mobile import Logo editor keeps search candidates scrollable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await installLogoCandidateRoute(page);

  await page.goto("/subscriptions");
  await expect(page.getByRole("heading", { name: "订阅列表" })).toBeVisible();
  await page.getByTestId("mobile-compact-filter-toolbar").getByRole("button", { name: "筛选", exact: true }).click();
  await page.getByRole("button", { name: "导入数据", exact: true }).click();
  const importDialog = page.getByRole("dialog", { name: "导入数据" });
  await expect(importDialog).toBeVisible();

  await importDialog.getByRole("tab", { name: "粘贴 JSON" }).click();
  await importDialog.getByPlaceholder("粘贴 Renewlet 或 Wallos JSON...").fill(JSON.stringify([{
    Name: "Linear",
    "Payment Cycle": "Monthly",
    "Next Payment": "2026-06-01",
    Price: "$10",
    Category: "Software",
    "Payment Method": "Visa",
  }]));
  await Promise.all([
    page.waitForResponse((response) =>
      response.url().includes("/api/app/import/preview") && response.request().method() === "POST",
    ),
    importDialog.getByRole("button", { name: "生成预览" }).click(),
  ]);

  await importDialog.getByRole("button", { name: "修改 Logo" }).first().click();
  const importLogoSheet = page.locator(".h5-import-logo-sheet");
  await expect(importLogoSheet).toBeVisible();
  await expect(importLogoSheet).toHaveClass(/h5-logo-sheet/);
  await expectMobileTaskWindowChrome(importLogoSheet, "import Logo sheet");
  await waitForSheetAnimation(importLogoSheet);
  await expect(importLogoSheet.getByRole("button", { name: /Linear 1/ }).first()).toBeVisible({ timeout: 10_000 });

  const importLogoScroll = await captureLogoSheetScrollMetrics(importLogoSheet, null);
  expect(importLogoScroll.scrollHeight, "import Logo search results should overflow with many candidates").toBeGreaterThan(
    importLogoScroll.clientHeight,
  );
  expect(importLogoScroll.scrollTop, JSON.stringify(importLogoScroll, null, 2)).toBeGreaterThanOrEqual(
    importLogoScroll.scrollHeight - importLogoScroll.clientHeight - 1,
  );
  expect(importLogoScroll.lastBottomGap, JSON.stringify(importLogoScroll, null, 2)).toBeGreaterThanOrEqual(8);
});

test("mobile task options stay anchored and Escape preserves the form", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto("/subscriptions");
  const dialog = await openAddSubscriptionDialog(page);
  for (const name of ["选择货币", "选择支付方式"]) {
    const trigger = name === "选择货币"
      ? dialog.getByRole("combobox", { name, exact: true })
      : dialog.getByRole("combobox").filter({ hasText: name });
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    const picker = page.locator("[data-task-picker]").last();
    await expect(picker).toBeVisible();
    await expectLocatorInsideViewport(page, picker, name);
    await expectNoHorizontalOverflow(page, name);
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
    await expect(dialog).toBeVisible();
  }
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect(dialog).toBeHidden();
});
