import { expect, test } from "./support/test";
import { createProductSubscriptionSeed, deleteProductSubscriptionsByName, productApiFetch } from "./support/product-api";
import { expectNoHorizontalOverflow } from "./support/layout";

test("historical bills retain debt until explicit payments or audited voids", async ({ page }, testInfo) => {
  const name = `Ledger Workflow ${testInfo.project.name}`;
  await page.goto("/sharing");
  try {
    await createProductSubscriptionSeed(page, { name, price: "10", currency: "CNY", startDate: "2098-01-01", nextBillingDate: "2099-01-01", familySharing: { enabled: true, loginAccount: `ledger-${testInfo.project.name}@example.test`, capacity: 2 }, familyVerification: { mode: "none" } });
    const listed = await productApiFetch(page, "/api/app/sharing/accounts");
    const account = (listed.json as { data: { accounts: { id: string; loginAccount: string }[] } }).data.accounts.find((row) => row.loginAccount === `ledger-${testInfo.project.name}@example.test`)!;
    const detail = await productApiFetch(page, `/api/app/sharing/accounts/${account.id}`);
    const seats = (detail.json as { data: { seats: { id: string }[] } }).data.seats;
    const seat = seats[0]!;
    const update = async (start: string, end: string, amount: string, status: "pending" | "paid") => {
      const result = await productApiFetch(page, `/api/app/sharing/seats/${seat.id}`, { method: "PUT", body: { memberName: "Ledger Member", contact: "", contactType: "", billingAmount: amount, monthlyPrice: amount, currency: "CNY", billingMonths: 1, startDate: start, expiresAt: end, status: "active", paymentStatus: status, notes: "" } });
      expect(result.ok, result.body).toBe(true);
    };
    await update("2098-11-01", "2098-12-01", "100", "pending");
    await update("2098-11-01", "2099-01-01", "45", "paid");
    await update("2098-12-01", "2099-02-01", "15", "pending");
    const getBills = async () => {
      const result = await productApiFetch(page, `/api/app/sharing/accounts/${account.id}/ledger`);
      expect(result.ok, result.body).toBe(true);
      return (result.json as { data: { bills: { id: string; amount: string; status: string; paidAmount: string; remainingAmount: string; events: unknown[] }[] } }).data.bills;
    };
    const bills = await getBills();
    const debt = bills.find((bill) => bill.amount === "100")!;
    const duplicate = bills.find((bill) => bill.amount === "15")!;
    const replacement = bills.find((bill) => bill.amount === "45")!;
    expect(debt.remainingAmount).toBe("100");
    await page.reload();
    await page.getByTestId("sharing-mobile-account").filter({ hasText: name }).getByRole("button", { name: new RegExp(name) }).click();
    const sharing = page.getByRole("dialog", { name: "管理车友", exact: true });
    await expect(sharing.getByRole("tab")).toHaveCount(0);
    await expect(sharing.locator("details")).toHaveCount(0);
    await expect(sharing.getByRole("button", { name: /复制全部/ })).toBeVisible();
    await sharing.screenshot({ path: testInfo.outputPath("family-only.png") });
    await page.getByRole("button", { name: "历史账单与收款" }).click();
    const ledger = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: /^(历史账单与收款|登记收款|登记退款|作废账单)$/ }) });
    await expect(ledger).toBeVisible();
    await expectNoHorizontalOverflow(page, "historical bill dialog");
    const row = (id: string) => ledger.locator("article").filter({ hasText: id });
    await row(debt.id).getByRole("button", { name: "登记收款" }).click();
    await ledger.getByLabel("操作原因或凭据备注").fill("Verified transfer reference 123");
    await ledger.getByRole("button", { name: "确认登记", exact: true }).click();
    await expect(ledger.locator("article").filter({ hasText: debt.id }).getByText("已收", { exact: true })).toBeVisible();
    await row(debt.id).getByText("更多", { exact: true }).click();
    await expect(row(debt.id).getByText(/不能作废/)).toBeVisible();
    await row(debt.id).getByRole("button", { name: "登记退款" }).click();
    await ledger.getByLabel("登记退款 · CNY").fill("10");
    await ledger.getByLabel("操作原因或凭据备注").fill("Returned ten yuan by bank transfer");
    await ledger.getByRole("button", { name: "确认登记", exact: true }).click();
    await expect(ledger.locator("article").filter({ hasText: debt.id }).getByText("部分已收", { exact: true })).toBeVisible();
    expect((await getBills()).find((bill) => bill.id === debt.id)!.remainingAmount).toBe("10");
    await row(duplicate.id).getByText("更多", { exact: true }).click();
    await row(duplicate.id).getByRole("button", { name: "作废账单" }).click();
    await ledger.getByText("替代账单 ID（可选）", { exact: true }).first().click();
    await ledger.getByLabel("替代账单 ID（可选）").fill(replacement.id);
    await ledger.getByLabel("操作原因或凭据备注").fill("Duplicate period corrected after review");
    await ledger.getByRole("button", { name: "确认登记", exact: true }).click();
    await expect(ledger.locator("article").filter({ hasText: duplicate.id }).getByText("已作废", { exact: true })).toBeVisible();
    const saved = (await getBills()).find((bill) => bill.id === duplicate.id)!;
    expect(saved.paidAmount).toBe("0");
    expect(saved.events.length).toBe(2);
    await page.screenshot({ path: testInfo.outputPath("historical-ledger.png"), fullPage: false });
    // Move a fully paid membership, then reuse its old physical seat for a new
    // person in the same period. Money and member snapshots must stay distinct.
    await update("2099-02-01", "2099-03-01", "30", "paid");
    const paidBill = (await getBills()).find((bill) => bill.amount === "30")!;
    const beforeMove = await productApiFetch(page, `/api/app/sharing/accounts/${account.id}`);
    const currentSeats = (beforeMove.json as { data: { seats: { id: string; version: string }[] } }).data.seats;
    const moveBody = { targetSeatId: seats[1]!.id, expectedSourceVersion: currentSeats.find((row) => row.id === seat.id)!.version, expectedTargetVersion: currentSeats.find((row) => row.id === seats[1]!.id)!.version };
    const moved = await productApiFetch(page, `/api/app/sharing/seats/${seat.id}/move`, { method: "POST", body: moveBody });
    expect(moved.ok, moved.body).toBe(true);
    const movedSeat = (moved.json as { data: { seats: { id: string; currentReceivable: { id: string; status: string } | null }[] } }).data.seats.find((row) => row.id === seats[1]!.id)!;
    expect(movedSeat.currentReceivable?.id).toBe(paidBill.id);
    expect(movedSeat.currentReceivable?.status).toBe("paid");
    const reassigned = await productApiFetch(page, `/api/app/sharing/seats/${seat.id}`, { method: "PUT", body: { memberName: "New Member", contact: "new-member", contactType: "wechat", billingAmount: "30", monthlyPrice: "30", currency: "CNY", billingMonths: 1, startDate: "2099-02-01", expiresAt: "2099-03-01", status: "active", paymentStatus: "pending", notes: "" } });
    expect(reassigned.ok, reassigned.body).toBe(true);
    const newSeat = (reassigned.json as { data: { seats: { id: string; currentReceivable: { id: string; status: string } | null }[] } }).data.seats.find((row) => row.id === seat.id)!;
    expect(newSeat.currentReceivable?.status).toBe("pending");
    expect(newSeat.currentReceivable?.id).not.toBe(paidBill.id);
    await page.reload();
    await page.getByTestId("sharing-mobile-account").filter({ hasText: name }).getByRole("button", { name: new RegExp(name) }).click();
    await page.getByRole("button", { name: "历史账单与收款" }).click();
    const reopened = page.getByRole("dialog", { name: "历史账单与收款", exact: true });
    await expect(reopened.locator("article").filter({ hasText: paidBill.id }).getByText("Ledger Member", { exact: true })).toBeVisible();
    await expect(reopened.locator("article").filter({ hasText: newSeat.currentReceivable!.id }).getByText("New Member · new-member", { exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page, "membership history after reassignment");

  } finally {
    await page.goto("/subscriptions");
    await deleteProductSubscriptionsByName(page, [name]);
  }
});
