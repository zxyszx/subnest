import { expect, test } from "./support/test";
import {
  captureLayoutSnapshot,
  expectFormFieldRowAlignment,
  expectLabelControlGap,
  expectRootScrollContainer,
  expectStableLayout,
} from "./support/layout";
import {
  deferAdvancedSettingsModule,
  fillChangedTestPhone,
  getSettingsDiscardButton,
  getSettingsSaveButton,
  gotoSettingsAfterHydration,
  gotoSettingsSectionAfterHydration,
} from "./support/settings";

test("eight styles keep dashboard navigation usable on mobile and desktop", async ({ page }) => {
  test.setTimeout(180000);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 880 });
    await page.goto("/");
    for (const style of ["pixel", "flat", "anime", "premium", "glass", "meow", "naive", "ink"]) {
      await page.getByTestId("account-menu-trigger").click();
      const choices = page.locator(".interface-style-option");
      await expect(choices).toHaveCount(8);
      await choices.filter({ has: page.locator(`[data-style-icon="${style}"]`) }).click();
      await expect(page.locator("html")).toHaveAttribute("data-interface-style", style);
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-header-brand-text]")).toBeVisible();
      const mobile = width === 320;
      if (mobile) await page.getByTestId("app-header-mobile-menu").click();
      const nav = page.getByTestId(mobile ? "app-header-mobile-nav" : "app-header-desktop-nav");
      await expect(nav.getByRole("link", { name: "仪表盘", exact: true })).toHaveAttribute("aria-current", "page");
      await expect(page.getByTestId("app-header").locator('a[href="/members"]')).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `artifacts/themes/${style}-${width}.png`, animations: "disabled" });
      if (mobile) await page.keyboard.press("Escape");
    }
  }
});

test("expense tabs work and the retired members bookmark redirects and system user management stays in settings", async ({ page }) => {
  await page.goto("/expenses");
  const expenses = page.getByTestId("expense-dashboard");
  await expect(expenses).toBeVisible();
  await expect(expenses.getByRole("tab")).toHaveCount(4);
  for (const tab of await expenses.getByRole("tab").all()) {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
  }
  await expenses.getByRole("button", { name: "本周" }).click();
  await expect(expenses.getByRole("button", { name: "本周" })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/members");
  await expect(page).toHaveURL("/sharing");
  await gotoSettingsSectionAfterHydration(page, "settings-account");
  await page.getByRole("link", { name: "管理用户", exact: true }).click();
  await expect(page).toHaveURL("/admin/users");
  await expect(page.getByRole("heading", { name: "用户管理", exact: true })).toBeVisible();
});

test("interface styles apply to navigation and dialogs and survive reload", async ({ page }) => {
  await gotoSettingsSectionAfterHydration(page, "settings-appearance");
  const styles = page.getByRole("group", { name: "界面风格" });
  const root = page.locator("html");
  const navButton = page.getByTestId("app-header-desktop-nav").getByRole("link").first();

  for (const [label, style, radius] of [
    ["妙妙屋像素", "pixel", "0px"],
    ["扁平", "flat", "8px"],
    ["幻想", "anime", "0px"],
    ["高级黑金", "premium", "2px"],
    ["Meow", "meow", "22px"],
    ["天真", "naive", "999px"],
    ["素墨", "ink", "0px"],
    ["液态玻璃", "glass", "10px"],
  ] as const) {
    const choice = styles.getByRole("button", { name: label, exact: true });
    await choice.click();
    await expect(choice).toHaveAttribute("aria-pressed", "true");
    await expect(root).toHaveAttribute("data-interface-style", style);
    await expect(navButton).toHaveCSS("border-radius", radius);
  }

  await page.setViewportSize({ width: 390, height: 850 });
  await expect(page.getByRole("button", { name: "打开系统更新" })).toHaveCount(0);
  await page.getByTestId("account-menu-trigger").click();
  await expect(page.getByRole("menuitem", { name: /^v\d/ })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "检查更新" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveCSS("backdrop-filter", "blur(18px) saturate(1.45)");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(styles.getByRole("button", { name: "液态玻璃" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#settings-appearance")).toHaveCSS("backdrop-filter", "blur(18px) saturate(1.45)");
  await page.getByTestId("account-menu-trigger").click();
  await page.getByRole("menuitemradio", { name: "Meow", exact: true }).click();
  await expect(page.getByRole("menuitemradio", { name: "Meow", exact: true })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(styles.getByRole("button", { name: "Meow", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(styles.getByRole("button")).toHaveCount(8);
  await styles.getByRole("button", { name: "妙妙屋像素", exact: true }).click();
  await expect(root).toHaveAttribute("data-interface-style", "pixel");
  await expect(page.getByTestId("app-header-mobile-menu")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "切换到侧边栏" }).click();
  const sidebar = page.getByTestId("app-header-sidebar");
  await expect(sidebar.getByRole("link", { name: "设置", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(sidebar.locator('a[href="/users"]')).toBeVisible();
  await expect(sidebar.locator('a[href="/members"]')).toHaveCount(0);
  await expect(sidebar).toHaveCSS("width", "208px");
  await page.getByRole("button", { name: "收起侧边栏" }).click();
  await expect(sidebar).toHaveCSS("width", "64px");
  await page.reload();
  await expect(sidebar).toBeVisible();
  await page.getByRole("button", { name: "切换到顶部导航" }).click();
  await expect(sidebar).toHaveCount(0);
});

test("desktop passkey fields and add action share stable form tracks", async ({ page }) => {
  await gotoSettingsAfterHydration(page);
  await page.getByRole("button", { name: "管理通行密钥" }).click();

  const dialog = page.getByRole("dialog", { name: "管理通行密钥" });
  const nameInput = dialog.getByLabel("通行密钥名称");
  const row = nameInput.locator('xpath=ancestor::*[@data-slot="form-field-row"][1]');
  await expect(row).toHaveAttribute("data-align-at", "md");
  await expect(row).toHaveAttribute("data-tracks", "3");
  await expectFormFieldRowAlignment(row, "desktop passkey registration", { action: true });
});

test("settings directory shows the selected deferred module in place", async ({ page }) => {
  const advancedModule = await deferAdvancedSettingsModule(page);
  await gotoSettingsAfterHydration(page);
  const desktopNav = page.getByTestId("settings-section-nav-desktop");
  const calendarLink = desktopNav.getByRole("link", { name: "日历订阅" });
  const calendarSection = page.locator("#settings-calendar-feed");

  await calendarLink.click();
  await advancedModule.waitForRequest();

  await expect(page).toHaveURL(/#settings-calendar-feed$/);
  await expect(calendarLink).toHaveAttribute("aria-current", "location");
  await expect(calendarSection).toHaveAttribute("aria-busy", "true");
  await expect(calendarSection).toBeInViewport();

  advancedModule.release();

  await expect(calendarSection).not.toHaveAttribute("aria-busy", "true");
  await expect(calendarSection).toBeInViewport();
  await expect(page).toHaveURL(/#settings-calendar-feed$/);
  await expect(calendarLink).toHaveAttribute("aria-current", "location");
});

test("settings save, language switch, and floating layer layout stability", async ({ page }) => {
  await gotoSettingsSectionAfterHydration(page, "settings-notifications");
  await expect(page.getByTestId("settings-current-section-header").getByRole("heading", { name: "通知设置" })).toBeVisible();
  await expectLabelControlGap(page.getByLabel("第三方 API 测试号码", { exact: true }), "settings test phone");

  const testPhoneInput = page.getByLabel("第三方 API 测试号码", { exact: true });
  await fillChangedTestPhone(testPhoneInput);
  const saveChangesButton = getSettingsSaveButton(page);
  await expect(saveChangesButton).toBeVisible();
  // 浮层打开后背景可能被 aria-hidden，先保存 ElementHandle 才能比较固定按钮的视觉位置。
  const saveChangesButtonElement = await saveChangesButton.elementHandle();
  if (!saveChangesButtonElement) {
    throw new Error("Missing save button element before opening floating layers");
  }

  const settingsContent = page.getByTestId("settings-main");
  await page.getByTestId("settings-section-nav-desktop").getByRole("link", { name: "预算设置" }).click();
  await expectLabelControlGap(page.getByLabel("月度预算金额", { exact: true }), "settings monthly budget");
  await page.getByTestId("settings-section-nav-desktop").getByRole("link", { name: "显示设置" }).click();
  const settingsBeforeSelect = await captureLayoutSnapshot(page, {
    content: settingsContent,
    saveButton: saveChangesButtonElement,
  });
  expectRootScrollContainer(settingsBeforeSelect);

  const languageSelect = page.getByRole("combobox", { name: "语言" });
  await languageSelect.click();
  await expect(page.getByRole("option", { name: "English" })).toBeVisible();
  const settingsWithSelectOpen = await captureLayoutSnapshot(page, {
    content: settingsContent,
    saveButton: saveChangesButtonElement,
  });
  expect(settingsWithSelectOpen.bodyScrollLocked).toBe(true);
  expectRootScrollContainer(settingsWithSelectOpen);
  expectStableLayout(settingsBeforeSelect, settingsWithSelectOpen, "settings language select");

  await page.keyboard.press("Escape");
  await expect(page.getByRole("option", { name: "English" })).toBeHidden();

  await page.getByTestId("settings-section-nav-desktop").getByRole("link", { name: "账户设置" }).click();
  await page.getByRole("button", { name: "修改密码" }).click();
  const passwordDialog = page.getByRole("dialog", { name: "修改密码" });
  await expect(passwordDialog).toBeVisible();
  const settingsWithPasswordDialogOpen = await captureLayoutSnapshot(page, {
    content: settingsContent,
    saveButton: saveChangesButtonElement,
  });
  expect(settingsWithPasswordDialogOpen.bodyScrollLocked).toBe(true);
  expectRootScrollContainer(settingsWithPasswordDialogOpen);
  expectStableLayout(settingsBeforeSelect, settingsWithPasswordDialogOpen, "settings password dialog");
  await expectLabelControlGap(passwordDialog.getByLabel("当前密码", { exact: true }), "settings current password");
  await expectLabelControlGap(passwordDialog.getByLabel("新密码", { exact: true }), "settings new password");
  await expectLabelControlGap(passwordDialog.getByLabel("确认密码", { exact: true }), "settings confirm password");

  await passwordDialog.getByRole("button", { name: "Close" }).click();
  await expect(passwordDialog).toBeHidden();
  await saveChangesButton.click();
  await expect(saveChangesButton).toBeHidden();

  await page.getByTestId("settings-section-nav-desktop").getByRole("link", { name: "显示设置" }).click();
  await languageSelect.click();
  await page.getByRole("option", { name: "English" }).click();
  await expect(page.getByTestId("settings-current-section-header").getByRole("heading", { name: "Display" })).toBeVisible();
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "中文" }).click();
  await expect(page.getByTestId("settings-current-section-header").getByRole("heading", { name: "显示设置" })).toBeVisible();

  const discardChangesButton = getSettingsDiscardButton(page);
  if (await discardChangesButton.isVisible()) {
    await discardChangesButton.click();
    await expect(discardChangesButton).toBeHidden();
  }
});

test("user navigation distinguishes boxed and continuous themes in both color modes", async ({ page }) => {
  await page.setViewportSize({ width: 1560, height: 900 });
  await page.goto("/users");
  await expect(page.getByRole("heading", {name:"用户管理"})).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const root = page.locator("html");
  const nav = page.getByTestId("app-header-desktop-nav");
  const active = nav.getByRole("link", { name: "用户管理" });
  const other = nav.getByRole("link", { name: "仪表盘" });
  for (const style of ["pixel", "flat", "anime", "premium", "glass", "meow", "naive", "ink"]) {
    await page.getByTestId("account-menu-trigger").click();
    await page.locator(`.interface-style-option:has([data-style-icon="${style}"])`).click();
    await page.keyboard.press("Escape");
    await expect(root).toHaveAttribute("data-interface-style", style);
    for (const mode of ["light", "dark"]) {
      const dark = mode === "dark";
      if (await root.evaluate(el => el.classList.contains("dark")) !== dark) {
        await page.getByTestId("app-header-actions").getByRole("button", { name: "切换主题" }).click();
      }
      await expect.poll(() => root.evaluate(el => el.classList.contains("dark"))).toBe(dark);
      await page.mouse.move(0, 0);
      await expect(active).toHaveAttribute("aria-current", "page");
      if (["glass", "meow", "naive", "ink"].includes(style)) {
        await expect(other).toHaveCSS("border-color", "rgba(0, 0, 0, 0)");
        await expect(other).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        await expect(other).toHaveCSS("box-shadow", "none");
      } else if (style === "anime") {
        expect(await other.evaluate(el => getComputedStyle(el, "::after").borderImageSource)).toContain("anime-lace.svg");
      } else {
        await expect(other).not.toHaveCSS("border-color", "rgba(0, 0, 0, 0)");
      }
      if (style === "premium") {
        await expect(page.locator(".workspace-shell")).toHaveCSS("background-image", /premium-pro-marks/);
      }
      await expect.poll(() => nav.evaluate(node => {
        const links = node.querySelectorAll("a");
        const looks = Array.from(links).map(link => {
          const s = getComputedStyle(link);
          return [s.backgroundColor, s.borderColor, s.boxShadow, s.color].join("/");
        });
        const selected = Array.from(links).findIndex(link => link.getAttribute("aria-current") === "page");
        return selected >= 0 && looks.some(look => look !== looks[selected]);
      })).toBe(true);
      await page.screenshot({ path: `artifacts/nav-review/${style}-${mode}.png`, animations: "disabled" });
    }
  }
});
