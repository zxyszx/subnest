import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { sharingLedgerCommandSchema, type SharingAccount, type SharingLedgerBill, type SharingLedgerCommand, type SharingSeat } from "@renewlet/shared/schemas/sharing";
import { sharingService } from "@/services/sharing-service";
import { sharingQueryKeys } from "@/hooks/use-sharing";
import { useI18n } from "@/i18n/I18nProvider";
import type { MessageKey } from "@/i18n/messages";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/ui/form-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";
import { getDisplayErrorMessage } from "@/lib/display-error";

const actionKeys: Record<SharingLedgerCommand["action"] | "opening", MessageKey> = {
  receive: "sharing.ledgerReceive", refund: "sharing.ledgerRefund", fee: "sharing.ledgerFee", void: "sharing.ledgerVoid", opening: "sharing.ledgerOpening", correct_amount: "sharing.ledgerCorrectAmount",
};
const statusKeys: Record<SharingLedgerBill["status"], MessageKey> = {
  pending: "sharing.pending", partial: "sharing.ledgerPartial", paid: "sharing.paid", overdue: "sharing.ledgerOverdue", waived: "sharing.ledgerWaived", void: "sharing.ledgerVoided",
};

export function SharingLedgerDialog({ account, onClose, initialBillId, seats = [] }: { account: SharingAccount; onClose: () => void; initialBillId?: string | undefined; seats?: SharingSeat[] | undefined }) {
  const { t, formatCurrency } = useI18n();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [billId, setBillId] = useState(initialBillId);
  const [member, setMember] = useState("");
  const [memberSeat, setMemberSeat] = useState("");
  const [period, setPeriod] = useState("");
  const [status, setStatus] = useState("");
  const [selection, setSelection] = useState<SharingLedgerBill | null>(null);
  const [action, setAction] = useState<SharingLedgerCommand["action"]>("receive");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [replacementId, setReplacementId] = useState("");
  const request = useRef<{ key: string; id: string } | null>(null);
  const filters = billId || member.trim() || memberSeat || period || status ? { ...(billId ? { billId } : {}), member: member.trim(), ...(memberSeat ? { memberSeat } : {}), period, status } : undefined;
  const ledger = useQuery({ queryKey: ["sharing-ledger", account.id, page, filters], queryFn: ({ signal }) => sharingService.ledger(account.id, page, signal, filters) });
  const command = useMutation({
    mutationFn: ({ billId, input }: { billId: string; input: SharingLedgerCommand }) => sharingService.ledgerCommand(billId, input),
    onSuccess: async () => {
      setSelection(null);
      request.current = null;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["sharing-ledger"] }),
        queryClient.invalidateQueries({ queryKey: sharingQueryKeys.all }),
      ]);
      toast.success(t("sharing.ledgerSaved"));
    },
  });
  const selectBill = (bill: SharingLedgerBill) => {
    setSelection(bill); setAction("receive"); setAmount(bill.remainingAmount); setReason(""); setReplacementId(""); request.current = null;
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selection || command.isPending) return;
    const fields = { expectedVersion: selection.version, action, amount: action === "void" ? "0" : amount, reason: reason.trim(), replacementId: action === "void" ? replacementId.trim() : "" };
    const key = JSON.stringify([selection.id, fields]);
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    const parsed = sharingLedgerCommandSchema.safeParse({ ...fields, requestId: request.current.id });
    if (!parsed.success) { toast.error(t("sharing.ledgerValidation")); return; }
    try { await command.mutateAsync({ billId: selection.id, input: parsed.data }); }
    catch (error) { toast.error(getDisplayErrorMessage(error, t("sharing.ledgerFailed"))); }
  };
  return <Dialog open onOpenChange={(open) => { if (!open && !command.isPending) onClose(); }}>
    <DialogContent layout="frame" className="workspace-detail-panel gap-0 overflow-hidden bg-card p-0" dismissMode="explicit" closeLabel={t("common.close")}>
      <DialogHeader className="shrink-0 border-b px-4 py-4 pr-14 text-left sm:px-5">
        <DialogTitle>{t("sharing.ledgerTitle")}</DialogTitle>
        <DialogDescription className="break-all">{account.subscription.name} #{account.accountNumber} · {account.loginAccount}</DialogDescription>
      </DialogHeader>
      {selection ? <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-busy={command.isPending}>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <p className="text-sm font-semibold">{t("sharing.seatNumber")} #{selection.seatNumber ?? "-"} · {selection.periodStart} → {selection.periodEnd}</p>
          <p className="text-sm">{t("sharing.outstandingAmount")}：{formatCurrency(selection.remainingAmount, selection.currency)}</p>
          <FormField id="ledger-action" label={t("sharing.ledgerAction")}>{(field) => <Select value={action} onValueChange={(value) => { setAction(value as SharingLedgerCommand["action"]); setAmount(value === "correct_amount" ? selection.amount : ""); }}><SelectTrigger id={field.id}><SelectValue /></SelectTrigger><SelectContent>{(["receive", "refund", "fee", "correct_amount", "void"] as const).map((value) => <SelectItem key={value} value={value}>{t(actionKeys[value])}</SelectItem>)}</SelectContent></Select>}</FormField>
          {action === "void" ? <>
            <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">{t("sharing.ledgerVoidHelp")}</p>
            <FormField id="ledger-replacement" label={t("sharing.ledgerReplacement")} description={t("sharing.ledgerReplacementHelp")}>{(field) => <Input id={field.id} value={replacementId} onChange={(event) => setReplacementId(event.target.value)} maxLength={128} />}</FormField>
          </> : <FormField id="ledger-amount" label={`${t(actionKeys[action])} · ${selection.currency}`}>{(field) => <Input id={field.id} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required />}</FormField>}
          <FormField id="ledger-reason" label={t("sharing.ledgerReason")} description={t("sharing.ledgerReasonHelp")}>{(field) => <Textarea id={field.id} value={reason} onChange={(event) => setReason(event.target.value)} minLength={2} maxLength={action === "correct_amount" ? 900 : 1000} required />}</FormField>
          <p className="text-xs leading-5 text-muted-foreground">{t("sharing.ledgerRefundHelp")}</p>
        </div>
        <DialogFooter className="grid shrink-0 grid-cols-2 border-t p-4 [&_button]:min-h-11 sm:flex">
          <Button type="button" variant="outline" disabled={command.isPending} onClick={() => setSelection(null)}>{t("sharing.cancel")}</Button>
          <Button type="submit" disabled={command.isPending}>{t(command.isPending ? "sharing.saving" : "sharing.ledgerConfirm")}</Button>
        </DialogFooter>
      </form> : <>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
          {billId ? <Button variant="outline" onClick={() => { setBillId(undefined); setPage(1); }}>{t("sharing.ledgerAllBills")}</Button> : null}
          {!billId ? <div className="grid gap-2 sm:grid-cols-2">
            {seats.some((seat) => seat.memberName) ? <Select value={memberSeat || "all"} onValueChange={(value) => { setMemberSeat(value === "all" ? "" : value); setMember(""); setPage(1); }}>
              <SelectTrigger className="w-full min-w-0" aria-label={t("sharing.seatNumber")}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("sharing.memberName")}</SelectItem>
                {seats.filter((seat) => seat.memberName).map((seat) => <SelectItem key={seat.id} value={seat.id}>{t("sharing.seatNumber")} #{seat.seatNumber} · {seat.memberName}{seat.contact ? ` · ${seat.contact}` : ""}</SelectItem>)}
              </SelectContent>
            </Select> : null}
            <Input aria-label={t("sharing.memberName")} placeholder={t("sharing.memberName")} maxLength={100} value={member} onChange={(event) => { setMember(event.target.value); setPage(1); }} />
            <Input type="date" aria-label={t("sharing.startDate")} value={period} onChange={(event) => { setPeriod(event.target.value); setPage(1); }} />
            <Select value={status || "all"} onValueChange={(value) => { setStatus(value === "all" ? "" : value); setPage(1); }}>
              <SelectTrigger aria-label={t("sharing.paymentStatus")}><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">{t("sharing.paymentStatus")}</SelectItem>{Object.entries(statusKeys).map(([value, label]) => <SelectItem key={value} value={value}>{t(label)}</SelectItem>)}</SelectContent>
            </Select>
          </div> : null}
          <p className="text-sm leading-6 text-muted-foreground">{t("sharing.ledgerHelp")}</p>
          {ledger.isPending ? <p role="status">{t("common.loading")}</p> : ledger.isError ? <div role="alert" className="space-y-3"><p>{t("sharing.ledgerLoadFailed")}</p><Button variant="outline" onClick={() => void ledger.refetch()}>{t("sharing.retryLinks")}</Button></div> : ledger.data.bills.length === 0 ? <p>{t("sharing.ledgerEmpty")}</p> : ledger.data.bills.map((bill) => <article key={bill.id} className="space-y-3 rounded-xl border p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><strong>{t("sharing.seatNumber")} #{bill.seatNumber ?? "-"} · {bill.periodStart} → {bill.periodEnd}</strong><span>{t(statusKeys[bill.status])}</span></div>
            <p className="wrap-break-word text-sm font-medium">{bill.memberName || t("sharing.ledgerLegacyMember")}{bill.memberContact ? ` · ${bill.memberContact}` : ""}</p>
            {bill.accountId && bill.accountId !== account.id ? <p className="text-xs text-muted-foreground">{t("sharing.ledgerOriginalAccount", { id: bill.accountName || t("sharing.ledgerOtherAccount") })}</p> : null}
            <p className="select-all break-all text-xs text-muted-foreground">{t("sharing.ledgerBillId")}: {bill.id}</p>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              {([["sharing.calculatedReceivable", bill.amount], ["sharing.collectedRevenue", bill.paidAmount], ["sharing.outstandingAmount", bill.remainingAmount], ["sharing.ledgerRefund", bill.refundAmount], ["sharing.ledgerFee", bill.feeAmount]] as const).map(([key, value]) => <div key={key}><dt className="text-xs text-muted-foreground">{t(key)}</dt><dd className="mt-1 font-semibold tabular-nums">{formatCurrency(value, bill.currency)}</dd></div>)}
            </dl>
            <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3">{t("sharing.ledgerHistory")}</summary>{bill.events.length === 0 ? <p className="text-xs text-muted-foreground">{t("sharing.ledgerLegacy")}</p> : bill.events.map((event) => <div key={event.id} className="space-y-1 border-t py-2"><p>{t(actionKeys[event.action])} · {formatCurrency(event.amount, bill.currency)}</p><p className="wrap-break-word text-xs">{event.reason}</p>{event.replacementId ? <p className="break-all text-xs">{t("sharing.ledgerReplacement")}: {event.replacementId}</p> : null}<p className="text-xs text-muted-foreground">{event.createdAt}{event.restored ? ` · ${t("sharing.ledgerRestored")}` : ""}</p></div>)}</details>
            <Button className="min-h-11 w-full sm:w-auto" variant="outline" disabled={bill.status === "void" || bill.status === "waived"} onClick={() => selectBill(bill)}>{t("sharing.ledgerAction")}</Button>
          </article>)}
        </div>
        <DialogFooter className="grid shrink-0 grid-cols-[auto_1fr_auto] items-center gap-2 border-t p-4 [&_button]:min-h-11">
          <Button variant="outline" disabled={page === 1 || ledger.isFetching} onClick={() => setPage((value) => value - 1)}>{t("sharing.ledgerPrevious")}</Button>
          <span className="text-center text-sm tabular-nums">{page} / {Math.max(1, Math.ceil((ledger.data?.total ?? 0) / 50))}</span>
          <Button variant="outline" disabled={ledger.isFetching || !ledger.data || page * 50 >= ledger.data.total} onClick={() => setPage((value) => value + 1)}>{t("sharing.ledgerNext")}</Button>
        </DialogFooter>
      </>}
    </DialogContent>
  </Dialog>;
}
