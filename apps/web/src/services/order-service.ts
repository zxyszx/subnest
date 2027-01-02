import { z } from "zod";
import { apiSuccessResponseSchema } from "@renewlet/shared/schemas/api";
import { sharingReceivableSchema } from "@renewlet/shared/schemas/sharing";
import { moneyStringSchema } from "@renewlet/shared/money";
import { apiFetch } from "@/lib/api-client";
import { sharingExpiryDate, SHARING_BILLING_MONTH_PRESETS } from "@/lib/sharing-billing";

const orderSchema = sharingReceivableSchema.extend({
  plan: z.string(),
  kind: z.enum(["new", "renew", ""]),
  accountId: z.string(),
  seatNumber: z.number().int(),
  memberKey: z.string(),
  memberContact: z.string(),
  memberName: z.string(),
  refundAmount: moneyStringSchema,
  remainingAmount: moneyStringSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Order = z.infer<typeof orderSchema>;
const response = apiSuccessResponseSchema(z.object({ orders: z.array(orderSchema) }));
export function orderOptions(users: string[]) {
  const params = new URLSearchParams();
  for (const id of users) params.append("user_id", id);
  return {
    queryKey: ["sharing", "orders", users] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      apiFetch("/api/app/sharing/orders" + (users.length ? "?" + params.toString() : ""), response, {
        signal,
        cache: "no-store",
      }),
  };
}
export const cycles = {
  1: "sharing.monthly",
  3: "sharing.quarterly",
  6: "sharing.semiAnnual",
  12: "sharing.annual",
  0: "sharing.custom",
} as const;
export const kinds = { new: "sharing.orderNew", renew: "sharing.renewSeat", legacy: "sharing.orderLegacy" } as const;
export const statuses = {
  pending: "sharing.orderDue",
  partial: "sharing.ledgerPartial",
  paid: "sharing.orderDone",
  overdue: "sharing.ledgerOverdue",
  waived: "sharing.ledgerWaived",
  void: "sharing.orderCancelled",
} as const;
export function cycleOf(order: Pick<Order, "periodStart" | "periodEnd">): keyof typeof cycles {
  return (
    SHARING_BILLING_MONTH_PRESETS.find((months) => sharingExpiryDate(order.periodStart, months) === order.periodEnd) ??
    0
  );
}
export function orderTime(value: string, locale: string, timeZone: string) {
  return value
    ? new Date(value).toLocaleString(locale, {
        timeZone,
        hour12: false,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "—";
}
