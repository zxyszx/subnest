import { z } from "zod";
import { apiSuccessResponseSchema } from "./api";

const sharingBackupRecordSchema = z.object({
  id: z.string().min(1).max(128),
  fields: z.record(z.string(), z.unknown()),
  familyEnabled: z.boolean().optional(),
  credentials: z.string().max(16 * 1024).optional(),
}).strict();

/** Portable business records; destination owners and IDs are assigned by the server. */
export const sharingBackupSchema = z.object({
  version: z.literal(1),
  includesCredentials: z.boolean(),
  records: z.object({
    sharing_accounts: z.array(sharingBackupRecordSchema).max(10000),
    sharing_seats: z.array(sharingBackupRecordSchema).max(10000),
    sharing_receivables: z.array(sharingBackupRecordSchema).max(10000),
    sharing_expenses: z.array(sharingBackupRecordSchema).max(10000),
    sharing_ledger_events: z.array(sharingBackupRecordSchema).max(50000),
  }).strict(),
}).strict();
export const sharingBackupCountsSchema = z.object({
  accounts: z.number().int().nonnegative(), seats: z.number().int().nonnegative(),
  receivables: z.number().int().nonnegative(), expenses: z.number().int().nonnegative(),
  events: z.number().int().nonnegative(), includesCredentials: z.boolean(),
}).strict();
export const sharingBackupResponseSchema = apiSuccessResponseSchema(z.object({ sharing: sharingBackupSchema }).strict());
export type SharingBackup = z.infer<typeof sharingBackupSchema>;
