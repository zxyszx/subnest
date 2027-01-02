import { sharingBackupResponseSchema } from "@renewlet/shared/schemas/sharing-backup";
import { apiFetch } from "@/lib/api-client";
import { sharingLedgerResponseSchema, sharingLedgerCommandSchema, type SharingLedgerCommand, sharingRenewalBillsResponseSchema, sharingTotpLinksResponseSchema } from "@renewlet/shared/schemas/sharing";
import { apiEmptySuccessResponseSchema } from "@renewlet/shared/schemas/api";
import {
  sharingAccountCreateSchema,
  sharingAccountDetailResponseSchema,
  sharingAccountResponseSchema,
  sharingAccountUpdateSchema,
  sharingAccountsResponseSchema,
  sharingCredentialsResponseSchema,
  sharingSeatUpdateSchema, joinCorrectionSchema, type JoinCorrection,
  sharingSeatMoveSchema,
  type SharingAccount,
  type SharingAccountCreate,
  type SharingAccountDetail,
  type SharingAccountUpdate,
  type SharingSeatUpdate,
  type SharingSeatMove,
} from "@renewlet/shared/schemas/sharing";

function signalInit(signal?: AbortSignal): RequestInit | undefined {
  return signal ? { signal } : undefined;
}

export const sharingService = {
  async backup(includeSecrets: boolean, signal?: AbortSignal) {
    return (await apiFetch(`/api/app/sharing/backup?includeSecrets=${includeSecrets ? "true" : "false"}`, sharingBackupResponseSchema, { ...signalInit(signal), cache: "no-store" })).sharing;
  },
  async ledger(id: string, page: number, signal?: AbortSignal, filters?: { billId?: string; member?: string; memberSeat?: string; period?: string; status?: string }) {
    const query = new URLSearchParams({ page: String(page) });
    for (const [key, value] of Object.entries(filters ?? {})) {
      if (value) query.set(key, value);
    }
    return apiFetch(`/api/app/sharing/accounts/${encodeURIComponent(id)}/ledger?${query}`, sharingLedgerResponseSchema, signalInit(signal));
  },
  async renewalBills(id: string, start: string, end: string, signal: AbortSignal) {
    const query = new URLSearchParams({ start, end });
    return (await apiFetch(`/api/app/sharing/seats/${encodeURIComponent(id)}/renewal-bills?${query}`, sharingRenewalBillsResponseSchema, { signal })).bills;
  },
  async ledgerCommand(id: string, command: SharingLedgerCommand) {
    const body = sharingLedgerCommandSchema.parse(command);
    return apiFetch(`/api/app/sharing/receivables/${encodeURIComponent(id)}/commands`, apiEmptySuccessResponseSchema, { method: "POST", body: JSON.stringify(body) });
  },
  async totpLinks(id: string, command?: { seatId?: string; reset?: boolean }) {
    return apiFetch(`/api/app/sharing/accounts/${encodeURIComponent(id)}/totp-links`, sharingTotpLinksResponseSchema,
      command ? { method: "POST", body: JSON.stringify(command) } : { cache: "no-store" });
  },
  async revokeTotpLink(id: string, linkId: string) {
    await apiFetch(`/api/app/sharing/accounts/${encodeURIComponent(id)}/totp-links/${encodeURIComponent(linkId)}`, apiEmptySuccessResponseSchema, { method: "DELETE" });
  },
  async list(signal?: AbortSignal): Promise<{ accounts: SharingAccount[]; total: number }> {
    const accounts: SharingAccount[] = [];
    const seen = new Set<string>();
    for (let page = 1; ; page += 1) {
      const result = await apiFetch(`/api/app/sharing/accounts?page=${page}`, sharingAccountsResponseSchema, signalInit(signal));
      for (const account of result.accounts) {
        if (seen.has(account.id)) throw new Error("SHARING_LIST_CHANGED_RETRY");
        seen.add(account.id);
        accounts.push(account);
      }
      if (accounts.length >= result.total) return { accounts, total: accounts.length };
      if (result.accounts.length === 0) throw new Error("SHARING_LIST_INCOMPLETE_RETRY");
    }
  },

  async create(input: SharingAccountCreate): Promise<SharingAccount> {
    const payload = sharingAccountCreateSchema.parse(input);
    const data = await apiFetch("/api/app/sharing/accounts", sharingAccountResponseSchema, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return data.account;
  },

  async password(id: string): Promise<string> {
    return (await sharingService.credentials(id)).password;
  },

  async credentials(id: string): Promise<{ password: string; additionalCredential: { name: string; value: string } | null }> {
    const data = await apiFetch(
      `/api/app/sharing/accounts/${encodeURIComponent(id)}/credentials`,
      sharingCredentialsResponseSchema,
      { cache: "no-store" },
    );
    return data;
  },

  async detail(id: string, signal?: AbortSignal): Promise<SharingAccountDetail> {
    return await apiFetch(
      `/api/app/sharing/accounts/${encodeURIComponent(id)}`,
      sharingAccountDetailResponseSchema,
      signalInit(signal),
    );
  },

  async updateSeat(id: string, input: SharingSeatUpdate | JoinCorrection): Promise<SharingAccountDetail> {
    const payload = ("correctJoinedAt" in input ? joinCorrectionSchema : sharingSeatUpdateSchema).parse(input);
    return await apiFetch(
      `/api/app/sharing/seats/${encodeURIComponent(id)}`,
      sharingAccountDetailResponseSchema,
      { method: "PUT", body: JSON.stringify(payload) },
    );
  },

  async moveSeat(id: string, input: SharingSeatMove): Promise<SharingAccountDetail> {
    const payload = sharingSeatMoveSchema.parse(input);
    return await apiFetch(
      `/api/app/sharing/seats/${encodeURIComponent(id)}/move`,
      sharingAccountDetailResponseSchema,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  async updateAccount(id: string, input: SharingAccountUpdate): Promise<SharingAccountDetail> {
    const payload = sharingAccountUpdateSchema.parse(input);
    return await apiFetch(
      `/api/app/sharing/accounts/${encodeURIComponent(id)}`,
      sharingAccountDetailResponseSchema,
      { method: "PUT", body: JSON.stringify(payload) },
    );
  },
};
