import { useRef, useState } from "react";
import { Loader2, ReceiptText } from "lucide-react";
import type { SharingSeat } from "@renewlet/shared/schemas/sharing";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/I18nProvider";
import { toast } from "@/components/ui/sonner";
import { getDisplayErrorMessage } from "@/lib/display-error";
import { sharingService } from "@/services/sharing-service";
import { useQueryClient } from "@tanstack/react-query";
import { sharingQueryKeys } from "@/hooks/use-sharing";
import type { SharingLedgerBill } from "@renewlet/shared/schemas/sharing";

export function CurrentReceipt({ accountId, seatId, bill }: {
  accountId: string; seatId: string; bill: NonNullable<SharingSeat["currentReceivable"]>;
}) {
  const { t, formatCurrency } = useI18n();
  const client = useQueryClient();
  const [preview, setPreview] = useState<{ bill: SharingLedgerBill; requestId: string }>();
  const [pending, setPending] = useState(false);
  const [paid, setPaid] = useState(false);
  const busy = useRef(false);
  async function receive() {
    if (busy.current || paid) return;
    busy.current = true;
    setPending(true);
    try {
      if (!preview) {
        const result = await sharingService.ledger(accountId, 1, undefined, { billId: bill.id });
        const current = result.bills.find(item => item.id === bill.id && item.seatId === seatId);
        if (!current || !["pending", "partial", "overdue"].includes(current.status) || !(Number(current.remainingAmount) > 0)) {
          toast.error(t("sharing.ledgerFailed"));
          return;
        }
        setPreview({ bill: current, requestId: crypto.randomUUID() });
        return;
      }
      await sharingService.ledgerCommand(bill.id, {
        action: "receive", amount: preview.bill.remainingAmount, requestId: preview.requestId,
        expectedVersion: preview.bill.version, reason: t("sharing.fillPaid"), replacementId: "",
      });
      setPaid(true);
      toast.success(t("sharing.ledgerSaved"));
      await Promise.all([client.invalidateQueries({ queryKey: sharingQueryKeys.all }),
        client.invalidateQueries({ queryKey: ["sharing-ledger"] })]);
    } catch (error) {
      toast.error(getDisplayErrorMessage(error, t("sharing.ledgerFailed")));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
    <span>{t("sharing.paymentStatus")} · {t(paid ? "sharing.paid" : bill.status === "partial" ? "sharing.ledgerPartial" : bill.status === "overdue" ? "sharing.ledgerOverdue" : "sharing.pending")}</span>
    {preview && !paid && <p className="w-full tabular-nums">{preview.bill.periodStart} → {preview.bill.periodEnd}
      <strong className="block">{t("sharing.outstandingAmount")} {formatCurrency(Number(preview.bill.remainingAmount), preview.bill.currency)}</strong>
    </p>}
    {preview && !paid && <Button type="button" variant="outline" disabled={pending} onClick={() => setPreview(undefined)}>{t("common.cancel")}</Button>}
    {!paid && <Button type="button" className="min-h-11" disabled={pending} onClick={() => void receive()}>
      {pending ? <Loader2 className="animate-spin" /> : <ReceiptText />}{t(preview ? "sharing.ledgerReceive" : "sharing.fillPaid")}
    </Button>}
  </div>;
}
