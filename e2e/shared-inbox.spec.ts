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
