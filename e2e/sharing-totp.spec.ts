import { expect, test } from "./support/test";
import { createProductSubscriptionSeed, deleteProductSubscriptionsByName, productApiFetch } from "./support/product-api";
import { SUBSCRIPTION_SEARCH_PLACEHOLDER, uniqueE2EName } from "./support/subscriptions";

test("family 2FA matches accounts, wraps long emails and verifies a member link after parent billing is due", async ({ page }, testInfo) => {
  const name = uniqueE2EName(testInfo, "family-totp");
  const account = "primevideo02.long-family-account-name@verification.example.test";
  let otpId = "";
  await page.addInitScript(() => localStorage.setItem("renewlet_theme_mode", "light"));
  await page.goto("/subscriptions");
  try {
    const otpResult = await productApiFetch(page, "/api/app/online-totp/accounts", { method: "POST", body: { platformName: "PrimeVideo", serviceName: name, accountNumber: 3, account, logo: "", secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", enabled: true, sharingEnabled: true } });
    expect(otpResult.ok, otpResult.body).toBe(true);
    otpId = (otpResult.json as { data: { account: { id: string } } }).data.account.id;
    await page.goto("/online-2fa");
    const otpRow = page.getByTestId("online-totp-account").filter({ hasText: account });
    await expect(otpRow).toBeVisible();
    await expect(otpRow.getByRole("button", { name: "分享链接", exact: true })).toBeEnabled();
    await otpRow.getByTitle("编辑").click();
    const otpDialog = page.getByRole("dialog", { name: "编辑 2FA 账号" });
    await expect(otpDialog.getByLabel("账号", { exact: true })).toHaveValue(account);
    await otpDialog.getByRole("button", { name: "重置分享链接", exact: true }).click();
    await expect(page.getByRole("alertdialog", { name: "确认重置分享链接？" })).toBeVisible();
    await page.getByRole("alertdialog").getByRole("button", { name: "取消", exact: true }).click();
    await otpDialog.getByRole("button", { name: "删除", exact: true }).click();
    await expect(page.getByRole("alertdialog", { name: "确认删除此 2FA 账号？" })).toBeVisible();
    await page.getByRole("alertdialog").getByRole("button", { name: "取消", exact: true }).click();
    await otpDialog.getByRole("button", { name: "取消", exact: true }).click();
    const pastDate = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const subscriptionId = await createProductSubscriptionSeed(page, { name, price: "49.9", currency: "SGD", billingCycle: "monthly", startDate: "2026-09-03", nextBillingDate: pastDate, autoCalculateNextBillingDate: false });
    const patched = await productApiFetch(page, `/api/app/subscriptions/${subscriptionId}`, { method: "PATCH", body: { platformName: "PrimeVideo", accountNumber: 3, billingCycle: "annual", familySharing: { enabled: true, loginAccount: account, password: "e2e-only-password", verificationLink: "", capacity: 2 }, extra: { familyVerification: { mode: "totp", totpAccountId: otpId } } } });
    expect(patched.ok, patched.body).toBe(true);
    await page.setViewportSize({ width: 375, height: 900 });
    await page.goto("/subscriptions");
    await page.getByPlaceholder(SUBSCRIPTION_SEARCH_PLACEHOLDER).fill(name);
    const card = page.getByTestId("subscription-card").filter({ hasText: account });
    const email = card.getByTestId("subscription-card-family-account");
    await expect(email).toHaveText(account);
    await page.evaluate(() => document.documentElement.classList.remove("dark"));
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(email).toBeVisible();
      await expect(email).toHaveAttribute("title", account);
      expect(await card.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      await card.screenshot({ path: testInfo.outputPath(`family-account-${width}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/sharing");
    await expect(page.getByTestId("sharing-mobile-account").filter({ hasText: account }).getByText("已到期", { exact: true })).toBeVisible();
    const accountsResult = await productApiFetch(page, "/api/app/sharing/accounts");
    const family = (accountsResult.json as { data: { accounts: { id: string; subscription: { id: string } }[] } }).data.accounts.find((item) => item.subscription.id === subscriptionId)!;
    const detailResult = await productApiFetch(page, `/api/app/sharing/accounts/${family.id}`);
    const seats = (detailResult.json as { data: { seats: { id: string }[] } }).data.seats;
    for (const [index, seat] of seats.entries()) {
      const assigned = await productApiFetch(page, `/api/app/sharing/seats/${seat.id}`, { method: "PUT", body: { memberName: `Member ${index + 1}`, contact: "", contactType: "", monthlyPrice: "5", currency: "CNY", billingMonths: 1, startDate: "2026-01-01", expiresAt: "2099-01-01", status: "active", notes: "", paymentStatus: "paid" } });
      expect(assigned.ok, assigned.body).toBe(true);
    }
    const paused = await productApiFetch(page, `/api/app/sharing/seats/${seats[1]!.id}`, {
      method: "PUT",
      body: { memberName: "Member 2", contact: "", contactType: "", monthlyPrice: "5", currency: "CNY", billingMonths: 1, startDate: "2026-01-01", expiresAt: "2099-01-01", status: "paused", notes: "", paymentStatus: "paid" },
    });
    expect(paused.ok, paused.body).toBe(true);
    const directory = await productApiFetch(page, "/api/app/sharing/members");
    expect(directory.ok, directory.body).toBe(true);
    const profile = (directory.json as { data: { items: { profile: string; seat: { id: string } }[] } }).data.items.find(item => item.seat.id === seats[0]!.id)!.profile;
    const copied = await productApiFetch(page, "/api/app/sharing/members", { method: "POST", body: { action: "copy", id: profile } });
    expect(copied.ok, copied.body).toBe(true);
    const key = (copied.json as { data: { key: string } }).data.key;
    expect(key).toHaveLength(12);
    await page.goto("/sharing");
    const sharingRow = page.getByTestId("sharing-mobile-account").filter({ hasText: account });
    await expect(sharingRow.getByText("2/2", { exact: true })).toBeVisible();
    await expect(sharingRow.getByText("空闲 1 位", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "有空位", exact: true }).click();
    await expect(sharingRow).toBeHidden();
    await page.getByRole("button", { name: "有空位", exact: true }).click();
    await expect(sharingRow).toBeVisible();
    await page.setViewportSize({ width: 375, height: 700 });
    await page.goto("/u#" + key);
    const code = page.locator("#member-details output");
    await expect(code).toHaveText(/^\d{6}$/);
    await expect(code).toBeInViewport();
    await expect(page.getByText(account, { exact: true })).toBeInViewport();
    await expect(page.getByText("********", { exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.setViewportSize({ width: 1440, height: 900 });
    const details = page.locator("#member-details");
    await expect(details).toContainText(account);
    await details.getByRole("button", { name: /显示密码|查看密码/ }).click();
    await expect(details).toContainText("e2e-only-password");
    await expect(details.getByRole("button", { name: "获取验证码" })).toHaveCount(0);
    await expect(details.locator("output")).toHaveText(/^\d{6}$/);
    await page.goto("/sharing");
    await sharingRow.getByRole("button", { name: /^账号资料 ·/ }).click({ position: { x: 8, y: 8 } });
    const memberDialog = page.getByRole("dialog", { name: "管理车友", exact: true });
    await expect(memberDialog.getByRole("button", {name:"辅助验证"})).toHaveCount(0);
    await memberDialog.getByRole("button", {name:"编辑家庭共享"}).click();
    await expect(page.getByRole("radio", {name:"在线 2FA 验证"})).toBeVisible();
    await page.route("**/api/app/admin/newszxcn/mailboxes", route =>
      route.fulfill({ json: { ok: true, data: { items: [{ id: "family", address: account }] } } }));
    await page.route("**/api/app/admin/newszxcn/mailboxes/family/folders", route =>
      route.fulfill({ json: { ok: true, data: { items: [{ id: "movies", name: "Netflix" }] } } }));
    const editor = page.getByRole("dialog", { name: "编辑家庭共享" });
    await editor.getByRole("radio", { name: "共享邮箱" }).click();
    const summary = editor.locator("summary").filter({ hasText: "授权文件夹" });
    await summary.click();
    const folder = editor.getByRole("checkbox", { name: "Netflix" });
    await folder.check();
    await expect(folder).toBeChecked();
    await summary.click();
    await expect(summary).toContainText("Netflix");
    await page.mouse.click(4, 4);
    await page.keyboard.press("Escape");
    await expect(editor).toBeVisible();
    await summary.click();
    await expect(folder).toBeChecked();
    await page.route("**/api/app/subscriptions/" + subscriptionId, route =>
      route.request().method() === "PATCH"
        ? route.fulfill({ json: { ok: false, error: { code: "SAVE_FAILED", message: "Save failed" } } })
        : route.continue());
    const saveRequest = page.waitForRequest(request => request.method() === "PATCH" && request.url().endsWith(subscriptionId));
    await editor.getByRole("button", { name: "保存账号" }).click();
    expect((await saveRequest).postDataJSON().extra.familyVerification.folderIds).toEqual(["movies"]);
    await expect(editor.getByRole("button", { name: "保存账号" })).toBeEnabled();
    await expect(folder).toBeChecked();
    await editor.getByRole("button", { name: "取消", exact: true }).click();
    await expect(editor).toBeHidden();
  } finally {
    await page.goto("/subscriptions");
    await expect(page.getByPlaceholder(SUBSCRIPTION_SEARCH_PLACEHOLDER)).toBeVisible();
    await deleteProductSubscriptionsByName(page, [name]);
    if (otpId) await productApiFetch(page, `/api/app/online-totp/accounts/${otpId}`, { method: "DELETE" });
  }
});
