import { useCallback, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DialogModulePending } from "@/components/ui/dialog-module-pending";
import { createLazyDialogResource, useLazyDialogSession } from "@/hooks/use-lazy-dialog-session";
import { useNestedDialogCloseGuard } from "@/hooks/use-nested-dialog-close-guard";
import { useI18n } from "@/i18n/I18nProvider";
import type {
  SubscriptionDialogContentProps,
  SubscriptionDialogProps,
} from "@/components/subscription-dialog-types";

const subscriptionDialogResource = createLazyDialogResource(() =>
  import("@/components/subscription-dialog-content").then((module) => module.SubscriptionDialogContent),
);

export function preloadSubscriptionDialog(): Promise<void> {
  return subscriptionDialogResource.load().then(() => undefined);
}

function handleSubscriptionDialogIntent(): void {
  void preloadSubscriptionDialog().catch(() => undefined);
}

/** 表单代码按 intent 加载；同步 shell 在单次 open session 内持续拥有 Portal、焦点域和退出动画。 */
export function SubscriptionDialog(props: SubscriptionDialogProps) {
  const { t } = useI18n();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const { handleNestedDialogOpenChange, handleParentOpenChange } = useNestedDialogCloseGuard(
    props.open,
    props.onOpenChange,
  );
  const { value: Content, error, sessionKey } = useLazyDialogSession(props.open, subscriptionDialogResource);
  const handleRequestClose = useCallback(() => handleParentOpenChange(false), [handleParentOpenChange]);
  const initialCreateSubscription = props.mode === "create" ? props.initialSubscription ?? null : null;
  const clonePreview = props.mode === "create"
    ? initialCreateSubscription ?? props.loadingPreview
    : null;
  const isCloneCreateMode = Boolean(clonePreview);
  const familyEditor = props.mode === "edit" && props.scope === "family-sharing";
  const modulePending = Content === null;
  // An edit opened from an uncached route starts with no detail. Remount once the
  // owned detail arrives so every controlled field initializes from one snapshot.
  const contentSessionKey = props.mode === "edit"
    ? `${sessionKey}:${props.subscription?.id ?? "loading"}`
    : sessionKey;

  if (props.open && error) throw error;

  return (
    <Dialog open={props.open} {...(familyEditor ? {} : { onOpenChange: handleParentOpenChange })}>
      {"trigger" in props && props.trigger ? (
        <DialogTrigger
          asChild
          onFocus={handleSubscriptionDialogIntent}
          onPointerEnter={handleSubscriptionDialogIntent}
          onTouchStart={handleSubscriptionDialogIntent}
        >
          {props.trigger}
        </DialogTrigger>
      ) : null}

      <DialogContent
        closeLabel={t("common.close")}
        dismissMode="explicit"
        layout="frame"
        hideClose={familyEditor}
        overlayClassName="bg-black/40"
        className="workspace-detail-panel workspace-detail-panel-compact h5-subscription-dialog-panel border-border bg-card p-0"
        onOpenAutoFocus={(event) => { event.preventDefault(); titleRef.current?.focus(); }}
        aria-busy={modulePending || props.loading ? true : undefined}
      >
        <DialogHeader data-subscription-dialog-header="" className="shrink-0 px-5 py-4 pb-0 pr-14">
          <DialogTitle ref={titleRef} tabIndex={-1} className="text-xl font-semibold outline-none">
            {props.mode === "create"
              ? isCloneCreateMode
                ? t("subscription.cloneDialogTitle")
                : t("subscription.dialogCreateTitle")
              : props.scope === "family-sharing"
                ? t("sharing.editAccount")
                : t("subscription.dialogEditTitle")}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {props.mode === "create" && clonePreview
              ? t("subscription.cloneDialogDescription", { name: clonePreview.name })
              : props.mode === "create"
                ? t("subscription.dialogCreateDescription")
                : t("subscription.dialogEditDescription")}
          </DialogDescription>
        </DialogHeader>

        {modulePending ? (
          <DialogModulePending label={t("common.loading")} className="min-h-0" />
        ) : (
          <Content
            key={contentSessionKey}
            {...props}
            onNestedDialogOpenChange={handleNestedDialogOpenChange}
            onRequestClose={handleRequestClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export default SubscriptionDialog;

export type { SubscriptionDialogContentProps, SubscriptionDialogProps };
