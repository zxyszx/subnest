import { mkdir, writeFile } from "node:fs/promises";
import { expect, test } from "./support/test";
import { checkEditorLayout } from "./support/editor-layout";
import { createProductSubscriptionSeed, deleteProductSubscriptionsByName, productApiFetch } from "./support/product-api";
import { expectNoHorizontalOverflow } from "./support/layout";
import { subscriptionCard, SUBSCRIPTION_SEARCH_PLACEHOLDER } from "./support/subscriptions";

test("mobile subscription and sharing everyday operation audit", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const now = new Date();
  await page.clock.setFixedTime(now);
  let today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(now);
  const dateAtOffset = (days: number) => {
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  const output = "artifacts/mobile-list-audit";
  await mkdir(output, { recursive: true });
  const names = ["Mobile Audit Netflix", "Mobile Audit YouTube"];
  const observations: Record<string, unknown> = {};
  const shot = async (name: string) => {
    await page.screenshot({ path: `${output}/${name}.png`, animations: "disabled" });
  };
  await page.goto("/subscriptions");
  const settingsResult = await productApiFetch(page, "/api/app/settings");
  expect(settingsResult.ok, settingsResult.body).toBe(true);
  const zone = (settingsResult.json as { data: { settings: { timezone: string } } }).data.settings.timezone;
  today = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(now);
  try {
    for (const [index, name] of names.entries()) {
      const id = await createProductSubscriptionSeed(page, {
        name, price: "8500", currency: "NGN", startDate: dateAtOffset(-30), nextBillingDate: today, autoRenew: false,
        familySharing: { enabled: true, loginAccount: `audit${index}@example.test`, capacity: index === 0 ? 5 : 12 },
        familyVerification: { mode: "none" },
      });
      const patched = await productApiFetch(page, `/api/app/subscriptions/${id}`, {
        method: "PATCH", body: { platformName: index === 0 ? "服务器" : name, accountNumber: 10 + index, paymentMethod: "credit_card", cardLast4: "6109" },
      });
      expect(patched.ok, patched.body).toBe(true);
    }
    const accounts = await productApiFetch(page, "/api/app/sharing/accounts");
    const account = (accounts.json as { data: { accounts: { id: string; loginAccount: string }[] } }).data.accounts.find((item) => item.loginAccount === "audit0@example.test")!;
    const detail = await productApiFetch(page, `/api/app/sharing/accounts/${account.id}`);
    const seat = (detail.json as { data: { seats: { id: string }[] } }).data.seats[0]!;
    const assigned = await productApiFetch(page, `/api/app/sharing/seats/${seat.id}`, {
      method: "PUT", body: { memberName: "Audit Member", contact: "", contactType: "", monthlyPrice: "15", currency: "CNY", billingMonths: 3, startDate: dateAtOffset(-90), expiresAt: today, status: "active", notes: "", paymentStatus: "paid" },
    });
    expect(assigned.ok, assigned.body).toBe(true);

    // Correcting dates must not silently erase the old debt. Void it explicitly.
    const laterPeriod = await productApiFetch(page, `/api/app/sharing/seats/${seat.id}`, {
      method: "PUT", body: { memberName: "Audit Member", contact: "", contactType: "", billingAmount: "45", monthlyPrice: "15", currency: "CNY", billingMonths: 3, startDate: dateAtOffset(-30), expiresAt: dateAtOffset(60), status: "active", notes: "", paymentStatus: "pending" },
    });
    expect(laterPeriod.ok, laterPeriod.body).toBe(true);
    expect((laterPeriod.json as { data: { account: { outstandingAmountByCurrency: Record<string, string> } } }).data.account.outstandingAmountByCurrency).toEqual({ CNY: "45" });
    const corrected = await productApiFetch(page, `/api/app/sharing/seats/${seat.id}`, {
      method: "PUT", body: { memberName: "Audit Member", contact: "", contactType: "", billingAmount: "15", monthlyPrice: "15", currency: "CNY", billingMonths: 1, startDate: dateAtOffset(-30), expiresAt: today, status: "active", notes: "", paymentStatus: "paid" },
    });
    expect(corrected.ok, corrected.body).toBe(true);
    const correctedSeat = (corrected.json as { data: { seats: { id: string; currentReceivable: { amount: string; status: string } }[] } }).data.seats.find((row) => row.id === seat.id)!;
    expect(correctedSeat.currentReceivable.amount).toBe("15");
    expect(correctedSeat.currentReceivable.status).toBe("paid");
    const correctedAccount = (corrected.json as { data: { account: { outstandingAmount: string; outstandingAmountByCurrency: Record<string, string> } } }).data.account;
    expect(correctedAccount.outstandingAmountByCurrency).toEqual({ CNY: "45" });
    const ledger = await productApiFetch(page, `/api/app/sharing/accounts/${account.id}/ledger`);
    const bills = (ledger.json as { data: { bills: { id: string; status: string; amount: string; version: string }[] } }).data.bills;
    const oldBill = bills.find((bill) => bill.status === "pending" && bill.amount === "45")!;
    const replacement = bills.find((bill) => bill.status === "paid" && bill.amount === "15")!;
    const voided = await productApiFetch(page, `/api/app/sharing/receivables/${oldBill.id}/commands`, {
      method: "POST", body: { requestId: crypto.randomUUID(), expectedVersion: oldBill.version, action: "void", amount: "0", reason: "Corrected billing period", replacementId: replacement.id },
    });
    expect(voided.ok, voided.body).toBe(true);

    await page.reload();
    const search = page.getByPlaceholder(SUBSCRIPTION_SEARCH_PLACEHOLDER);
    await expect(search).toBeVisible();
    // Other suites may leave accounts before this fixture in the virtualized list.
    await search.fill(names[0]!);
    await expect(subscriptionCard(page, names[0]!)).toBeVisible();
    await expect(page.getByTestId("app-header-mobile-menu")).toBeVisible();
    await expect(page.getByTestId("app-header-mobile-nav")).toHaveCount(0);
    const addButton = page.getByRole("button", { name: "添加订阅", exact: true });
    await expect(addButton).toBeVisible();
    await addButton.click({ trial: true });
    await expectNoHorizontalOverflow(page, "subscription first screen");
    await shot("01-subscriptions-first-screen");
    observations.subscriptionQuickDueFiltersVisible = await page.getByRole("button", { name: /今日续费|逾期订阅/ }).count();
    expect(observations.subscriptionQuickDueFiltersVisible).toBe(2);
    await search.fill("");
    await page.getByRole("button", { name: "今日续费", exact: true }).click();
    await expect(subscriptionCard(page, names[0]!)).toBeVisible();
    await page.getByRole("button", { name: "逾期订阅", exact: true }).click();
    await expect(subscriptionCard(page, names[0]!)).toBeHidden();
    await page.getByRole("button", { name: "全部状态", exact: true }).click();
    await search.fill("10");
    const card = subscriptionCard(page, names[0]!);
    await expect(card).toBeVisible();
    await expect(card.getByRole("heading", { name: names[0]!, exact: true })).toBeVisible();
    await expect(card.getByText("服务器", { exact: true })).toBeVisible();
    await expect(card.getByTestId("subscription-card-mobile-payment")).toContainText("信用卡");
    await expect(card.getByTestId("subscription-card-mobile-payment")).toContainText("6109");
    await expect(subscriptionCard(page, names[1]!)).toBeHidden();
    await card.getByRole("button", { name: "续费", exact: true }).click();
    const renewal = page.getByRole("dialog", { name: /续订/ });
    await expect(renewal).toBeVisible();
    await expectNoHorizontalOverflow(page, "subscription renewal");
    await shot("02-subscription-renewal");
    await renewal.getByRole("button", { name: "取消", exact: true }).click();

    await page.route(`**/api/app/sharing/accounts/${account.id}`, async route => {
      const response = await route.fetch();
      const json = await response.json();
      json.data.account.verificationMode = "email";
      await route.fulfill({ response, json });
    });
    const mailboxPath = "**/api/app/admin/newszxcn/mailboxes*";
    const linksPath = "**/api/app/admin/shared-inbox-links*";
    const foldersPath = "**/api/app/admin/newszxcn/mailboxes/audit/folders*";
    await page.route(foldersPath, route => route.fulfill({ json: { ok: true, data: { items: [{ id: "Inbox", name: "Inbox", role: "inbox" }] } } }));
    const mailboxAddress = "audit0@example.test";
    await page.route(mailboxPath, route => route.fulfill({ json: { ok: true, data: { items: [{ id: "audit", address: mailboxAddress }] } } }));
    await page.route(linksPath, route => route.fulfill({ json: { ok: true, data: { links: [{
      id: "audit", mailboxId: "audit", mailboxAddress, shortUrl: "https://example.test/s/" + "a".repeat(80),
      folderIds: ["Inbox"], windowMinutes: 30, expiresAt: null, status: "active",
      createdAt: now.toISOString(), updatedAt: now.toISOString(),
    }] } } }));
    await page.goto("/sharing");
    const mobileAccount = page.getByTestId("sharing-mobile-account").filter({ hasText: "audit0@example.test" });
    await expect(mobileAccount).toBeVisible();
    await expect(mobileAccount.getByText("存在待收款", { exact: true })).toHaveCount(0);
    observations.sharingFirstAccountTop = (await mobileAccount.boundingBox())?.y;
    await expect(mobileAccount.getByRole("button", { name: /^账号资料 ·/ })).toBeVisible();
    observations.sharingManageInitiallyVisible = await mobileAccount.getByRole("button", { name: /^账号资料 ·/ }).isVisible();
    expect(observations.sharingManageInitiallyVisible).toBe(true);
    await expect(mobileAccount.getByRole("button", { name: "验证码链接", exact: true })).toHaveCount(0);
    await expectNoHorizontalOverflow(page, "sharing first screen");
    await shot("03-sharing-first-screen");
    await expect(page.getByRole("searchbox")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "添加车友" })).toHaveCount(1);
    await page.getByRole("searchbox").click();
    const sharingSearch = page.getByRole("searchbox");
    await sharingSearch.fill("10");
    await expect(page.getByTestId("sharing-mobile-account")).toHaveCount(1);
    await page.getByRole("combobox", { name: /平台筛选/ }).click();
    await page.getByRole("option", { name: "服务器", exact: true }).click();
    const available = page.getByRole("button", { name: "有空位", exact: true });
    await available.click();
    await expect(available).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("combobox", { name: "账号状态" }).click();
    await expect(page.getByRole("option", { name: "有空位", exact: true })).toHaveCount(0);
    await page.getByRole("option", { name: "活跃", exact: true }).click();
    await expect(available).toHaveAttribute("aria-pressed", "true");
    await expect(mobileAccount).toBeVisible();
    await shot("04-sharing-filters");
    await shot("05-sharing-filter-collapsed");
    await expect(mobileAccount.getByRole("button", { name: "展开全部信息", exact: true })).toHaveCount(0);
    await shot("06-sharing-account-actions");
    await page.getByRole("button", { name: "添加车友" }).click();
    const picker = page.getByRole("dialog", { name: "添加车友" });
    const nextStep = picker.getByRole("button", { name: "下一步" });
    await expect(nextStep).toBeDisabled();
    await picker.getByRole("button", { name: /服务器/ }).click();
    await nextStep.click();
    await expect(picker.getByRole("button", { name: /车位 #1/ })).toBeDisabled();
    await picker.getByRole("button", { name: /车位 #2/ }).click();
    const tenantEditor = page.getByRole("dialog", { name: /添加成员.*#2/ });
    await expect(tenantEditor).toBeVisible();
    await tenantEditor.locator("form").getByRole("button", { name: "取消", exact: true }).click();
    await expect(picker.getByRole("button", { name: /车位 #2/ })).toBeVisible();
    await picker.locator("[data-dialog-close]").click();
    await mobileAccount.getByRole("button", { name: /^账号资料 ·/ }).click();
    const accountPanel = page.getByRole("dialog", { name: "管理车友", exact: true });
    const panelBounds = await accountPanel.boundingBox();
    expect(panelBounds).not.toBeNull();
    expect(panelBounds!.x).toBeGreaterThanOrEqual(15);
    expect(panelBounds!.width).toBeLessThanOrEqual(358);
    expect(panelBounds!.height).toBeLessThanOrEqual(812);
    const seats = page.getByTestId("sharing-seat-mobile-list");
    await expect(seats).toBeVisible();
    await expect(accountPanel.getByRole("button", { name: "增加车位" })).toHaveCount(0);
    await expect(accountPanel.getByRole("button", { name: "验证码链接" })).toHaveCount(0);
    const vacantRow = seats.locator("article").filter({ hasText: "空闲" }).first();
    await expect(vacantRow).toBeVisible();
    const occupiedRow = seats.locator("article").filter({ hasText: "使用中" }).first();
    await expect(occupiedRow).toBeVisible();
    const originalSize = page.viewportSize()!;
    await accountPanel.getByRole("button", { name: "取消", exact: true }).click();
    await mobileAccount.getByRole("button", { name: "快捷操作" }).click();
    await page.getByRole("menuitem", { name: "辅助验证" }).click();
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 820 });
      const selected = page.getByRole("dialog", { name: "辅助验证" }).locator('[data-link-seat]:visible').first();
      await expect(selected).toBeVisible();
      await selected.evaluate(element => element.scrollIntoView({ block: "nearest", behavior: "instant" }));
      await expect(selected).toBeInViewport();
      expect(await selected.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: `artifacts/mobile-list-audit/links-${width}.png`, scale: "css" });
    }
    await page.setViewportSize(originalSize);
    await page.getByRole("dialog", { name: "辅助验证" }).getByRole("button", { name: "车位", exact: true }).click();
    expect(Math.abs((await vacantRow.boundingBox())!.height - (await occupiedRow.boundingBox())!.height)).toBeLessThanOrEqual(8);
    await vacantRow.getByRole("button", { name: "添加成员", exact: true }).click();
    const vacantEditor = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: /添加成员.*#2/ }) });
    await expect(vacantEditor).toBeVisible();
    await checkEditorLayout(vacantEditor, "new-seat");
    await vacantEditor.locator("#sharing-seat-member").fill("Mobile Member");
    await vacantEditor.locator("#sharing-seat-contact").fill("mobile-contact");
    await vacantEditor.locator("#sharing-seat-price").fill("18");
    await expect(vacantEditor.locator("#sharing-seat-status")).toHaveCount(0);
    await expect(vacantEditor.locator("#sharing-seat-start")).toHaveText(/\d{4}/);
    await expect(vacantEditor.locator("#sharing-seat-dates-error")).toBeHidden();
    const charge = vacantEditor.locator("#sharing-seat-price");
    await charge.fill("1e2");
    await vacantEditor.locator("button[type=submit]").click();
    await expect(charge).toBeFocused();
    await expect(charge).toHaveAttribute("aria-invalid", "true");
    await charge.fill("18");
    await expect(charge).not.toHaveAttribute("aria-invalid", "true");
    const received = vacantEditor.locator("#sharing-seat-received");
    await received.fill("7");
    await expect(vacantEditor.getByText("部分已收", { exact: true })).toBeVisible();
    await vacantEditor.getByRole("button", { name: "未收款", exact: true }).click();
    await expect(received).toHaveValue("");
    await vacantEditor.getByRole("button", { name: "全部到账", exact: true }).click();
    await expect(received).toHaveValue("18");
    await vacantEditor.getByRole("button", { name: "未收款", exact: true }).click();
    await vacantEditor.getByRole("checkbox", { name: /记住本车收费标准/ }).check();
    await vacantEditor.locator("button[type=submit]").click();
    await expect(vacantEditor).toBeHidden({ timeout: 10000 });
    const registered = seats.locator("article").filter({ hasText: "Mobile Member" });
    await expect(registered).toBeVisible();
    await vacantRow.getByRole("button", { name: "添加成员", exact: true }).click();
    const nextEditor = page.getByRole("dialog", { name: /添加成员/ });
    await expect(nextEditor.locator("#sharing-seat-price")).toHaveValue("18");
    await expect(nextEditor.locator("#sharing-seat-received")).toHaveValue("");
    await nextEditor.locator("form").getByRole("button", { name: "取消", exact: true }).click();
    await registered.getByRole("button", { name: "管理车位", exact: true }).click();
    const registeredEditor = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: /编辑成员.*#2/ }) });
    await expect(registeredEditor.locator("#sharing-seat-contact")).toHaveValue("mobile-contact");
    await expect(registeredEditor.locator("#sharing-seat-price")).toHaveValue("18");
    await checkEditorLayout(registeredEditor, "edit-seat");
    await registeredEditor.getByRole("button", { name: "全部到账", exact: true }).click();
    await registeredEditor.getByRole("button", { name: "登记收款", exact: true }).click();
    await expect(registered.getByText("已收", { exact: true })).toHaveCount(1);
    await registeredEditor.locator("form").getByRole("button", { name: "取消", exact: true }).click();
    const mobileActions = seats.getByTestId("sharing-seat-mobile-actions").first();
    await expect(mobileActions.getByRole("button")).toHaveCount(3);
    const actionBounds = await mobileActions.getByRole("button").evaluateAll((buttons) => buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      return { top: rect.top, height: rect.height, width: rect.width };
    }));
    expect(new Set(actionBounds.map((bounds) => bounds.top)).size).toBeLessThanOrEqual(2);
    for (const bounds of actionBounds) {
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.width).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByTestId("sharing-financial-details")).toHaveCount(0);
    const credentials = page.getByTestId("sharing-account-credentials");
    await expect(credentials.getByRole("button", { name: "复制账号", exact: true })).toBeVisible();
    await seats.locator("article").first().scrollIntoViewIfNeeded();
    await shot("07-sharing-members");
    await seats.getByRole("button", { name: /续费/ }).first().click();
    const seatRenewal = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: /续费.*#1/ }) });
    await expect(seatRenewal).toBeVisible();
    observations.memberRenewalInputCount = await seatRenewal.locator("input, textarea, [role=combobox]").count();
    observations.memberRenewalDefaultPayment = await seatRenewal.locator("#sharing-seat-received").inputValue();
    await expectNoHorizontalOverflow(page, "member renewal form");
    await shot("08-sharing-member-renewal");
    // Diagnose the reported 15 CNY / paid round-trip against the real local backend.
    await seatRenewal.getByRole("button", { name: "月付", exact: true }).click();
    await seatRenewal.locator("#sharing-seat-price").fill("15");
    await seatRenewal.getByRole("button", { name: "季付", exact: true }).click();
    await expect(seatRenewal.locator("#sharing-seat-price")).toHaveValue("15");
    await seatRenewal.getByRole("button", { name: "月付", exact: true }).click();
    await expect(seatRenewal.locator("#sharing-seat-price")).toHaveValue("15");
    await seatRenewal.getByLabel("实际到账金额").fill("15");
    const savedResponse = page.waitForResponse((response) => response.url().includes(`/sharing/seats/${seat.id}`) && response.request().method() === "PUT");
    await seatRenewal.getByRole("button", { name: "确认续费", exact: true }).click();
    const saved = await savedResponse;
    expect(saved.ok()).toBe(true);
    const submitted = saved.request().postDataJSON();
    expect(submitted.billingAmount).toBe("15");
    expect(submitted.receivedAmount).toBe("15");
    const persisted = await productApiFetch(page, `/api/app/sharing/accounts/${account.id}`);
    const persistedSeat = (persisted.json as { data: { seats: { id: string; currentReceivable: { amount: string; status: string } }[] } }).data.seats.find((row) => row.id === seat.id)!;
    expect(persistedSeat.currentReceivable.amount).toBe("15");
    expect(persistedSeat.currentReceivable.status).toBe("paid");
    expect((persisted.json as { data: { account: { outstandingAmountByCurrency: Record<string, string> } } }).data.account.outstandingAmountByCurrency).toEqual({});
    await seats.getByRole("button", { name: /管理车位/ }).first().click();
    const editSeat = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: /编辑成员.*#1/ }) });
    await expect(editSeat.locator("#sharing-seat-price")).toHaveValue("15");
    await expect(editSeat.locator("#sharing-seat-payment")).toHaveText("已收");
    await expect(editSeat.locator("#sharing-seat-price")).toBeDisabled();
    await expect(editSeat.locator("#sharing-seat-payment")).toBeDisabled();
    await editSeat.getByRole("button", { name: "更正金额" }).click();
    const fix = page.getByRole("dialog", { name: "更正金额", exact: true });
    await fix.locator("#ledger-amount").fill("12");
    await expect(fix.getByRole("button", { name: "确认登记" })).toBeDisabled();
    await fix.getByRole("checkbox").check();
    await fix.getByRole("button", { name: "确认登记" }).click();
    await expect(editSeat.locator("#sharing-seat-price")).toHaveValue("12");
    await expect(editSeat.locator("#sharing-seat-payment")).toHaveText("已收");
    await editSeat.locator("form").getByRole("button", { name: "取消", exact: true }).click();
    await seats.getByRole("button", { name: /续费/ }).first().click();
    // A new renewal intentionally starts a new pending period; capture it separately.
    await expect(seatRenewal.getByLabel("实际到账金额")).toHaveValue("");
    await expect(seatRenewal.getByText("待收", { exact: true })).toBeVisible();
    await seatRenewal.locator("form").getByRole("button", { name: "取消", exact: true }).click();
    await page.setViewportSize({ width: 320, height: 740 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => { document.documentElement.style.fontSize = "20px"; });
    await expectNoHorizontalOverflow(page, "large text small phone seat cards");
    await seats.getByRole("button", { name: "切换车位", exact: true }).first().click();
    const moveDialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "同平台换车位", exact: true }) });
    await expect(moveDialog).toBeVisible();
    await page.setViewportSize({ width: 320, height: 440 });
    await expect(moveDialog.getByRole("heading", { name: "同平台换车位", exact: true })).toBeInViewport();
    await expect(moveDialog.getByRole("button", { name: "取消", exact: true }).first()).toBeInViewport();
    await expect(moveDialog.getByRole("button", { name: "确认换位", exact: true })).toBeInViewport();
    await expectNoHorizontalOverflow(page, "move dialog in reduced phone viewport");
    await expect.poll(async () => moveDialog.getByRole("button", { name: "取消", exact: true }).first().evaluate((button) => {
      const bounds = button.getBoundingClientRect();
      const hit = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
      return hit === button || button.contains(hit);
    })).toBe(true);

    const moveScroll = moveDialog.getByTestId("sharing-move-scroll");
    await expect.poll(async () => moveScroll.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    await shot("08-move-small-height-large-text");

    await moveDialog.getByRole("button", { name: "取消", exact: true }).first().click();
    await page.setViewportSize({ width: 320, height: 740 });
    await page.evaluate(() => { document.documentElement.style.removeProperty("font-size"); });
    await page.goto("/sharing");
    await page.setViewportSize({ width: 320, height: 740 });
    await expect(page.getByRole("searchbox")).toBeVisible();
    await expectNoHorizontalOverflow(page, "small phone sharing");
    await shot("09-sharing-small-phone");
    await page.getByRole("button", { name: "列表视图" }).click();
    const listSeatCells = page.getByTestId("sharing-seat-segments").first().locator("[data-state]");
    await expect(listSeatCells).toHaveCount(5);
    const largeAccount = page.getByTestId("sharing-mobile-account").filter({ hasText: "audit1@example.test" });
    await expect(largeAccount.locator("[data-state][data-occupied]")).toHaveCount(7);
    await expect(largeAccount.getByRole("button", { name: "+5" })).toBeVisible();
    const positions = await listSeatCells.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()));
    expect(positions.every(rect => rect.top === positions[0]!.top)).toBe(true);
    expect(positions[4]!.left).toBeGreaterThan(positions[0]!.left);
    await expectNoHorizontalOverflow(page, "small phone sharing list");
    await shot("sharing-list-320");
    await page.getByRole("button", { name: "网格视图" }).click();
    await expect(listSeatCells.first()).toHaveAccessibleName(/车位 1/);
    await mobileAccount.getByRole("button", { name: "快捷操作" }).click();
    await expect(page.getByRole("menuitem", { name: "切换车位" })).toBeVisible();
    await shot("sharing-gear-320");
    await page.keyboard.press("Escape");
    await mobileAccount.getByRole("button", { name: "编辑家庭共享" }).click();
    await expect(page.getByRole("heading", { name: "编辑家庭共享" })).toBeVisible();
    await page.goto("/sharing");
    await largeAccount.getByRole("button", { name: "+5" }).click();
    await expect(accountPanel).toBeVisible();
    await page.goto("/sharing");
    for (const item of ["管理车位", "历史账单与收款", "切换车位"]) {
      await mobileAccount.getByRole("button", { name: "快捷操作" }).click();
      await page.getByRole("menuitem", { name: item }).click();
      await expect(page.getByRole("heading", { name: item === "管理车位" ? "管理车友" : item, exact: true })).toBeVisible();
      if (item === "切换车位") {
        await page.getByRole("dialog", { name: "切换车位", exact: true }).getByRole("button", { name: /车位/ }).first().click();
        await expect(moveDialog).toBeVisible();
        await moveDialog.locator("[data-dialog-close]").click();
        await expect(page.getByRole("dialog", { name: "切换车位", exact: true })).toBeVisible();
      }
      await page.getByRole("dialog").locator("[data-dialog-close]").click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await listSeatCells.nth(2).click();
    await expect(page.getByRole("heading", { name: /#3/ }).last()).toBeVisible();
      await page.getByRole("dialog").locator("[data-dialog-close]").click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.evaluate(() => { document.documentElement.classList.add("dark"); });
    await expectNoHorizontalOverflow(page, "small phone sharing dark");
    await shot("10-sharing-small-phone-dark");
    await page.getByTestId("app-header-actions").getByTestId("account-menu-trigger").click();
    await page.getByRole("menuitem", { name: "切换主题", exact: true }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    for (const path of ["/subscriptions", "/sharing"]) {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(path);
      await expect(page.getByRole("searchbox")).toBeVisible();
      await expect(page.getByRole("combobox", { name: /平台筛选/ })).toBeVisible();
      await expectNoHorizontalOverflow(page, `375px light ${path}`);
      await shot(`11-${path.slice(1)}-light`);
      await page.setViewportSize({ width: 740, height: 375 });
      await expect(page.getByRole("searchbox")).toBeVisible();
      await expectNoHorizontalOverflow(page, `landscape ${path}`);
      await shot(`12-${path.slice(1)}-landscape`);
    }
    await page.goto("/sharing");
    for (const width of [1280, 1470, 1536, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect(page.locator(".workspace-summary")).toHaveCount(0);
      await expect(page.getByTestId("desktop-sharing-toolbar")).toBeVisible();
      await expect.poll(() => page.evaluate(() => {
        const main = document.querySelector(".sharing-main")!;
        const actions = document.querySelector('[data-testid="sharing-actions"]')!;
        const limit = matchMedia("(min-width: 96rem)").matches ? 1504 : 1216;
        return actions.getBoundingClientRect().width - Math.min(main.getBoundingClientRect().width - 64, limit);
      })).toBeCloseTo(0, 0);
      const actions = await page.getByTestId("sharing-actions").boundingBox();
      const main = await page.locator(".sharing-main").boundingBox();
      expect(Math.abs(actions!.x - main!.x - (main!.width - actions!.width) / 2)).toBeLessThan(1);
      await page.getByRole("button", { name: "列表视图" }).click();
      await expect(page.getByRole("button", { name: "列表视图" })).toHaveAttribute("aria-pressed", "true");
      expect(await page.locator(".sharing-list").boundingBox()).toMatchObject({ x: actions!.x, width: actions!.width });
      await expectNoHorizontalOverflow(page, `sharing list ${width}`);
      await shot(`sharing-list-${width}`);
      await page.getByRole("button", { name: "网格视图" }).click();
      await expect(page.getByRole("combobox", { name: "账号状态", exact: true })).toBeVisible();
      await expect(mobileAccount.getByRole("button", { name: /^账号资料 ·/ })).toBeVisible();
      const seatRows = await page.getByTestId("sharing-card-seats").evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().top));
      expect(Math.abs(seatRows[0]! - seatRows[1]!)).toBeLessThanOrEqual(1);
      await expectNoHorizontalOverflow(page, `desktop sharing ${width}`);
      await shot(`13-sharing-desktop-${width}`);
      if (width === 1536) {
        const scrollTop = await page.evaluate(() => document.getElementById("root")!.scrollTop);
        await mobileAccount.getByRole("button", { name: /^账号资料 ·/ }).click();
        await expect(accountPanel).toBeVisible();
        const panelBox = (await accountPanel.boundingBox())!;
        expect(panelBox.x).toBeGreaterThan(0);
        expect(Math.round(panelBox.x + panelBox.width / 2)).toBe(width / 2);
        expect(panelBox.y).toBeGreaterThanOrEqual(15);
        expect(panelBox.height).toBeLessThanOrEqual(968);
        await shot("13-sharing-desktop-members-panel");
        await accountPanel.getByRole("button", { name: "取消", exact: true }).click();
        await expect(accountPanel).toBeHidden();
        expect(await page.evaluate(() => document.getElementById("root")!.scrollTop)).toBe(scrollTop);
      }
    }
    await expect(page.getByRole("searchbox")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "添加车友" })).toHaveCount(1);
    await page.getByRole("searchbox").click();
    await page.getByRole("searchbox").fill("audit0@example.test");
    await expect(mobileAccount).toBeVisible();
    await page.getByRole("combobox", { name: "账号状态" }).click();
    await page.getByRole("option", { name: "存在待收款", exact: true }).click();
    await expect(page.getByText("没有找到匹配的共享账号", { exact: true })).toBeVisible();
    await shot("14-paid-account-excluded-from-outstanding-filter");
    await writeFile(`${output}/observations.json`, JSON.stringify(observations, null, 2));
  } finally {
    await page.goto("/subscriptions");
    await deleteProductSubscriptionsByName(page, names);
  }
});
