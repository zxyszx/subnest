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

test("shared mail respects narrow layouts and reflows desktop-only tables", async ({ page }) => {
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
