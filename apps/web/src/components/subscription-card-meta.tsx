import type { ReactNode } from 'react';
import { Calendar, CalendarClock, ChevronRight, CreditCard, RotateCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { TruncatedTooltipText } from '@/components/ui/truncated-tooltip-text';
import { cn } from '@/lib/utils';

export type SubscriptionCardMetaTone = "muted" | "warning" | "danger";

export type SubscriptionCardMetaItem = {
  key: string;
  icon: ReactNode;
  text: string;
  tone: SubscriptionCardMetaTone;
  tabular?: boolean;
  truncate?: boolean;
};

const metaToneClassNames = {
  muted: "text-muted-foreground",
  warning: "text-warning",
  danger: "text-destructive",
} satisfies Record<SubscriptionCardMetaTone, string>;

function SubscriptionCardMetaToken({ item }: { item: SubscriptionCardMetaItem }) {
  return (
    <div
      data-testid={`subscription-card-meta-${item.key}`}
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap text-xs",
        item.tabular && "tabular-nums",
        metaToneClassNames[item.tone],
      )}
    >
      {item.icon}
      <span className={cn(item.truncate ? "block max-w-24 truncate sm:max-w-32" : "whitespace-nowrap")}>{item.text}</span>
    </div>
  );
}

export function SubscriptionCardMetaFlow({ items }: { items: readonly SubscriptionCardMetaItem[] }) {
  const dateItems = items.filter((item) => item.key === "start-date" || item.key === "billing-date");
  const secondaryItems = items.filter((item) => item.key !== "start-date" && item.key !== "billing-date");

  return (
    <div data-testid="subscription-card-meta-flow" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 sm:gap-x-4">
      {dateItems.length > 0 ? (
        // 日期组是移动卡片的扫描单位，避免付款方式等次要字段抢占到期日期位置。
        <div
          data-testid="subscription-card-meta-date-group"
          className="inline-flex min-w-0 max-w-full flex-[0_1_auto] flex-wrap items-center gap-x-2 gap-y-1 sm:gap-x-4"
        >
          {dateItems.map((item) => <SubscriptionCardMetaToken key={item.key} item={item} />)}
        </div>
      ) : null}
      {secondaryItems.map((item) => <SubscriptionCardMetaToken key={item.key} item={item} />)}
    </div>
  );
}

export function SubscriptionCardGridMeta({
  items,
  action,
  renewalLabel,
  reminderDate,
  reminderTone,
  startDateLabel,
  startDateValue,
  paymentMethodLabel,
  paymentMethodFallback,
  paymentMethodName,
  cardLast4,
}: {
  items: readonly SubscriptionCardMetaItem[];
  action?: ReactNode;
  renewalLabel: string;
  reminderDate: string;
  reminderTone: "normal" | "warning" | "danger";
  startDateLabel: string;
  startDateValue: string;
  paymentMethodLabel: string;
  paymentMethodFallback: string;
  paymentMethodName: string | null;
  cardLast4: string | null;
}) {
  const relativeBilling = items.find((item) => item.key === "relative-billing");
  const paymentMethod = items.find((item) => item.key === "payment-method");
  const secondaryItems = items.filter((item) => (
    item.key !== "start-date"
    && item.key !== "payment-method"
    && item.key !== "relative-billing"
    && (item.key !== "billing-date" || !relativeBilling)
  ));

  return (
    <div data-testid="subscription-card-meta-flow" className="grid min-w-0 gap-3">
      {relativeBilling ? (
        <div
          data-testid="subscription-card-renewal-banner"
          className={cn(
            "flex min-h-11 min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium tabular-nums",
            reminderTone === "danger" && "border-destructive/20 bg-destructive/8 text-destructive",
            reminderTone === "warning" && "border-warning/25 bg-warning/10 text-warning",
            reminderTone === "normal" && "border-primary/15 bg-primary/8 text-primary",
          )}
        >
          <CalendarClock className="h-4 w-4 shrink-0" />
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            <span
              data-testid="subscription-card-meta-relative-billing"
              className={cn(
                "truncate",
                reminderTone === "danger" && "text-destructive",
                reminderTone === "warning" && "text-warning",
                reminderTone === "normal" && "text-primary",
              )}
            >
              {relativeBilling.text}
            </span>
            <span aria-hidden="true">·</span>
            <span data-testid="subscription-card-meta-billing-date" className="shrink-0">{reminderDate}</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 opacity-70" />
        </div>
      ) : null}

      <div
        data-testid="subscription-card-meta-date-group"
        className="grid min-h-12 min-w-0 grid-cols-2 divide-x divide-border/60"
      >
        <div data-testid="subscription-card-meta-start-date" className="flex min-w-0 items-center gap-2 px-2 py-1">
          <Calendar className="h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="text-[11px] leading-4 text-muted-foreground">{startDateLabel}</p>
            <span className="block truncate text-xs text-foreground tabular-nums">{startDateValue}</span>
          </div>
        </div>
        <div data-testid="subscription-card-meta-payment-method" className="flex min-w-0 items-center gap-2 px-2 py-1">
          {paymentMethod?.icon ?? <CreditCard className="h-4 w-4 shrink-0 text-muted-foreground" />}
          <div className="min-w-0 flex-1">
            <p className="text-[11px] leading-4 text-muted-foreground">{paymentMethodLabel}</p>
            {paymentMethod ? (
              <span className="flex min-w-0 flex-wrap items-center gap-x-1 text-xs leading-4 text-foreground">
                {paymentMethodName ? <TruncatedTooltipText text={paymentMethodName} className="block min-w-0 truncate" /> : null}
                {cardLast4 ? <span className="block whitespace-nowrap tabular-nums text-muted-foreground">•••• {cardLast4}</span> : null}
              </span>
            ) : (
              <span className="block truncate text-xs text-muted-foreground">{paymentMethodFallback}</span>
            )}
          </div>
        </div>
      </div>

      {secondaryItems.length > 0 ? (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-0.5">
          {secondaryItems.map((item) => <SubscriptionCardMetaToken key={item.key} item={item} />)}
        </div>
      ) : null}

      <div className="flex min-h-9 min-w-0 items-center justify-between gap-3 border-t border-border/60 pt-2.5">
        <Badge variant="secondary" className="gap-1.5 whitespace-nowrap px-2.5 text-xs font-medium">
          <RotateCw className="h-3.5 w-3.5" />
          {renewalLabel}
        </Badge>
        <div className="ml-auto">
          {action}
        </div>
      </div>
    </div>
  );
}

/** 订阅卡片。 */
