import { beforeEach, expect, it, vi } from "vitest";
import type { SharingAccount } from "@renewlet/shared/schemas/sharing";
import { sharingService } from "./sharing-service";
const mocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiFetch: mocks.apiFetch }));
beforeEach(() => { mocks.apiFetch.mockReset(); });
const accounts = Array.from({ length: 501 }, (_, i) => ({ id: `account-${i}` } as SharingAccount));
it("loads every page before returning accounts for totals and filtering", async () => {
 mocks.apiFetch.mockResolvedValueOnce({ accounts: accounts.slice(0, 500), total: 501, page: 1, perPage: 500 }).mockResolvedValueOnce({ accounts: accounts.slice(500), total: 501, page: 2, perPage: 500 });
 const controller = new AbortController();
 const result = await sharingService.list(controller.signal);
 expect(result.accounts).toEqual(accounts);
 expect(result.total).toBe(501);
 expect(mocks.apiFetch.mock.calls.map((call) => String(call[0]))).toEqual(["/api/app/sharing/accounts?page=1", "/api/app/sharing/accounts?page=2"]);
 expect(mocks.apiFetch.mock.calls[1]?.[2]).toEqual({ signal: controller.signal });
});
it("rejects a truncated page instead of displaying incomplete totals", async () => {
 mocks.apiFetch.mockResolvedValueOnce({ accounts: accounts.slice(0, 500), total: 501 }).mockResolvedValueOnce({ accounts: [], total: 501 });
 await expect(sharingService.list()).rejects.toThrow("SHARING_LIST_INCOMPLETE_RETRY");
});
it("rejects duplicate rows if concurrent changes shift pagination", async () => {
 mocks.apiFetch.mockResolvedValueOnce({ accounts: accounts.slice(0, 500), total: 501 }).mockResolvedValueOnce({ accounts: [accounts[0]], total: 501 });
 await expect(sharingService.list()).rejects.toThrow("SHARING_LIST_CHANGED_RETRY");
});
