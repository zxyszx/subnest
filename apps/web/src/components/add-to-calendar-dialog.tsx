import { useRef } from "react";
import { CalendarPlus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MobileBottomDrawerContent, MobileDrawerRoot } from "@/components/ui/mobile-drawer";
import { DialogModulePending } from "@/components/ui/dialog-module-pending";
import { createLazyDialogResource, useLazyDialogSession } from "@/hooks/use-lazy-dialog-session";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useI18n } from "@/i18n/I18nProvider";
import type { Subscription, SubscriptionCollectionItem } from "@/types/subscription";

interface AddToCalendarDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null 表示上层详情已被清理；此时不能渲染会创建 token 的子弹窗。 */
  subscription: Subscription | null;
  loadingPreview: SubscriptionCollectionItem | null;
  loading?: boolean | undefined;
}

export interface SubscriptionCalendarDialogContentProps {
  open: boolean;
  subscription: Subscription | null;
  isExpiryEvent: boolean;
  loading: boolean;
  loadingLabel: string;
}

const calendarContent = createLazyDialogResource(() =>
  import("./add-to-calendar-dialog-content").then((module) => module.SubscriptionCalendarDialogContent),
);

export function preloadAddToCalendarDialog(): Promise<unknown> {
  return calendarContent.load();
}

export function AddToCalendarDialog({
  open,
  onOpenChange,
  subscription,
  loadingPreview,
  loading,
}: AddToCalendarDialogProps) {
  const isMobile = useMediaQuery("(max-width: 639px)");
  const { t } = useI18n();
  const desktopTitleRef = useRef<HTMLHeadingElement>(null);
  const { value: Content, error } = useLazyDialogSession(open, calendarContent);
  if (open && error) throw error;
  if (!subscription && !loading) return null;

  const titleSubscription = subscription ?? loadingPreview;
  const isExpiryEvent = titleSubscription?.billingCycle === "one-time";
  const title = titleSubscription
    ? isExpiryEvent
      ? t("subscription.addToCalendarExpiryTitle")
      : t("subscription.addToCalendarTitle")
    : t("subscription.addToCalendar");
  const description = titleSubscription
    ? isExpiryEvent
      ? t("subscription.addToCalendarExpiryDescription", { name: titleSubscription.name })
      : t("subscription.addToCalendarDescription", { name: titleSubscription.name })
    : t("common.loading");
  const content = Content ? (
    <Content
      open={open}
      subscription={subscription}
      isExpiryEvent={isExpiryEvent}
      loading={loading === true}
      loadingLabel={t("common.loading")}
    />
  ) : <DialogModulePending label={t("common.loading")} />;

  if (isMobile) {
    return (
      <MobileDrawerRoot open={open} onOpenChange={onOpenChange} shouldScaleBackground={false}>
        {open ? (
          <MobileBottomDrawerContent
            title={title}
            description={description}
            descriptionMode={titleSubscription ? "visible" : "sr-only"}
            closeLabel={t("common.close")}
            icon={<CalendarPlus className="h-5 w-5 shrink-0 text-primary" />}
            className="h-[calc(var(--app-viewport-height)-1rem)]"
            headerClassName="shrink-0 border-b border-border pb-4"
            bodyClassName={null}
            aria-busy={loading ? true : undefined}
          >
            {content}
          </MobileBottomDrawerContent>
        ) : null}
      </MobileDrawerRoot>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        layout="frame"
        closeLabel={t("common.close")}
        className="h5-dialog-frame gap-0 overflow-hidden border-border bg-card p-0 sm:max-w-md"
        aria-busy={loading ? true : undefined}
        onOpenAutoFocus={(event) => {
          // 静态标题先接收初始焦点，避免弹窗打开即把键盘用户带到会产生外部副作用的首个日历操作。
          event.preventDefault();
          desktopTitleRef.current?.focus();
        }}
      >
        <DialogHeader className="shrink-0 border-b border-border px-5 py-4 pr-12 text-left">
          <DialogTitle ref={desktopTitleRef} tabIndex={-1} className="flex items-center gap-2 text-base leading-6">
            <CalendarPlus className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <span className="min-w-0 wrap-break-word">{title}</span>
          </DialogTitle>
          <DialogDescription className={titleSubscription ? "text-left leading-5" : "sr-only"}>
            {description}
          </DialogDescription>
        </DialogHeader>
        {content}
      </DialogContent>
    </Dialog>
  );
}
