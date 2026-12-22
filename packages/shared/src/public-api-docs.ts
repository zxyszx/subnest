import { z, type ZodType } from "zod";
import { apiErrorResponseSchema } from "./schemas/errors";
import {
  publicApiSharingSummaryResponseSchema,
  publicApiSharingSeatsDueResponseSchema,
  publicApiSharingReceivablesResponseSchema,
  publicApiSharingReceivablesQuerySchema,
  publicApiDueQuerySchema,
  publicApiDueResponseSchema,
  publicApiMeResponseSchema,
  publicApiStatusResponseSchema,
  publicApiSubscriptionResponseSchema,
  publicApiSubscriptionsListResponseSchema,
  publicApiSubscriptionsQuerySchema,
} from "./schemas/public-api";

export type PublicApiParameterLocation = "path" | "query";
export type PublicApiMethod = "get";

export interface PublicApiParameterDoc {
  name: string;
  in: PublicApiParameterLocation;
  required: boolean;
  description: string;
  schemaName: keyof typeof publicApiDocumentationSchemas;
  schemaProperty?: string;
  example?: unknown;
}

export interface PublicApiEndpointDoc {
  method: PublicApiMethod;
  path: string;
  operationId: string;
  summary: string;
  description: string;
  responseSchemaName: keyof typeof publicApiDocumentationSchemas;
  parameters?: readonly PublicApiParameterDoc[];
  exampleUrl: string;
  successExample: unknown;
  errorStatuses: readonly number[];
}

export const publicApiSubscriptionIdParamSchema = z.string().trim().min(1).max(120)
  .describe("Renewlet subscription id returned by the subscriptions list endpoint.");

// schema 名称会进入 OpenAPI component `$ref`，新增或重命名时必须同步生成物和外部客户端契约。
export const publicApiDocumentationSchemas = {
  PublicApiErrorResponse: apiErrorResponseSchema,
  PublicApiSubscriptionIdParam: publicApiSubscriptionIdParamSchema,
  PublicApiSubscriptionsQuery: publicApiSubscriptionsQuerySchema,
  PublicApiDueQuery: publicApiDueQuerySchema,
  PublicApiMeResponse: publicApiMeResponseSchema,
  PublicApiSubscriptionsListResponse: publicApiSubscriptionsListResponseSchema,
  PublicApiSubscriptionResponse: publicApiSubscriptionResponseSchema,
  PublicApiStatusResponse: publicApiStatusResponseSchema,
  PublicApiSharingSummaryResponse: publicApiSharingSummaryResponseSchema,
  PublicApiSharingSeatsDueResponse: publicApiSharingSeatsDueResponseSchema,
  PublicApiSharingReceivablesResponse: publicApiSharingReceivablesResponseSchema,
  PublicApiSharingReceivablesQuery: publicApiSharingReceivablesQuerySchema,
  PublicApiDueResponse: publicApiDueResponseSchema,
} as const satisfies Record<string, ZodType>;

const sampleSubscription = {
  id: "sub_01HZY7YQ7EXAMPLE",
  name: "GitHub",
  price: "12",
  currency: "USD",
  billingCycle: "monthly",
  category: "developer_tools",
  status: "active",
  pinned: false,
  publicHidden: false,
  startDate: "2026-01-01",
  nextBillingDate: "2026-09-01",
  autoRenew: false,
  autoCalculateNextBillingDate: true,
  tags: ["dev"],
  reminderDays: 3,
  repeatReminderEnabled: false,
  repeatReminderInterval: "1h",
  repeatReminderWindow: "72h",
  extra: {},
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
};

// 这里是 Public API 文档的路由级事实源；字段结构仍由 shared Zod schema 生成，动态用户配置只保留 string 形状。
export const publicApiEndpointDocs = [
  {
    method: "get",
    path: "/api/public/v1/me",
    operationId: "getPublicApiMe",
    summary: "Inspect the current Public API token",
    description: "Returns the read scope attached to the bearer token. It does not expose the token owner or token hash.",
    responseSchemaName: "PublicApiMeResponse",
    exampleUrl: "/api/public/v1/me",
    successExample: { ok: true, data: { scopes: ["read"] } },
    errorStatuses: [401],
  },
  {
    method: "get",
    path: "/api/public/v1/subscriptions",
    operationId: "listPublicApiSubscriptions",
    summary: "List subscriptions",
    description: "Returns an owner-scoped page of subscriptions ordered by Renewlet's Public API cursor contract.",
    responseSchemaName: "PublicApiSubscriptionsListResponse",
    parameters: [
      {
        name: "limit",
        in: "query",
        required: false,
        description: "Page size. The maximum is 100.",
        schemaName: "PublicApiSubscriptionsQuery",
        schemaProperty: "limit",
        example: 50,
      },
      {
        name: "cursor",
        in: "query",
        required: false,
        description: "Opaque cursor returned as `data.nextCursor` from the previous page.",
        schemaName: "PublicApiSubscriptionsQuery",
        schemaProperty: "cursor",
        example: "eyJjcmVhdGVkQXQiOiIyMDI2LTA4LTAxVDAwOjAwOjAwLjAwMFoiLCJpZCI6InN1YiJ9",
      },
    ],
    exampleUrl: "/api/public/v1/subscriptions?limit=50",
    successExample: {
      ok: true,
      data: {
        subscriptions: [sampleSubscription],
        nextCursor: null,
        total: 1,
      },
    },
    errorStatuses: [400, 401],
  },
  {
    method: "get",
    path: "/api/public/v1/subscriptions/{id}",
    operationId: "getPublicApiSubscription",
    summary: "Read one subscription",
    description: "Returns one owner-scoped subscription by id. Foreign or missing ids return the same not found shape.",
    responseSchemaName: "PublicApiSubscriptionResponse",
    parameters: [
      {
        name: "id",
        in: "path",
        required: true,
        description: "Subscription id from the list endpoint.",
        schemaName: "PublicApiSubscriptionIdParam",
        example: "sub_01HZY7YQ7EXAMPLE",
      },
    ],
    exampleUrl: "/api/public/v1/subscriptions/sub_01HZY7YQ7EXAMPLE",
    successExample: { ok: true, data: { subscription: sampleSubscription } },
    errorStatuses: [401, 404],
  },
  {
    method: "get",
    path: "/api/public/v1/status",
    operationId: "getPublicApiStatus",
    summary: "Read subscription status summary",
    description: "Returns total subscription count and counts by Renewlet status for the token owner.",
    responseSchemaName: "PublicApiStatusResponse",
    exampleUrl: "/api/public/v1/status",
    successExample: {
      ok: true,
      data: {
        generatedAt: "2026-08-05T00:00:00.000Z",
        total: 1,
        byStatus: { active: 1, trial: 0, expired: 0, paused: 0, cancelled: 0 },
      },
    },
    errorStatuses: [401],
  },
  {
    method: "get",
    path: "/api/public/v1/due",
    operationId: "listPublicApiDueItems",
    summary: "List upcoming due items",
    description: "Returns upcoming renewal, trial, or one-time expiry items within the requested day window.",
    responseSchemaName: "PublicApiDueResponse",
    parameters: [
      {
        name: "days",
        in: "query",
        required: false,
        description: "Look-ahead window in days. The default is 30 and the maximum is 366.",
        schemaName: "PublicApiDueQuery",
        schemaProperty: "days",
        example: 30,
      },
    ],
    exampleUrl: "/api/public/v1/due?days=30",
    successExample: {
      ok: true,
      data: {
        days: 30,
        generatedAt: "2026-08-05T00:00:00.000Z",
        items: [{ dueDate: "2026-09-01", dueType: "renewal", subscription: sampleSubscription }],
      },
    },
    errorStatuses: [400, 401],
  },
  {
    method: "get",
    path: "/api/public/v1/sharing/summary",
    operationId: "getPublicApiSharingSummary",
    summary: "Read sharing totals by currency",
    description: "Counts all accounts and seats. Costs include all accounts. Revenue uses active and paused seats in their paid period. Expiration counts include active and paused seats with an expiry date, from today through day 7 or 30 inclusive in the owner's time zone. Outstanding excludes void and waived bills. Currency maps contain decimal strings without conversion.",
    responseSchemaName: "PublicApiSharingSummaryResponse",
    exampleUrl: "/api/public/v1/sharing/summary",
    successExample: { ok: true, data: {
      generatedAt: "2026-08-05T00:00:00Z",
      accounts: { total: 1, active: 1, paused: 0, archived: 0, capacity: 1 },
      seats: { total: 1, active: 1, paused: 0, vacant: 0, archived: 0, expiring7Days: 0, expiring30Days: 1, expired: 0 },
      monthlyRevenueByCurrency: { CNY: "30" }, monthlyCostByCurrency: { USD: "5" },
      outstandingByCurrency: { CNY: "21" }, receivables: { pending: 0, partial: 1, overdue: 0 },
    } },
    errorStatuses: [401],
  },
  {
    method: "get",
    path: "/api/public/v1/sharing/seats/due",
    operationId: "listPublicApiSharingSeatsDue",
    summary: "List upcoming seat expirations",
    description: "Active and paused seats ordered by expiresAt, from today through today + days inclusive in the owner's time zone. Member names and free-text notes are visible to read tokens.",
    responseSchemaName: "PublicApiSharingSeatsDueResponse",
    parameters: [{ name: "days", in: "query", required: false, description: "Days ahead (1–366, default 30).",
      schemaName: "PublicApiDueQuery", schemaProperty: "days", example: 30 }],
    exampleUrl: "/api/public/v1/sharing/seats/due?days=30",
    successExample: { ok: true, data: { generatedAt: "2026-08-05T00:00:00Z", days: 30, items: [{
      seatId: "seat1", accountId: "account1", subscriptionId: "sub1", subscriptionName: "Video",
      accountName: "Video #1", seatNumber: 1, memberName: "Alex", monthlyPrice: "30", currency: "CNY",
      billingMonths: 1, startDate: "2026-08-01", expiresAt: "2026-09-01", status: "active", notes: "",
    }] } },
    errorStatuses: [400, 401],
  },
  {
    method: "get",
    path: "/api/public/v1/sharing/receivables",
    operationId: "listPublicApiSharingReceivables",
    summary: "List sharing receivables",
    description: "Ordered by dueDate. Outstanding is amount + feeAmount - paidAmount + refundAmount. Use the default filter for open bills.",
    responseSchemaName: "PublicApiSharingReceivablesResponse",
    parameters: [{ name: "status", in: "query", required: false,
      description: "Comma-separated stored statuses. Defaults to pending,partial,overdue. Also accepts paid,waived,void.",
      schemaName: "PublicApiSharingReceivablesQuery", schemaProperty: "status", example: "pending,partial,overdue" }],
    exampleUrl: "/api/public/v1/sharing/receivables?status=pending,partial,overdue",
    successExample: { ok: true, data: { generatedAt: "2026-08-05T00:00:00Z", items: [{
      id: "bill1", seatId: "seat1", accountId: "account1", subscriptionId: "sub1", subscriptionName: "Video",
      memberName: "Alex", periodStart: "2026-08-01", periodEnd: "2026-09-01", dueDate: "2026-08-10",
      amount: "30", paidAmount: "10", feeAmount: "1", refundAmount: "0", outstanding: "21", currency: "CNY", status: "partial",
    }] } },
    errorStatuses: [400, 401],
  },
] as const satisfies readonly PublicApiEndpointDoc[];
