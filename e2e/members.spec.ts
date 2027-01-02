import { createProductSubscriptionSeed, deleteProductSubscriptionsByName, productApiFetch } from "./support/product-api";
import { expect, test } from "./support/test";

test("user links can be copied and rotated independently", async ({ page, context, browser }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/users");
  const name = "Test-" + Date.now();
  const id = await createProductSubscriptionSeed(page, {
    name,
    price: "15",
    startDate: "2026-01-01",
    nextBillingDate: "2099-01-01",
    familySharing: {
      enabled: true,
      loginAccount: "member@example.test",
      password: "test-member-password",
      capacity: 2,
    },
    familyVerification: { mode: "none" },
  });
  const result = await productApiFetch(page, "/api/app/sharing/accounts");
  const family = (
    result.json as { data: { accounts: { id: string; subscription: { id: string } }[] } }
  ).data.accounts.find((a) => a.subscription.id === id)!;
  const detail = await productApiFetch(page, "/api/app/sharing/accounts/" + family.id);
  const seat = (detail.json as { data: { seats: { id: string }[] } }).data.seats[0]!;
  const assignment = {
    memberName: name,
    contact: name,
    contactType: "", // Legacy default before the operator confirmed WeChat.
    monthlyPrice: "15",
    billingAmount: "15",
    currency: "CNY",
    billingMonths: 1,
    startDate: "2026-01-01",
    expiresAt: "2099-01-01",
    status: "active",
    notes: "",
    paymentStatus: "paid",
  };
  const saveSeat = async (vacant: boolean, renewal = false) => {
    const latest = await productApiFetch(page, "/api/app/sharing/accounts/" + family.id);
    const current = (latest.json as { data: { seats: { id: string; version: string }[] } }).data.seats.find(
      (s) => s.id === seat.id,
    )!;
    const saved = await productApiFetch(page, "/api/app/sharing/seats/" + seat.id, {
      method: "PUT",
      body: {
        ...assignment,
        expectedVersion: current.version,
        ...(renewal ? { renewal: true, startDate: assignment.expiresAt, expiresAt: "2099-04-01", billingMonths: 3, monthlyPrice: "5" } : {}),
        ...(vacant ? { status: "vacant", memberName: "", contact: "", contactType: "" } : {}),
      },
    });
    expect(saved.ok, saved.body).toBe(true);
  };
  await saveSeat(false);
  await page.reload();
  const row = page.locator("tbody").filter({ hasText: name });
  const menu = row.locator(".member-menu button");
  await row.locator(".member-link button").click();
  const read = () => page.evaluate(() => navigator.clipboard.readText());
  await expect.poll(read).toMatch(/\/u#[A-Za-z0-9_-]{12}$/);
  const original = await read();
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await guest.goto(original);
  await expect(guest.getByText("member@example.test", { exact: true })).toBeVisible();
  await expect(guest.getByText("********", { exact: true })).toBeVisible();
  expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(guest.locator("#member-details")).toContainText("member@example.test");
  await guest.getByRole("button", { name: /显示密码|查看密码|Show password/i }).click();
  await expect(guest.locator("#member-details")).toContainText("test-member-password");
  const updated = await productApiFetch(page, "/api/app/subscriptions/" + id, {
    method: "PATCH",
    body: {
      familySharing: {
        enabled: true,
        loginAccount: "changed@example.test",
        password: "changed-test-password",
        verificationLink: "",
        capacity: 2,
      },
      extra: { familyVerification: { mode: "none" } },
    },
  });
  expect(updated.ok, updated.body).toBe(true);
  await guest.getByRole("button", { name: /隐藏密码|Hide password/i }).click();
  await guest.getByRole("button", { name: /显示密码|查看密码|Show password/i }).click();
  await expect(guest.locator("#member-details")).toContainText("changed@example.test");
  await expect(guest.locator("#member-details")).not.toContainText("changed-test-password");
  await guest.getByRole("button", { name: /显示密码|查看密码|Show password/i }).click();
  await expect(guest.locator("#member-details")).toContainText("changed-test-password");
  await saveSeat(true);
  await guest.reload();
  await expect(guest.getByRole("status")).toContainText(/暂无订阅|No subscriptions/i);
  await page.bringToFront();
  await page.reload();
  await menu.click();
  page.once("dialog", (dialog) => dialog.accept());
  const confirmed = page.waitForResponse(response =>
    response.url().endsWith("/api/app/sharing/members") && response.request().method() === "POST",
  );
  await page.getByRole("menuitem", { name: "确认微信并保留此链接" }).click();
  expect((await confirmed).ok()).toBe(true);
  assignment.contactType = "wechat";
  await saveSeat(false);
  await guest.getByRole("button", { name: /刷新|Refresh/i }).click();
  await expect(guest.locator("#member-details")).toContainText("changed@example.test");
  await page.bringToFront();
  await saveSeat(false, true);
  await page.reload();
  await expect(row.locator(".member-status")).toHaveText("使用中");
  await menu.click();
  await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
  const editor = page.getByRole("dialog");
  await expect(editor.getByText("首次上车日期", { exact: true })).toBeVisible();
  await expect(editor.getByText(assignment.startDate, { exact: true })).toBeVisible();
  await expect(editor.getByText("2099-04-01", { exact: true })).toBeVisible();
  await expect(editor.getByText("续费账期开始日", { exact: true })).toBeVisible();
  await expect(editor.getByRole("region", { name: "车位有效期" }).getByText("使用中", { exact: true })).toBeVisible();
  await editor.getByRole("button", { name: "核对首次上车日期" }).click();
  await page.getByRole("button", { name: "确认并保存日期" }).click();
  await expect(editor).toHaveCount(0);
  await menu.click();
  await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
  await editor.getByRole("button", { name: "月付", exact: true }).click();
  await expect(editor.getByText(/本期总额仍为/)).toBeVisible();
  await editor.getByRole("button", { name: "保存车位" }).click();
  await expect(row).toContainText("2099-02-01");
  await guest.getByRole("button", { name: /刷新|Refresh/i }).click();
  await expect(guest.locator("#member-details")).toContainText("2099-02-01");
  await expect(guest.locator("#member-details")).toContainText(assignment.startDate);
  await expect(guest.locator("#member-details")).toContainText("changed@example.test");
  await page.bringToFront();
  // Simulate legacy history that no longer proves coverage up to the next bill.
  const future = await productApiFetch(page, "/api/app/sharing/seats/" + seat.id, {
    method: "PUT", body: { ...assignment, renewal: true, startDate: "2099-02-02", expiresAt: "2099-05-02", billingMonths: 3, monthlyPrice: "5" },
  });
  expect(future.ok, future.body).toBe(true);
  await page.reload();
  await expect(row.locator(".member-status")).toContainText("未开始");
  await menu.click();
  await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
  await editor.getByRole("button", { name: "提前续费后恢复使用" }).click();
  await page.getByRole("button", { name: "确认连续续费并立即恢复使用" }).click();
  await expect(row.locator(".member-status")).toHaveText("使用中");
  await guest.getByRole("button", { name: /刷新|Refresh/i }).click();
  await expect(guest.locator("#member-details")).toContainText("2099-05-02");
  await expect(guest.locator("#member-details")).toContainText("changed@example.test");
  await page.bringToFront();
  await menu.click();
  page.once("dialog", (d) => d.accept());
  await page.getByText(/重置用户链接|Reset user link/i).click();
  await expect.poll(read).not.toBe(original);
  await guest.getByRole("button", { name: /显示密码|查看密码|Show password/i }).click();
  await expect(guest.getByText(/链接已失效|Link expired/i)).toBeVisible();
  await guest.goto(await read());
  await expect(guest.locator("#member-details")).toContainText("changed@example.test");
  await page.bringToFront();
  await menu.click();
  await expect(page.getByRole("menuitem", { name: /复制用户链接|Copy user link/i })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /删除用户|Delete user/i })).toBeDisabled();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("menuitem", { name: /停用用户链接|Disable user link/i }).click();
  await expect(row.locator(".member-link button")).toHaveCount(0);
  await guest.getByRole("button", { name: /显示密码|查看密码|Show password/i }).click();
  await expect(guest.getByText(/链接已失效|Link expired/i)).toBeVisible();
  await guest.close();
  await saveSeat(true);
  await deleteProductSubscriptionsByName(page, [name]);
});

test("subscription cards switch details at phone and desktop widths", async ({ page }) => {
  const common = { today: "2027-01-01", start: "2026-11-01", end: "2027-01-10", status: "active", number: 2 };
  const items = [
    { ...common, id: "one", platform: "Netflix", accountNumber: 13, accountHint: "n•••x", method: "email" },
    { ...common, id: "two", platform: "Prime Video", accountNumber: 5, accountHint: "p•••e", method: "totp" },
    { ...common, id: "four", platform: "ChatGPT", accountNumber: 2, accountHint: "c•••t", method: "totp" },
    { ...common, id: "three", platform: "HBO", accountNumber: 8, accountHint: "h•••o", method: "none" },
  ];
  await page.route("**/api/member-page", (route) => {
    const data =
      route.request().postDataJSON().action === "mailbox"
        ? { mailboxAddress: "box@example.test", folderNames: ["Netflix 验证", "登录通知"] }
        : { items };
    return route.fulfill({ json: { ok: true, data } });
  });
  await page.goto("/u#" + "a".repeat(43));
  const details = page.locator("#member-details");
  for (const width of [1440, 320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole("button", { name: /Netflix/ }).click();
    await expect(details).toContainText("Netflix #13");
    await expect
      .poll(() =>
        page
          .locator("button[aria-controls=member-details] img")
          .evaluateAll((images) => images.filter((image) => (image as HTMLImageElement).naturalWidth > 0).length),
      )
      .toBe(4);
    await expect(details.locator("img")).toHaveAttribute("alt", "Netflix");
    await expect(details).toContainText("剩余 9 天");
    await expect(details.getByRole("heading", { name: "共享邮箱" })).toHaveCount(0);
    await expect(details).not.toContainText("box@example.test");
    await expect(details).toContainText("Netflix 验证 · 登录通知");
    const card = await page.getByRole("button", { name: /Netflix/ }).boundingBox();
    const panel = await details.boundingBox();
    if (width === 1440) expect(panel!.x).toBeGreaterThan(card!.x + card!.width);
    else expect(panel!.y).toBeGreaterThan(card!.y + card!.height);
    await page.getByRole("button", { name: /Prime Video/ }).click();
    await expect(details).toContainText("在线 2FA 验证");
    await expect(details).not.toContainText("n•••x");
    await page.getByRole("button", { name: /HBO/ }).click();
    await expect(details).toContainText("h•••o");
    await expect(details).toContainText("暂未设置");
    await expect(details.locator("img")).toHaveAttribute("alt", "HBO");
    await expect(details.locator("section")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test("member portal separates temporary errors, empty subscriptions and expired access", async ({
  browser,
  baseURL,
}) => {
  const guest = await browser.newPage({ locale: "zh-CN" });
  try {
    let status = 429;
    let items: object[] = [];
    await guest.route("**/api/member-page", (route) =>
      route.fulfill({
        status,
        json:
          status === 200
            ? { ok: true, data: { items } }
            : { error: { code: "NOT_READY", message: "unavailable" } },
      }),
    );
    await guest.goto(new URL("/u#example12345", baseURL).href);
    const refresh = guest.getByRole("button", { name: "刷新" });
    await expect(guest.getByRole("status")).toContainText("尝试次数过多");
    status = 503;
    await refresh.click();
    await expect(guest.getByRole("status")).toContainText("暂时无法读取");
    status = 200;
    await refresh.click();
    await expect(guest.getByRole("status")).toContainText("暂无订阅");
    items = [
      {
        id: "one",
        platform: "Netflix",
        accountNumber: 17,
        number: 1,
        status: "expired",
        accountHint: "*****@example.test",
        today: "2027-01-02",
        end: "2027-01-15",
      },
    ];
    await refresh.click();
    const details = guest.locator("#member-details");
    await expect(details).toContainText("已过期");
    await expect(details).not.toContainText("已过期 13 天");
    await expect(details).toContainText("*****@example.test");
    await expect(details.getByRole("button")).toHaveCount(0);
  } finally {
    await guest.close();
  }
});

test("member inbox retains recent mail and opens household links separately", async ({ page, context }) => {
  const stamp = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
  const from = "Netflix <info@account.netflix.com>";
  const url = "https://example.test/verify?a=1&b=2";
  await context.route("https://example.test/**", route => route.fulfill({ body: "Verified" }));
  await page.route("**/api/member-page", route => {
    const { action, message, cursor } = route.request().postDataJSON();
    const json = (data: unknown) => route.fulfill({ json: { ok: true, data } });
    if (!action) return json({ items: [{ id: "one", platform: "Netflix", accountNumber: 23, number: 2,
      status: "active", loginAccount: "stream@example.test", hasPassword: true, method: "email",
      today: "2027-01-02", start: "2027-01-02", end: "2027-04-02", windowMinutes: 30 }] });
    if (action === "mailbox") return json({ mailboxAddress: "mail@example.test", folderNames: ["Netflix"] });
    if (message === "home") return json({ bodyText: "fallback", bodyHtml: '<a href="https://example.test/verify?a=1&amp;b=2">确认同户</a>' });
    if (message === "notice") return json({ bodyText: "详情 " + url });
    if (cursor === "more") return json({ items: [{ id: "notice", subject: "您的帐户在新设备上登录", from, receivedAt: stamp(18) }] });
    return json({ nextCursor: "more", items: [
      { id: "old", subject: "过期测试邮件", receivedAt: stamp(31) },
      { id: "login", subject: "Netflix：您的登录代码", from, receivedAt: stamp(8), snippet: "输入此代码登录 输入此代码登录 0382 在您的设备上输入以上代码" },
      { id: "home", subject: "确认您的 Netflix 同户设备", from, receivedAt: stamp(2) },
    ] });
  });
  await page.goto("/u#example12345");
  await expect(page.getByText("最近 30 分钟").locator("..")).toContainText("Netflix");
  await expect(page.getByText("过期测试邮件")).toHaveCount(0);
  await expect(page.locator("output")).toHaveText("0382");
  await page.getByText("加载更多邮件").click();
  const home = page.getByRole("button", { name: /确认您的 Netflix/ });
  await home.click();
  const link = page.frameLocator("iframe").getByRole("link", { name: "确认同户" });
  await expect(link).toHaveAttribute("href", url);
  const popup = context.waitForEvent("page");
  await link.click();
  const next = await popup;
  await expect(next).toHaveURL(url);
  await next.close();
  await page.getByRole("dialog").getByRole("button", { name: "关闭" }).click();
  await expect(home).toBeVisible();
  await page.getByText("您的帐户在新设备上登录").click();
  await expect(page.getByRole("dialog").getByRole("link")).toHaveAttribute("href", url);
});

test("mobile codes recover from an expired response and renew without clicking", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 740 });
  let attempts = 0;
  let expires = 0;
  await page.route("**/api/member-page", route => {
    const { action } = route.request().postDataJSON();
    if (action === "totp" && ++attempts === 1) {
      return route.fulfill({ json: { ok: true, data: { code: "000000", validUntil: new Date(0).toISOString() } } });
    }
    if (!expires && action === "totp") expires = Date.now() + 2000;
    const first = Date.now() < expires;
    const data = action === "totp"
      ? { code: first ? "012345" : "654321", validUntil: new Date(first ? expires : Date.now() + 30000).toISOString() }
      : { items: [
        { id: "one", platform: "PrimeVideo", accountNumber: 1, number: 4, loginAccount: "prime01@example.test", hasPassword: true, start: "2027-01-02", method: "totp", status: "active", today: "2027-01-02", end: "2027-04-02" },
        { id: "two", platform: "Netflix", accountNumber: 4, number: 1, method: "none", status: "active", end: "2027-04-10" },
        { id: "three", platform: "HBO MAX", accountNumber: 4, number: 2, method: "none", status: "active", end: "2027-07-13" },
      ] };
    return route.fulfill({ json: { ok: true, data } });
  });
  await page.goto("/u#example12345");
  await expect(page.locator("output")).toHaveText("012345");
  await expect(page.locator("output")).toHaveText("654321");
  await expect(page.locator("output")).toBeInViewport();
  const account = page.getByText("prime01@example.test", { exact: true });
  const password = page.getByText("********", { exact: true });
  await expect(account).toBeInViewport();
  await expect(password).toBeInViewport();
  expect((await account.boundingBox())!.y).toBeLessThan((await password.boundingBox())!.y);
  expect((await password.boundingBox())!.y).toBeLessThan((await page.locator("output").boundingBox())!.y);
  await page.screenshot({ path: testInfo.outputPath("mobile-totp.png") });
  await page.getByRole("button", { name: /Netflix/ }).click();
  await expect(page.locator("output")).toHaveCount(0);
});
