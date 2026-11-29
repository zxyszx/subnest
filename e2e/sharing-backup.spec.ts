import { readFile } from "node:fs/promises";
import { expect, installE2EPageGuards, test } from "./support/test";
import { loginThroughProductUI } from "./support/auth";
import { createAdminManagedUser, createProductSubscriptionSeed, deleteProductSubscriptionsByName, productApiFetch } from "./support/product-api";

for (const includeSecrets of [false, true]) {
  test(`business ZIP restores sharing money and audit to a new owner (secrets=${includeSecrets})`, async ({ page, browser, baseURL }, testInfo) => {
    const suffix = `${testInfo.project.name}-${includeSecrets ? "secret" : "plain"}`;
    const name = `Sharing Backup ${suffix}`;
    const email = `restore-${suffix}@example.test`;
    await page.goto("/subscriptions");
    try {
      await createProductSubscriptionSeed(page, { name, price: "10", currency: "CNY", startDate: "2098-01-01", nextBillingDate: "2099-01-01", familySharing: { enabled: true, loginAccount: `${suffix}@example.test`, password: "backup-fixture-password", capacity: 1 }, familyVerification: { mode: "none" } });
      const listed = await productApiFetch(page, "/api/app/sharing/accounts");
      const source = (listed.json as { data: { accounts: { id: string; loginAccount: string }[] } }).data.accounts.find((row) => row.loginAccount === `${suffix}@example.test`)!;
      const detail = await productApiFetch(page, `/api/app/sharing/accounts/${source.id}`);
      const seat = (detail.json as { data: { seats: { id: string }[] } }).data.seats[0]!;
      const assigned = await productApiFetch(page, `/api/app/sharing/seats/${seat.id}`, { method: "PUT", body: { memberName: "Backup Member", contact: "contact-fixture", contactType: "wechat", monthlyPrice: "100", billingAmount: "100", currency: "CNY", billingMonths: 1, startDate: "2098-11-01", expiresAt: "2098-12-01", status: "active", paymentStatus: "pending", notes: "restoration fixture" } });
      expect(assigned.ok, assigned.body).toBe(true);
      type Bill = { id: string; version: string; paidAmount: string; refundAmount: string; remainingAmount: string; events: { restored?: boolean }[] };
      for (const [action, amount] of [["receive", "40"], ["refund", "10"]]) {
        const ledger = await productApiFetch(page, `/api/app/sharing/accounts/${source.id}/ledger`);
        const bill = (ledger.json as { data: { bills: Bill[] } }).data.bills[0]!;
        const changed = await productApiFetch(page, `/api/app/sharing/receivables/${bill.id}/commands`, { method: "POST", body: { requestId: crypto.randomUUID(), expectedVersion: bill.version, action, amount, reason: "Backup fixture reference", replacementId: "" } });
        expect(changed.ok, changed.body).toBe(true);
      }
      await page.reload();
      const mobile = testInfo.project.name === "mobile";
      await page.getByRole("button", { name: mobile ? "筛选" : "导出订阅", exact: true }).click();
      const downloaded = page.waitForEvent("download");
      await page.getByRole(mobile ? "button" : "menuitem", { name: includeSecrets ? "导出备份 ZIP（含通知密钥和共享密码）" : "导出备份 ZIP", exact: true }).click();
      const download = await downloaded;
      const path = await download.path();
      expect(path).not.toBeNull();
      const buffer = await readFile(path!);
      await createAdminManagedUser(page, { name: "Restore Target", email, password: "password123" });
      const context = await browser.newContext({ baseURL, locale: "zh-CN", timezoneId: "Asia/Shanghai", storageState: { cookies: [], origins: [] }, viewport: testInfo.project.use.viewport });
      const target = await context.newPage();
      const guards = await installE2EPageGuards(target);
      try {
        await loginThroughProductUI(target, email, "password123");
        await target.goto("/subscriptions");
        if (mobile) await target.getByRole("button", { name: "筛选", exact: true }).click();
        await target.getByRole("button", { name: "导入数据", exact: true }).click();
        const dialog = target.getByRole("dialog", { name: "导入数据", exact: true });
        const previewResponse = target.waitForResponse((response) => response.url().includes("/api/app/import/preview") && response.request().method() === "POST");
        await dialog.locator('input[type="file"]').setInputFiles({ name: download.suggestedFilename(), mimeType: "application/zip", buffer });
        const preview = await previewResponse;
        expect(preview.ok(), await preview.text()).toBe(true);
        await expect(dialog.getByRole("heading", { name: "预览结果" })).toBeVisible();
        await expect(dialog.getByText(/共享账号.*成员车位.*审计记录/)).toBeVisible();
        await expect(dialog.getByText(includeSecrets ? /此文件包含明文共享账号凭据/ : /此备份未包含共享密码/)).toBeVisible();
        const appliedResponse = target.waitForResponse((response) => response.url().includes("/api/app/import/apply") && response.request().method() === "POST");
        await dialog.getByRole("button", { name: "执行导入", exact: true }).click();
        const applied = await appliedResponse;
        expect(applied.ok(), await applied.text()).toBe(true);
        await expect(dialog).toBeHidden();
        const restoredList = await productApiFetch(target, "/api/app/sharing/accounts");
        const restored = (restoredList.json as { data: { accounts: { id: string; loginAccount: string; hasPassword: boolean; familySharingEnabled: boolean; verificationMode: string }[] } }).data.accounts.find((row) => row.loginAccount === `${suffix}@example.test`)!;
        expect(restored.id).not.toBe(source.id);
        expect(restored.familySharingEnabled).toBe(true);
        expect(restored.hasPassword).toBe(includeSecrets);
        expect(restored.verificationMode).toBe("none");
        const ledger = await productApiFetch(target, `/api/app/sharing/accounts/${restored.id}/ledger`);
        const bill = (ledger.json as { data: { bills: Bill[] } }).data.bills[0]!;
        expect(bill.paidAmount).toBe("40"); expect(bill.refundAmount).toBe("10"); expect(bill.remainingAmount).toBe("70");
        expect(bill.events).toHaveLength(3);
        expect(bill.events.every((event) => event.restored)).toBe(true);
        if (includeSecrets) {
          const credentials = await productApiFetch(target, `/api/app/sharing/accounts/${restored.id}/credentials`);
          expect((credentials.json as { data: { password: string } }).data.password).toBe("backup-fixture-password");
        }
      } finally {
        try { await guards.close(); } finally { await context.close(); }
      }
    } finally {
      await page.goto("/subscriptions");
      await deleteProductSubscriptionsByName(page, [name]);
    }
  });
}
