import { previewLedgerChange } from "./sharing-ledger-preview";
import { subtractMoney, addMoney, compareMoney } from "@renewlet/shared/money";
import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  sharingLedgerCommandSchema,
  type SharingLedgerBill,
  type SharingLedgerCommand,
} from "@renewlet/shared/schemas/sharing";
import { sharingService } from "@/services/sharing-service";
import { sharingQueryKeys } from "@/hooks/use-sharing";
import { useI18n } from "@/i18n/I18nProvider";
import type { MessageKey } from "@/i18n/messages";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/ui/form-field";
import { cycles, cycleOf, kinds, statuses, orderTime, type Order } from "@/services/order-service";
import { toast } from "@/components/ui/sonner";
import { getDisplayErrorMessage } from "@/lib/display-error";

const actionKeys: Record<SharingLedgerCommand["action"] | "opening", MessageKey> = {
  correct_paid: "sharing.fixBoth",
  receive: "sharing.ledgerReceive",
  refund: "sharing.ledgerRefund",
  fee: "sharing.ledgerFee",
  void: "sharing.ledgerVoid",
  opening: "sharing.ledgerOpening",
  correct_amount: "sharing.ledgerCorrectAmount",
};
function canSync(bill: SharingLedgerBill) {
  return (
    bill.status === "paid" &&
    Number(bill.amount) > 0 &&
    compareMoney(bill.amount, bill.paidAmount) === 0 &&
    !Number(bill.feeAmount) &&
    !Number(bill.refundAmount)
  );
}

function canVoid(bill: SharingLedgerBill) {
  return !Number(bill.paidAmount) && !Number(bill.refundAmount) && !Number(bill.feeAmount);
}

export function SharingLedgerDialog({
  onClose,
  order,
  timeZone = "UTC",
}: {
  onClose: () => void;
  order: Order;
  timeZone?: string;
}) {
  const { t, formatCurrency, locale } = useI18n();
  const queryClient = useQueryClient();
  const billId = order.id;
  const [selection, setSelection] = useState<SharingLedgerBill | null>(null);
  const [action, setAction] = useState<SharingLedgerCommand["action"]>("receive");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [replacementId, setReplacementId] = useState("");
  const request = useRef<{ key: string; id: string } | null>(null);
  const ledger = useQuery({
    queryKey: ["sharing-ledger", order.accountId, billId],
    queryFn: ({ signal }) =>
      sharingService.ledger(order.accountId, 1, signal, { billId, member: "", period: "", status: "" }),
  });
  const command = useMutation({
    mutationFn: ({ billId, input }: { billId: string; input: SharingLedgerCommand }) =>
      sharingService.ledgerCommand(billId, input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["sharing-ledger"] }),
        queryClient.invalidateQueries({ queryKey: sharingQueryKeys.all }),
      ]);
      request.current = null;
      toast.success(t("sharing.ledgerSaved"));
      setSelection(null);
    },
  });
  const fixReason = t("sharing.fixReason");
  const selectBill = (bill: SharingLedgerBill, next: SharingLedgerCommand["action"]) => {
    setSelection(bill);
    setAction(next);
    setAmount(next === "receive" ? bill.remainingAmount : next === "correct_amount" ? bill.amount : "");
    setReason(next === "correct_amount" ? fixReason : "");
    setReplacementId("");
    request.current = null;
  };
  const correcting = action === "correct_amount" || action === "correct_paid";
  const preview = selection ? previewLedgerChange(selection, action, amount) : null;
  const invalid = !preview?.after;
  const blocked = command.isPending || invalid;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selection || blocked) return;
    if (Array.from(reason.trim()).length < 2) {
      toast.error(t("sharing.ledgerValidation"));
      return;
    }
    const fields = {
      expectedVersion: selection.version,
      action,
      amount: action === "void" ? "0" : amount,
      reason: reason.trim(),
      replacementId: action === "void" ? replacementId.trim() : "",
    };
    const key = JSON.stringify([selection.id, fields]);
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    const parsed = sharingLedgerCommandSchema.safeParse({ ...fields, requestId: request.current.id });
    if (!parsed.success) {
      toast.error(t("sharing.ledgerValidation"));
      return;
    }
    try {
      await command.mutateAsync({ billId: selection.id, input: parsed.data });
    } catch (error) {
      toast.error(getDisplayErrorMessage(error, t("sharing.ledgerFailed")));
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !command.isPending) onClose();
      }}
    >
      <DialogContent
        layout="frame"
        className="workspace-detail-panel workspace-detail-panel-compact sm:max-w-xl gap-0 overflow-hidden bg-card p-0"
        dismissMode="explicit"
        closeLabel={t("common.close")}
      >
        <DialogHeader className="shrink-0 border-b px-4 py-4 pr-14 text-left sm:px-5">
          <DialogTitle>
            {t(selection ? (correcting ? "sharing.fixAmount" : actionKeys[action]) : "sharing.orderDetail")}
          </DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-3 text-sm">
            <span className="select-all break-all">
              {t("sharing.orderId")} · {billId}
            </span>
            <span
              className={
                order.status === "paid"
                  ? "rounded bg-emerald-500/10 px-2 py-1 text-xs text-emerald-600"
                  : "rounded bg-muted px-2 py-1 text-xs"
              }
            >
              {t(statuses[order.status])}
            </span>
          </DialogDescription>
        </DialogHeader>
        {selection ? (
          <form
            onSubmit={submit}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
            aria-busy={command.isPending}
          >
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              <p className="text-sm font-semibold">
                {t("sharing.seatNumber")} #{selection.seatNumber ?? "-"} · {selection.periodStart} →{" "}
                {selection.periodEnd}
              </p>
              <p className="text-sm font-medium wrap-anywhere">
                {selection.memberName || t("sharing.ledgerLegacyMember")}
              </p>
              {correcting && canSync(selection) && (
                <label className="flex min-h-11 items-start gap-3 rounded-lg bg-muted p-3 text-sm">
                  <input
                    className="mt-1"
                    type="checkbox"
                    checked={action === "correct_paid"}
                    onChange={(e) => setAction(e.target.checked ? "correct_paid" : "correct_amount")}
                  />
                  <span>
                    {t("sharing.fixBoth")}
                    <span className="block text-xs text-muted-foreground">{t("sharing.fixBothHint")}</span>
                  </span>
                </label>
              )}
              {action === "void" ? (
                <>
                  <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
                    {t("sharing.ledgerVoidHelp")}
                  </p>
                  <details>
                    <summary className="cursor-pointer py-2 text-sm">{t("sharing.ledgerReplacement")}</summary>
                    <FormField
                      id="ledger-replacement"
                      label={t("sharing.ledgerReplacement")}
                      description={t("sharing.ledgerReplacementHelp")}
                    >
                      {(field) => (
                        <Input
                          id={field.id}
                          value={replacementId}
                          onChange={(event) => setReplacementId(event.target.value)}
                          maxLength={128}
                        />
                      )}
                    </FormField>
                  </details>
                </>
              ) : (
                <FormField
                  id="ledger-amount"
                  label={`${t(correcting ? "sharing.fixAmount" : actionKeys[action])} · ${selection.currency}`}
                >
                  {(field) => (
                    <Input
                      id={field.id}
                      inputMode="decimal"
                      value={amount}
                      onChange={(event) => setAmount(event.target.value)}
                      required
                    />
                  )}
                </FormField>
              )}
              {invalid && amount && (!correcting || amount !== selection.amount) && (
                <p role="alert" className="text-sm text-destructive">
                  {preview?.belowPaid
                    ? t(canSync(selection) ? "sharing.fixLimit" : "sharing.fixLimitSimple")
                    : correcting
                      ? t("sharing.fixInvalid")
                      : preview?.limit != null
                        ? t("sharing.ledgerAmountRange", {
                            action: t(actionKeys[action]),
                            limit: formatCurrency(preview.limit, selection.currency),
                          })
                        : t("sharing.ledgerValidation")}
                </p>
              )}
              {preview && (
                <div className="rounded-lg border bg-muted/40 p-3 text-sm tabular-nums" aria-live="polite">
                  {(
                    ["sharing.calculatedReceivable", "sharing.collectedRevenue", "sharing.outstandingAmount"] as const
                  ).map((key, index) => (
                    <div key={key} className="flex flex-wrap items-baseline justify-between gap-1 py-1">
                      <span className="text-muted-foreground">{t(key)}</span>
                      <span className="flex flex-wrap items-center justify-end gap-2 wrap-anywhere">
                        {formatCurrency(preview.before[index]!, selection.currency)}
                        {preview.after && compareMoney(preview.before[index], preview.after[index]) !== 0 && (
                          <>
                            <span>→</span>
                            <strong className="text-primary">
                              {formatCurrency(preview.after[index]!, selection.currency)}
                            </strong>
                          </>
                        )}
                      </span>
                    </div>
                  ))}
                  {(Number(selection.feeAmount) > 0 || Number(selection.refundAmount) > 0) && (
                    <p className="mt-2 border-t pt-2 text-xs text-muted-foreground">
                      {t("sharing.ledgerFee")} +{formatCurrency(selection.feeAmount, selection.currency)} ·{" "}
                      {t("sharing.ledgerRefund")} −{formatCurrency(selection.refundAmount, selection.currency)}
                    </p>
                  )}
                </div>
              )}
              <FormField
                id="ledger-reason"
                label={t("sharing.ledgerReason")}
                description={t("sharing.ledgerReasonHelp")}
              >
                {(field) => (
                  <Textarea
                    id={field.id}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    minLength={2}
                    maxLength={correcting ? 900 : 1000}
                    required
                  />
                )}
              </FormField>
              {action === "refund" && (
                <p className="text-xs leading-5 text-muted-foreground">{t("sharing.ledgerRefundHelp")}</p>
              )}
            </div>
            <DialogFooter className="grid shrink-0 grid-cols-2 border-t p-4 [&_button]:min-h-11 sm:flex">
              <Button type="button" variant="outline" disabled={command.isPending} onClick={() => setSelection(null)}>
                {t("sharing.cancel")}
              </Button>
              <Button type="submit" disabled={blocked}>
                {t(command.isPending ? "sharing.saving" : "sharing.ledgerConfirm")}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
              {ledger.isPending ? (
                <p role="status">{t("common.loading")}</p>
              ) : ledger.isError ? (
                <div role="alert" className="space-y-3">
                  <p>{t("sharing.ledgerLoadFailed")}</p>
                  <Button variant="outline" onClick={() => void ledger.refetch()}>
                    {t("sharing.retryLinks")}
                  </Button>
                </div>
              ) : ledger.data.bills.length === 0 ? (
                <p>{t("sharing.ledgerEmpty")}</p>
              ) : (
                ledger.data.bills.map((bill) => (
                  <article key={bill.id} className="space-y-3 text-sm">
                    {(
                      [
                        [
                          "sharing.orderBasic",
                          [
                            [
                              "sharing.orderMember",
                              [bill.memberName, bill.memberContact].filter(Boolean).join(" · ") ||
                                t("sharing.ledgerLegacyMember"),
                            ],
                            ["sharing.orderType", t(kinds[order.kind || "legacy"])],
                            ["sharing.orderPeriod", t(cycles[cycleOf(bill)])],
                            [
                              "sharing.orderPlan",
                              order.plan + " · " + t("sharing.seatNumber") + " " + (bill.seatNumber || "—"),
                            ],
                            ["sharing.startDate", bill.periodStart],
                            ["sharing.expiresAt", bill.periodEnd],
                          ],
                        ],
                        [
                          "sharing.orderMoney",
                          [
                            [
                              "sharing.orderTotal",
                              formatCurrency(addMoney(bill.amount, bill.feeAmount), bill.currency),
                            ],
                            [
                              "sharing.orderPaid",
                              formatCurrency(subtractMoney(bill.paidAmount, bill.refundAmount), bill.currency),
                            ],
                            ["sharing.orderRefund", formatCurrency(bill.refundAmount, bill.currency)],
                            ["sharing.balanceDue", formatCurrency(bill.remainingAmount, bill.currency)],
                          ],
                        ],
                        [
                          "sharing.orderTime",
                          [
                            ["sharing.orderCreated", orderTime(order.createdAt, locale, timeZone)],
                            ["sharing.orderUpdated", orderTime(order.updatedAt, locale, timeZone)],
                          ],
                        ],
                      ] as const
                    ).map(([title, fields]) => (
                      <section key={title} className="rounded-lg border p-4">
                        <h3 className="mb-3 font-semibold">{t(title)}</h3>
                        <dl className="space-y-2">
                          {fields.map(([key, value]) => (
                            <div key={key} className="grid grid-cols-[6rem_1fr] gap-2">
                              <dt className="text-muted-foreground">{t(key)}</dt>
                              <dd className="font-medium tabular-nums wrap-anywhere">{value}</dd>
                            </div>
                          ))}
                        </dl>
                      </section>
                    ))}
                    {bill.accountId && bill.accountId !== order.accountId && (
                      <p>
                        {t("sharing.ledgerOriginalAccount", {
                          id: bill.accountName || t("sharing.ledgerOtherAccount"),
                        })}
                      </p>
                    )}
                    <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
                      {bill.status !== "void" && bill.status !== "waived" && (
                        <>
                          <div className="flex flex-wrap gap-2 [&_button]:min-h-11">
                            {Number(bill.remainingAmount) > 0 && (
                              <Button onClick={() => selectBill(bill, "receive")}>{t("sharing.ledgerReceive")}</Button>
                            )}
                            <Button variant="outline" onClick={() => selectBill(bill, "correct_amount")}>
                              {t("sharing.fixAmount")}
                            </Button>
                          </div>
                          <details className="text-sm open:w-full">
                            <summary className="min-h-11 cursor-pointer py-3">{t("nav.more")}</summary>
                            <div className="flex flex-wrap gap-2 [&_button]:min-h-11">
                              {compareMoney(bill.paidAmount, bill.refundAmount) > 0 && (
                                <Button variant="outline" onClick={() => selectBill(bill, "refund")}>
                                  {t("sharing.ledgerRefund")}
                                </Button>
                              )}
                              <Button variant="outline" onClick={() => selectBill(bill, "fee")}>
                                {t("sharing.ledgerFee")}
                              </Button>
                              {canVoid(bill) ? (
                                <Button variant="outline" onClick={() => selectBill(bill, "void")}>
                                  {t("sharing.ledgerVoid")}
                                </Button>
                              ) : (
                                <p className="w-full text-xs text-muted-foreground">{t("sharing.noVoid")}</p>
                              )}
                            </div>
                          </details>
                        </>
                      )}
                      <details className="min-w-0 text-sm open:w-full">
                        <summary className="min-h-11 cursor-pointer py-3">{t("sharing.ledgerHistory")}</summary>
                        <p className="select-all break-all text-xs text-muted-foreground">
                          {t("sharing.ledgerBillId")}: {bill.id}
                        </p>
                        {bill.events.length === 0 ? (
                          <p className="text-xs text-muted-foreground">{t("sharing.ledgerLegacy")}</p>
                        ) : (
                          bill.events.map((event) => (
                            <div key={event.id} className="space-y-1 border-t py-2">
                              <p>
                                {t(actionKeys[event.action])} · {formatCurrency(event.amount, bill.currency)}
                              </p>
                              <p className="wrap-break-word text-xs">{event.reason}</p>
                              {event.replacementId ? (
                                <p className="break-all text-xs">
                                  {t("sharing.ledgerReplacement")}: {event.replacementId}
                                </p>
                              ) : null}
                              <p className="text-xs text-muted-foreground">
                                {event.createdAt}
                                {event.restored ? ` · ${t("sharing.ledgerRestored")}` : ""}
                              </p>
                            </div>
                          ))
                        )}
                      </details>
                    </div>
                  </article>
                ))
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
