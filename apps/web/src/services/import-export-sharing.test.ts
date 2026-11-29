import { beforeEach, expect, it, vi } from "vitest";
import { importPayloadSchema, renewletExportV1Schema, type ImportPayload } from "@/lib/api/schemas/import-export";
import type { SharingBackup } from "@renewlet/shared/schemas/sharing-backup";
import { DEFAULT_CUSTOM_CONFIG } from "@/types/config";
import { DEFAULT_SETTINGS } from "@/types/subscription";
import { assertDateOnly } from "@/lib/time/date-only";
import { buildFromRenewletExport } from "@/modules/import-export/domain/wallos-import-mapping";
import oldExport from "@/modules/import-export/domain/fixtures/v0.3.22-renewlet-export-v1.json?raw";
import { importExportService } from "./import-export-service";

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiFetch: mocks.apiFetch }));
beforeEach(() => { mocks.apiFetch.mockReset(); });
it("carries a sharing ledger only in the final import batch without dropping references to earlier batches", async () => {
  const parsed = renewletExportV1Schema.parse(JSON.parse(oldExport) as unknown);
  const prepared = buildFromRenewletExport(parsed, { config: DEFAULT_CUSTOM_CONFIG, settings: DEFAULT_SETTINGS, today: assertDateOnly("2026-11-29") });
  const seed = prepared.payload.subscriptions[0]!;
  const sharing: SharingBackup = { version: 1, includesCredentials: false, records: {
    sharing_accounts: [{ id: "account-source", fields: { subscription: "source-0", name: "Test", accountNumber: 1, loginAccount: "test@example.test", capacity: 1, monthlyCost: "10", currency: "CNY", nextBillingDate: "2099-01-01", status: "active" } }],
    sharing_seats: [], sharing_receivables: [], sharing_expenses: [], sharing_ledger_events: [],
  } };
  const payload = importPayloadSchema.parse({ source: "renewlet", sharing, subscriptions: Array.from({ length: 201 }, (_, i) => ({ ...seed, extra: { ...seed.extra, import: { source: "renewlet", sourceId: `source-${i}`, confidence: "high" } } })) });
  const requests: ImportPayload[] = [];
  mocks.apiFetch.mockImplementation((_path: string, _schema: unknown, init: RequestInit) => {
    if (typeof init.body !== "string") throw new Error("Expected JSON request");
    const input = JSON.parse(init.body) as { payload: unknown; conflictMode: string };
    expect(input.conflictMode).toBe("skip");
    const chunk = importPayloadSchema.parse(input.payload);
    requests.push(chunk);
    return Promise.resolve({ summary: { total: chunk.subscriptions.length, creates: chunk.subscriptions.length, replaces: 0, skips: 0, errors: 0, warnings: 0 }, items: [], includesSettings: false, includesCustomConfig: false, includesExchangeRateSnapshots: false, exchangeRateSnapshotsCount: 0 });
  });
  const restored = await importExportService.applyChunked(payload, "replace");
  expect(requests).toHaveLength(2);
  expect(requests[0]!.subscriptions).toHaveLength(200);
  expect(requests[0]!.sharing).toBeUndefined();
  expect(requests[1]!.subscriptions).toHaveLength(1);
  expect(requests[1]!.sharing).toEqual(sharing);
  expect(restored.sharingSummary?.accounts).toBe(1);
  expect(restored.summary.creates).toBe(201);
});
