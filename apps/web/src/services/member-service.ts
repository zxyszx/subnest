import { z } from "zod";
import { apiSuccessResponseSchema } from "@renewlet/shared/schemas/api";
import { SHARING_CONTACT_TYPES, sharingSeatSchema } from "@renewlet/shared/schemas/sharing";
import { apiFetch } from "@/lib/api-client";

const profile = z.object({
  id: z.string(),
  label: z.string(),
  contact: z.string().optional(),
  contactType: z.enum(SHARING_CONTACT_TYPES).or(z.literal("")).optional(),
  active: z.boolean(),
  revoked: z.boolean().optional(),
});
const directory = apiSuccessResponseSchema(
  z.object({
    profiles: z.array(profile),
    items: z.array(z.object({ accountId: z.string(), profile: z.string(), orderKey: z.string().optional(), seat: sharingSeatSchema })),
  }),
);
export type Profile = z.infer<typeof profile>;
export const directoryOptions = {
  queryKey: ["sharing", "members"] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    apiFetch("/api/app/sharing/members", directory, { signal, cache: "no-store" }),
};
export type MemberCommand =
  | { action: "confirmWechat"; id: string; contact: string; duplicates: string[] }
  | { action: "copy" | "reset" | "revoke" | "delete"; id: string }
  | { action: "bind"; id: string; label: string; seats: Record<string, string> };
export function memberCommand(input: MemberCommand) {
  return apiFetch(
    "/api/app/sharing/members",
    apiSuccessResponseSchema(
      z.object({ key: z.string().optional(), origin: z.string().optional(), id: z.string().optional() }),
    ),
    { method: "POST", body: JSON.stringify(input), cache: "no-store" },
  );
}
export function memberPage(key: string, signal: AbortSignal) {
  return apiFetch(
    "/api/member-page",
    apiSuccessResponseSchema(
      z.object({
        items: z.array(
          z.object({
            version: z.string().optional(),
            platform: z.string(),
            id: z.string(),
            number: z.number().optional(),
            accountNumber: z.number().optional(),
            leaveAtExpiry: z.boolean().optional(),
            accountHint: z.string().optional(),
            loginAccount: z.string().optional(),
            hasPassword: z.boolean().optional(),
            windowMinutes: z.number().optional(),
            method: z.enum(["email", "totp", "none"]).optional(),
            today: z.string().optional(),
            joinedAt: z.string().optional(),
            start: z.string().optional(),
            end: z.string(),
            status: z.enum(["active", "paused", "archived", "future", "expired"]),
          }),
        ),
      }),
    ),
    { method: "POST", body: JSON.stringify({ key }), authMode: "none", signal, cache: "no-store" },
  );
}

const messageSchema = z.object({
  id: z.string(),
  from: z.string().nullish().catch(null),
  receivedAt: z.string().nullish(),
  subject: z.string().nullish(),
  snippet: z.string().nullish(),
});
export function memberAccess(
  key: string,
  item: { id: string; version?: string | undefined },
  action: "account" | "password" | "mailbox" | "email" | "totp",
  signal: AbortSignal,
  message = "",
  cursor = "",
) {
  return apiFetch(
    "/api/member-page",
    apiSuccessResponseSchema(
      z.object({
        loginAccount: z.string().optional(),
        password: z.string().optional(),
        folderNames: z.array(z.string()).optional(),
        code: z.string().optional(),
        validUntil: z.string().optional(),
        nextCursor: z.string().nullish(),
        items: z.array(messageSchema).optional(),
        bodyText: z.string().nullish(),
        bodyHtml: z.string().nullish(),
        subject: z.string().optional(),
      }),
    ),
    {
      method: "POST",
      body: JSON.stringify({ key, binding: item.id, version: item.version, action, message, ...(cursor ? { cursor } : {}) }),
      authMode: "none",
      signal,
      cache: "no-store",
    },
  );
}
