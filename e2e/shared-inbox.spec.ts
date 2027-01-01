import { expect, test } from "./support/test";

test.use({ expectedFailedResource: "/api/shared-inbox/browser-test/messages" });

test("shared mailbox retries failed reads and opens older messages", async ({ page }) => {
  let allowList = false;
  let allowDetail = false;
  await page.route("**/api/shared-inbox/browser-test/messages**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/older")) {
      if (!allowDetail) {
        return route.fulfill({ status: 502, json: { error: { code: "NEWSZXCN_UPSTREAM_FAILED", message: "Unavailable" } } });
      }
      return route.fulfill({ json: { ok: true, data: { id: "older", subject: "Older mail", bodyText: "Older verification message" } } });
    }
    if (url.pathname.endsWith("/latest")) {
      return route.fulfill({ json: { ok: true, data: { id: "latest", subject: "Latest mail", bodyText: "Latest message" } } });
    }
    if (url.searchParams.get("cursor") === "30") {
      return route.fulfill({ json: { ok: true, data: { items: [{ id: "older", subject: "Older mail" }] } } });
    }
    if (!allowList) {
      return route.fulfill({ status: 502, json: { error: { code: "NEWSZXCN_READ_DENIED", message: "Unavailable" } } });
    }
    return route.fulfill({ json: { ok: true, data: { items: [{ id: "latest", subject: "Latest mail" }], nextCursor: "30", mailboxAddress: "shared@example.test" } } });
  });

  await page.goto("/s/browser-test");
  await expect(page.getByRole("alert")).toContainText("邮箱授权无法读取");
  allowList = true;
  await page.getByRole("button", { name: "刷新邮件" }).click();
  await page.getByRole("button", { name: "加载更多邮件" }).click();
  await page.getByRole("button", { name: /Older mail/ }).click();
  await expect(page.getByRole("alert")).toContainText("暂时无法读取共享收件箱");
  allowDetail = true;
  await page.locator("article").getByRole("button", { name: "刷新邮件" }).click();
  await expect(page.getByText("Older verification message")).toBeVisible();
});

test("shared mail respects narrow layouts and reflows desktop-only tables", async ({ page, isMobile }) => {
  const item = { id: "responsive", subject: "Responsive mail" };
  const bodyHtml = `<head><style>@media(max-width:600px){.desktop{display:none!important}}</style></head>
    <body><span class="desktop">Desktop only</span>
    <table width="640" style="min-width:640px;width:640px"><tr><td nowrap width="640" style="padding:0 48px">
    <div style="width:600px;min-width:600px"><table width="600"><tr><td>
    <a href="https://example.test" style="white-space:nowrap">${"long-link-".repeat(12)}</a>
    </td></tr></table></div></td></tr></table></body>`;
  await page.route("**/api/shared-inbox/browser-test/messages**", (route) =>
    route.fulfill({ json: { ok: true, data: new URL(route.request().url()).pathname.endsWith("/responsive")
      ? { ...item, bodyHtml } : { items: [item] } } }));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/s/browser-test");
  await page.getByRole("button", { name: /Responsive mail/ }).click();
  const frame = page.frameLocator("article iframe");
  await expect(frame.locator("a")).toBeVisible();
  for (const width of [375, 320, 430, 768]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(frame.locator(".desktop")).toBeHidden();
    for (const root of [page.locator("html"), frame.locator("html")]) {
      await expect.poll(() => root.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
  }
  if (isMobile) return; // Desktop template is verified in the desktop project.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(frame.locator(".desktop")).toBeVisible();
  await expect(frame.locator("table").first()).toHaveCSS("min-width", "640px");
});

test.describe("touch inbox", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test("opens a fixed-width message without media queries and returns to the list", async ({ page }) => {
    const item = { id: "fixed", subject: "Touch mail" };
    const bodyHtml = '<table width="100%"><tr><td><table style="width:680px"><tr><td><p>Mobile message</p></td></tr></table></td></tr></table>';
    await page.route("**/api/shared-inbox/browser-test/messages**", (route) =>
      route.fulfill({ json: { ok: true, data: new URL(route.request().url()).pathname.endsWith("/fixed")
        ? { ...item, bodyHtml } : { items: [item] } } }));
    await page.goto("/s/browser-test");
    const row = page.getByRole("button", { name: /Touch mail/ });
    await row.tap();
    const frame = page.frameLocator("article iframe");
    await expect(frame.getByText("Mobile message")).toBeVisible();
    expect(await frame.locator("html").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.getByRole("button", { name: "返回列表" }).tap();
    await expect(row).toBeVisible();
  });
});

test("copies the login code from the mobile list without opening the message", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (value: string) => {
      document.documentElement.dataset.copied = value;
    } } });
  });
  const item = { id: "login", from: "info@account.netflix.com", subject: "Your Netflix sign-in code" };
  await page.route("**/api/shared-inbox/browser-test/messages**", (route) =>
    route.fulfill({ json: { ok: true, data: new URL(route.request().url()).pathname.endsWith("/login")
      ? { ...item, bodyHtml: "<p>Sign-in code</p><div>012345</div>" }
      : { items: [item, { ...item, id: "invoice", subject: "Invoice 123456" }] } } }));
  await page.goto("/s/browser-test");
  const badge = page.getByRole("button", { name: "复制验证码" });
  await expect(badge).toContainText("012345");
  await badge.click();
  await expect(page.locator("html")).toHaveAttribute("data-copied", "012345");
  await expect(page.getByRole("button", { name: "已复制" })).toBeVisible();
  await expect(page.locator("article")).toBeHidden();
  await page.getByRole("button", { name: /Your Netflix sign-in code/ }).click();
  await expect(page.locator("article")).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test(`Netflix badge and responsive mail in ${scheme} mode`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "Exercises four viewport widths in one run");
    await page.emulateMedia({ colorScheme: scheme });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async (value: string) => {
        document.documentElement.dataset.copied = value;
      } } });
    });
    const item = { id: "one", from: "info@account.netflix.com", fromName: "Netflix", subject: "Netflix：您的登录代码",
      snippet: "输入此代码登录 输入此代码登录 0382 在您的设备上输入以上代码，以登录 Netflix。此代码将于 15 分钟后失效。" };
    const bodyHtml = `<style>.mobile{display:none}@media(max-width:600px){.mobile{display:block}.desktop{display:none}}</style>
      <table width="640" style="width:640px;min-width:640px"><tr><td style="padding:20px">
      <strong style="color:#d00;font-size:24px">NETFLIX</strong><h2>输入此代码登录</h2>
      <b style="font-size:32px;letter-spacing:4px">0382</b>
      <p class="mobile">请在您的设备上输入以上代码。</p><p class="desktop">在您的设备上输入以上代码，以登录 Netflix。</p>
      <p>此代码将于 15 分钟后失效。</p><p>如非本人操作，请忽略此邮件。</p>
      <img alt="" width="600" height="1" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="></td></tr></table>`;
    let extra = 0;
    await page.route("**/api/shared-inbox/browser-test/messages**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/two")) extra++;
      return route.fulfill({ json: { ok: true, data: path.endsWith("/one") ? { ...item, bodyHtml } :
        { mailboxAddress: "demo@example.test", windowMinutes: 30, items: [item, { ...item, id: "two", subject: "Netflix：会员服务通知", snippet: "查看您的会员服务信息。" }] } } });
    });
    const capture = async (name: string) => {
      if (process.env.SN_CAPTURE_DIR) await page.screenshot({ path: `${process.env.SN_CAPTURE_DIR}/${scheme}-${name}.png` });
    };
    for (const width of [320, 390, 430, 1440]) {
      await page.setViewportSize({width, height: width === 1440 ? 900 : 844});
      await page.goto("/s/browser-test");
      const badge = page.getByRole("button", { name: "复制验证码" });
      await expect(badge).toHaveText(/0382/);
      await expect(page.locator("html")).toHaveClass(scheme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
      const frame = page.frameLocator("article iframe");
      await frame.locator("body").waitFor({ state: "attached" });
      const box = await badge.boundingBox();
      expect(box?.height).toBe(22);
      await capture(String(width));
      await badge.click();
      const done = page.getByRole("button", { name: "已复制", exact: true });
      await expect(done).toHaveClass(/bg-green/);
      expect(await done.boundingBox()).toEqual(box);
      await expect(page.locator("html")).toHaveAttribute("data-copied", "0382");
      await capture(width + "-copied");
      if (width < 768) {
        await expect(page.locator("article")).toBeHidden();
        await page.getByText(item.snippet, { exact: true }).click();
      }
      await expect(frame.locator(width < 768 ? ".mobile" : ".desktop")).toBeVisible();
      await expect(frame.locator(width < 768 ? ".desktop" : ".mobile")).toBeHidden();
      expect(await frame.locator("html").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await capture(width + "-detail");
      if (width < 768) await page.getByRole("button", {name:"返回列表"}).click();
      await expect(badge).toBeVisible({timeout:3500});
    }
    expect(extra).toBe(0);
  });
}

test("clipboard denial, credential copy, link isolation and expiry", async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (value: string) => {
      if (value === "0382") throw new Error("denied");
      document.documentElement.dataset.copied = value;
    } } });
    document.execCommand = () => false;
  });
  let expired = false;
  await page.route("**/api/shared-inbox/*/messages**", route => {
    const path = new URL(route.request().url()).pathname;
    const first = path.includes("/first-test/");
    const item = { id: "same", from: "info@netflix.com", subject: "Netflix：您的登录代码", snippet: first ? "输入此代码登录 0382" : "输入此代码登录 0714" };
    if (expired) return route.fulfill({status:403,json: {error:{code:"LINK_EXPIRED",message:"expired"}}});
    return route.fulfill({json:{ok:true,data:path.endsWith("/same") ? item : {items:[item], loginAccount:"demo@example.test", password:"sample-only", seat:{number:1,memberName:"Demo",expiresAt:null}}}});
  });
  await page.goto("/s/first-test");
  const badge = page.getByRole("button", { name: "复制验证码" });
  await badge.click();
  await expect(page.getByText("复制失败").first()).toBeVisible();
  await expect(badge).toBeVisible();
  await page.getByRole("button", {name:"查看账号"}).click();
  await page.locator("#shared-account-details").getByText("demo@example.test").click();
  await expect(page.locator("html")).toHaveAttribute("data-copied", "demo@example.test");
  await page.getByRole("button", {name:"复制密码"}).click();
  await expect(page.locator("html")).toHaveAttribute("data-copied", "sample-only");
  await page.evaluate(() => {
    history.pushState({}, "", "/s/browser-test");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(badge).toContainText("0714");
  await expect(page.locator("main")).not.toContainText("0382");
  await expect(page.locator("#shared-account-details")).toHaveCount(0);
  expired = true;
  await page.getByRole("button", {name:"刷新邮件"}).click();
  await expect(page.getByRole("alert")).toContainText("分享链接已过期");
  await expect(badge).toHaveCount(0);
});

test("withdrawn messages lose their preview and mobile readers return to the list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  const first = { id: "first", subject: "First notice", bodyText: "First body" };
  const second = { id: "second", subject: "Second notice", bodyText: "Second body" };
  const removed = { id: "removed", from: "info@netflix.com", subject: "Netflix：您的登录代码", snippet: "输入此代码登录 0382" };
  let changed = false;
  await page.route("**/api/shared-inbox/browser-test/messages**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/removed")) return route.fulfill({ status: 404, json: { error: { code: "NEWSZXCN_MESSAGE_UNAVAILABLE", message: "Unavailable" } } });
    const data = path.endsWith("/first") ? first : path.endsWith("/second") ? second : { items: changed ? [second] : [first, removed, second] };
    return route.fulfill({ json: { ok: true, data } });
  });
  await page.goto("/s/browser-test");
  await expect(page.getByRole("button", { name: "复制验证码" })).toBeVisible();
  await page.getByRole("button", { name: /您的登录代码/ }).click();
  await expect(page.getByRole("button", { name: "First notice" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("0382");
  await page.getByRole("button", { name: "First notice" }).click();
  await expect(page.getByText("First body")).toBeVisible();
  changed = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("button", { name: "Second notice" })).toBeVisible();
  await expect(page.locator("article")).toBeHidden();
  await page.getByRole("button", { name: "Second notice" }).click();
  await expect(page.getByText("Second body")).toBeVisible();
});

test("refresh highlights only arrivals, not initial or paginated mail", async ({page}) => {
  const item = { id: "old", subject: "Previous", receivedAt: new Date(Date.now() - 120000).toISOString() };
  const recent = { id: "new", subject: "Incoming", receivedAt: new Date().toISOString() };
  let arrived = false;
  await page.route("**/api/shared-inbox/browser-test/messages**", route => {
    const url = new URL(route.request().url());
    const data = url.search ? {items:[{...item, id:"older", subject:"Archive"}]} :
      url.pathname.endsWith("/old") ? item : {items: arrived ? [recent, item] : [item], nextCursor:"30"};
    return route.fulfill({json:{ok:true,data}});
  });
  await page.goto("/s/browser-test");
  await expect(page.getByText("2分钟前")).toBeVisible();
  const mark = page.locator("[data-arrival]");
  await expect(mark).toHaveCount(0);
  await page.getByRole("button", {name:"加载更多邮件"}).click();
  await expect(page.getByText("Archive")).toBeVisible();
  await expect(mark).toHaveCount(0);
  arrived = true;
  await page.getByRole("button", {name:"刷新邮件"}).click();
  await expect(mark).toContainText("Incoming");
  expect(await mark.evaluate(el => getComputedStyle(el, "::before").width)).toBe("3px");
  if (process.env.SN_CAPTURE_DIR) await page.screenshot({path: `${process.env.SN_CAPTURE_DIR}/arrival-${test.info().project.name}.png`});
  await expect(mark.locator("time")).toHaveText("刚刚");
  await expect(mark).toHaveCount(0, {timeout: 8500});
});
