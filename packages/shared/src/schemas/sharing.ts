import { z } from "zod";
import { apiSuccessResponseSchema } from "./api";
import { dateInputSchema } from "./subscriptions";
import { moneyStringSchema } from "../money";
import { SUBSCRIPTION_STATUSES } from "../runtime";

export const SHARING_ACCOUNT_STATUSES = ["active", "paused", "archived"] as const;
export const SHARING_SEAT_STATUSES = ["vacant", "active", "paused", "archived"] as const;
export const SHARING_CONTACT_TYPES = ["wechat", "telegram", "ns", "xianyu", "email", "phone", "other"] as const;
export const SHARING_PAYMENT_STATUSES = ["pending", "paid"] as const;

export const sharingSubscriptionSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  platformName: z.string().min(1),
  logo: z.string().nullable(),
  status: z.enum(SUBSCRIPTION_STATUSES),
  billingCycle: z.string().optional(),
  oneTimeTermCount: z.number().nullable().optional(),
}).strict();

export const sharingAccountSchema = z.object({
  id: z.string().min(1),
  subscription: sharingSubscriptionSummarySchema,
  name: z.string().min(1),
  accountNumber: z.number().int().positive(),
  loginAccount: z.string().min(1),
  hasPassword: z.boolean(),
  additionalCredential: z.object({
    name: z.string().min(1).max(80),
    valueMask: z.string(),
  }).strict().nullable().default(null),
  familySharingEnabled: z.boolean().optional(),
  verificationMode: z.enum(["email", "totp", "none"]).optional(),
  mailboxId: z.string().optional(),
  folderIds: z.array(z.string()).optional(),
  verificationLink: z.url().nullable(),
  monthlyCost: moneyStringSchema,
  currency: z.string().regex(/^[A-Z]{3}$/),
  nextBillingDate: dateInputSchema,
  paymentMethod: z.string().nullable(),
  cardLast4: z.string().nullable(),
  capacity: z.number().int().min(1).max(100),
  occupiedSeats: z.number().int().nonnegative(),
  monthlyRevenue: moneyStringSchema,
  monthlyRevenueByCurrency: z.record(z.string().regex(/^[A-Z]{3}$/), moneyStringSchema),
  outstandingAmount: moneyStringSchema,
  outstandingAmountByCurrency: z.record(z.string().regex(/^[A-Z]{3}$/), moneyStringSchema).optional(),
  monthlyProfit: z.number().finite(),
  status: z.enum(SHARING_ACCOUNT_STATUSES),
  notes: z.string().nullable(),
  createdAt: z.string(),
}).strict();

export const sharingAccountsPayloadSchema = z.object({
  accounts: z.array(sharingAccountSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive().optional(),
  perPage: z.number().int().positive().optional(),
}).strict();

export const sharingAccountPayloadSchema = z.object({
  account: sharingAccountSchema,
}).strict();

export const sharingCredentialsPayloadSchema = z.object({
  password: z.string(),
  additionalCredential: z.object({
    name: z.string().min(1).max(80),
    value: z.string(),
  }).strict().nullable().default(null),
}).strict();

export const sharingReceivableSchema = z.object({
  id: z.string().min(1),
  periodStart: dateInputSchema,
  periodEnd: dateInputSchema,
  dueDate: dateInputSchema,
  amount: moneyStringSchema,
  paidAmount: moneyStringSchema,
  currency: z.string().regex(/^[A-Z]{3}$/),
  status: z.enum(["pending", "partial", "paid", "overdue", "waived", "void"]),
  paidAt: z.string().nullable(),
}).strict();

export const sharingSeatSchema = z.object({
  version: z.string().length(64).optional(),
  id: z.string().min(1),
  seatNumber: z.number().int().positive(),
  memberName: z.string().nullable(),
  contact: z.string().nullable(),
  contactType: z.enum(SHARING_CONTACT_TYPES).nullable(),
  monthlyPrice: moneyStringSchema.nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
  billingMonths: z.number().int().positive().nullable(),
  startDate: dateInputSchema.nullable(),
  joinedAt: dateInputSchema.optional(),
  joinDatePending: z.boolean().optional(),
  accessStart: dateInputSchema.optional(),
  expiresAt: dateInputSchema.nullable(),
  leaveAtExpiry: z.boolean().optional(),
  status: z.enum(SHARING_SEAT_STATUSES),
  notes: z.string().nullable(),
  currentReceivable: sharingReceivableSchema.nullable(),
}).strict();

export const sharingAccountTotalsSchema = z.object({
  contractedRevenueByCurrency: z.record(z.string(), moneyStringSchema).optional(),
  collectedRevenueByCurrency: z.record(z.string(), moneyStringSchema).optional(),
  monthlyRevenue: moneyStringSchema,
  contractedRevenue: moneyStringSchema,
  collectedRevenue: moneyStringSchema,
  outstandingAmount: moneyStringSchema,
  monthlyProfit: z.number().finite(),
}).strict();

export const sharingAccountDetailPayloadSchema = z.object({
  account: sharingAccountSchema,
  seats: z.array(sharingSeatSchema),
  totals: sharingAccountTotalsSchema,
}).strict();

export const sharingAccountsResponseSchema = apiSuccessResponseSchema(sharingAccountsPayloadSchema);
export const sharingAccountResponseSchema = apiSuccessResponseSchema(sharingAccountPayloadSchema);
export const sharingCredentialsResponseSchema = apiSuccessResponseSchema(sharingCredentialsPayloadSchema);
export const sharingTotpLinkSchema = z.object({
  id: z.string().min(1), seatId: z.string().max(128), path: z.string().regex(/^(?:|\/otp\/[A-Za-z0-9_-]{32,128})$/), expiresAt: z.iso.datetime().nullable(),
  valid: z.boolean(),
}).strict();
export const sharingTotpLinksResponseSchema = apiSuccessResponseSchema(z.object({ links: z.array(sharingTotpLinkSchema) }).strict());
export const sharingTotpLinkCommandSchema = z.object({ seatId: z.string().max(128).optional(), reset: z.boolean().optional() }).strict();
export type SharingTotpLink = z.infer<typeof sharingTotpLinkSchema>;
export const sharingAccountDetailResponseSchema = apiSuccessResponseSchema(sharingAccountDetailPayloadSchema);

export const sharingAccountCreateSchema = z.object({
  subscriptionId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  accountNumber: z.number().int().positive(),
  loginAccount: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(1024),
  verificationLink: z.union([z.literal(""), z.url()]),
  monthlyCost: moneyStringSchema,
  currency: z.string().regex(/^[A-Z]{3}$/),
  nextBillingDate: dateInputSchema,
  paymentMethod: z.string().max(80),
  cardLast4: z.string().max(32),
  capacity: z.number().int().min(1).max(100),
  status: z.enum(SHARING_ACCOUNT_STATUSES),
  notes: z.string().max(5000),
}).strict();

export const sharingAccountUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  accountNumber: z.number().int().positive(),
  loginAccount: z.string().trim().min(1).max(320),
  password: z.string().max(1024),
  verificationLink: z.union([z.literal(""), z.url()]),
  monthlyCost: moneyStringSchema,
  currency: z.string().regex(/^[A-Z]{3}$/),
  nextBillingDate: dateInputSchema,
  paymentMethod: z.string().max(80),
  cardLast4: z.string().max(32),
  status: z.enum(SHARING_ACCOUNT_STATUSES),
  notes: z.string().max(5000),
}).strict();

export const joinCorrectionSchema = z.object({
  correctJoinedAt: dateInputSchema,
  restoreAccess: z.literal(true).optional(),
  expectedVersion: z.string().length(64),
}).strict();
export type JoinCorrection = z.infer<typeof joinCorrectionSchema>;

export const sharingSeatUpdateSchema = z.object({
  expectedVersion: z.string().length(64).optional(),
  correctBill: z.string().min(1).optional(),
  memberName: z.string().trim().max(120),
  contact: z.string().trim().max(320),
  contactType: z.union([z.literal(""), z.enum(SHARING_CONTACT_TYPES)]),
  monthlyPrice: z.union([z.literal(""), moneyStringSchema]),
  // New clients send the exact amount for the whole selected period. Older clients
  // remain compatible and let the server derive it from monthlyPrice.
  billingAmount: z.union([z.literal(""), moneyStringSchema]).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  billingMonths: z.number().int().min(1).max(120),
  startDate: z.union([z.literal(""), dateInputSchema]),
  expiresAt: z.union([z.literal(""), dateInputSchema]),
  leaveAtExpiry: z.boolean().optional(),
  status: z.enum(SHARING_SEAT_STATUSES),
  paymentStatus: z.enum(SHARING_PAYMENT_STATUSES),
  renewal: z.boolean().optional(),
  receivedAmount: moneyStringSchema.optional(),
  existingBillVersion: z.string().length(64).optional(),
  receiptRequestId: z.string().min(16).max(128).optional(),
  notes: z.string().max(5000),
}).strict();

export const sharingSeatMoveSchema = z.object({
  targetSeatId: z.string().min(1),
  expectedSourceVersion: z.string().length(64),
  expectedTargetVersion: z.string().length(64),
}).strict();

export type SharingAccount = z.infer<typeof sharingAccountSchema>;
export type SharingAccountCreate = z.infer<typeof sharingAccountCreateSchema>;
export type SharingAccountUpdate = z.infer<typeof sharingAccountUpdateSchema>;
export type SharingAccountDetail = z.infer<typeof sharingAccountDetailPayloadSchema>;
export type SharingSeat = z.infer<typeof sharingSeatSchema>;
export type SharingSeatUpdate = z.infer<typeof sharingSeatUpdateSchema>;
export type SharingSeatMove = z.infer<typeof sharingSeatMoveSchema>;

export const sharingLedgerEventSchema = z.object({
  restored: z.boolean().optional(),
  id: z.string(), receivableId: z.string(), requestId: z.string(),
  action: z.enum(["receive", "refund", "fee", "void", "opening", "correct_amount", "correct_paid"]),
  amount: moneyStringSchema, reason: z.string(), replacementId: z.string(), createdAt: z.string(),
}).strict();
export const sharingRenewalBillSchema = sharingReceivableSchema.extend({
  remainingAmount: moneyStringSchema,
  version: z.string().length(64),
}).strict();
export const sharingRenewalBillsResponseSchema = apiSuccessResponseSchema(z.object({
  bills: z.array(sharingRenewalBillSchema),
}).strict());
export type SharingRenewalBill = z.infer<typeof sharingRenewalBillSchema>;
export const sharingLedgerBillSchema = sharingReceivableSchema.extend({
  seatId: z.string(), seatNumber: z.number().int().nullable(),
  accountName: z.string().optional(), accountId: z.string().optional(), membershipId: z.string().optional(),
  memberName: z.string().nullable().optional(), memberContact: z.string().nullable().optional(),
  feeAmount: moneyStringSchema, refundAmount: moneyStringSchema, remainingAmount: moneyStringSchema,
  version: z.string(), events: z.array(sharingLedgerEventSchema),
}).strict();
export const sharingLedgerResponseSchema = apiSuccessResponseSchema(z.object({
  bills: z.array(sharingLedgerBillSchema), page: z.number().int(), total: z.number().int(),
}).strict());
export const sharingLedgerCommandSchema = z.object({
  requestId: z.string().min(16).max(128), expectedVersion: z.string().length(64),
  action: z.enum(["receive", "refund", "fee", "void", "correct_amount", "correct_paid"]), amount: moneyStringSchema,
  reason: z.string().trim().min(2).max(1000), replacementId: z.string().max(128).default(""),
}).strict();
export type SharingLedgerBill = z.infer<typeof sharingLedgerBillSchema>;
export type SharingLedgerCommand = z.infer<typeof sharingLedgerCommandSchema>;
