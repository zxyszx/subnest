import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { EditSubscriptionDialog } from "@/components/edit-subscription-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDeferredDialogCleanup } from "@/hooks/use-deferred-dialog-cleanup";
import { sharingQueryKeys } from "@/hooks/use-sharing";
import { useSubscriptionDetail, useUpdateSubscription } from "@/hooks/use-subscriptions";
import { useI18n } from "@/i18n/I18nProvider";
import type { SubscriptionCollectionItem } from "@/types/subscription";

/** Keep one editor outside the funds rows, which can move as soon as a payment method is saved. */
export function useFundSubscriptionEdit() {
  const { t } = useI18n();
  const client = useQueryClient();
  const [target, setTarget] = useState<SubscriptionCollectionItem | null>(null);
  const [open, setOpen] = useState(false);
  const { cancelCleanup, scheduleCleanup } = useDeferredDialogCleanup(() => setTarget(null));
  const detail = useSubscriptionDetail(target?.id ?? null, open);
  const update = useUpdateSubscription();

  function editSubscription(item: SubscriptionCollectionItem) {
    cancelCleanup();
    setTarget(item);
    setOpen(true);
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) cancelCleanup();
    else scheduleCleanup();
  }

  const editDialog = !target ? null : detail.isError && !detail.data ? (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("common.close")}>
        <DialogHeader>
          <DialogTitle>{target.name}</DialogTitle>
          <DialogDescription>{t("funds.error")}</DialogDescription>
        </DialogHeader>
        <Button onClick={() => void detail.refetch()} disabled={detail.isFetching}>
          {t("system.retry")}
        </Button>
      </DialogContent>
    </Dialog>
  ) : (
    <EditSubscriptionDialog
      key={target.id}
      open={open}
      onOpenChange={onOpenChange}
      subscription={detail.data ?? null}
      loadingPreview={target}
      loading={detail.isPending}
      onSave={async (changes) => {
        // The normal update refreshes subscription analytics and detail. Sharing has a separate cache.
        await update.mutateAsync({ id: target.id, changes });
        void client.invalidateQueries({ queryKey: sharingQueryKeys.all });
      }}
    />
  );

  return { editSubscription, editDialog };
}
