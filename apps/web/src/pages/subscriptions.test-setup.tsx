import type { ReactNode } from "react";
// 订阅页测试覆盖筛选、导入导出、分页与卡片交互，防止页面组合层绕过领域 hook 的缓存契约。
import { beforeEach, vi } from "vitest";
import type { SubscriptionListFilters } from "@/services/subscription-service";
import type { Subscription } from "@/types/subscription";
import type { SettingsReadModel } from "@/services/settings-service";
import {
  DEFAULT_SUBSCRIPTIONS_PAGE_SETTINGS,
  subscriptionFacetsQueryFixture,
  subscriptionIndexQueryFixture,
} from "./subscriptions.test-fixtures";

type MockInfiniteSubscriptionsResult = {
  subscriptions?: Subscription[];
  total?: number;
  isPending: boolean;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  fetchNextPage?: () => void;
  error?: unknown;
  refetch?: () => void;
};
type MockSettingsEnvelopeResult = { data?: SettingsReadModel };
type MockSubscriptionIndexResult = ReturnType<typeof subscriptionIndexQueryFixture>;
type MockSubscriptionFacetsResult = ReturnType<typeof subscriptionFacetsQueryFixture>;

const mocks = vi.hoisted(() => ({
  useInfiniteSubscriptions: vi.fn<() => MockInfiniteSubscriptionsResult>(),
  useSubscriptionIndex: vi.fn<(filters?: SubscriptionListFilters) => MockSubscriptionIndexResult>(),
  useSubscriptionFacets: vi.fn<() => MockSubscriptionFacetsResult>(),
  useSettingsEnvelope: vi.fn<() => MockSettingsEnvelopeResult>(),
  handleDeleteSubscription: vi.fn(),
  handleEditSubscription: vi.fn(),
  handleTogglePinnedSubscription: vi.fn(),
  handleTogglePublicHiddenSubscription: vi.fn(),
  handleSaveSubscription: vi.fn(),
  handleEditDialogOpenChange: vi.fn(),
  exportToJSON: vi.fn(),
  exportToJSONWithSecrets: vi.fn(),
  exportToCSV: vi.fn(),
  renderHeaderActions: false,
}));

vi.mock("@/hooks/use-subscriptions", () => ({
  prefetchSubscriptionDetail: vi.fn(),
  useInfiniteSubscriptions: () => {
    const result = mocks.useInfiniteSubscriptions();
    return { ...result, total: result.total ?? result.subscriptions?.length ?? 0 };
  },
  useSubscriptionIndex: mocks.useSubscriptionIndex,
  useSubscriptionFacets: mocks.useSubscriptionFacets,
  useSubscriptionDetail: (id: string | null) => ({
    data: id ? mocks.useInfiniteSubscriptions().subscriptions?.find((item) => item.id === id) : undefined,
    error: null,
    isPending: false,
  }),
}));

vi.mock("@/hooks/use-settings", () => ({
  useSettingsEnvelope: mocks.useSettingsEnvelope,
  useSettings: () => {
    const envelope = mocks.useSettingsEnvelope();
    return { ...envelope, data: envelope.data?.settings };
  },
}));

vi.mock("@/hooks/use-exchange-rates", () => ({
  useExchangeRates: () => ({
    convert: (amount: number, from: string, to: string) => {
      if (from === to) return amount;
      if (from === "USD" && to === "CNY") return amount * 7;
      if (from === "CNY" && to === "USD") return amount / 7;
      return amount;
    },
    loading: false,
    sourceDate: "2026-08-01",
  }),
}));

vi.mock("@/contexts/CustomConfigContext", () => ({
  useCustomConfigState: () => ({
    config: {
      categories: [
        {
          id: "productivity",
          value: "productivity",
          labels: { "zh-CN": "生产力", "en-US": "Productivity" },
          color: "hsl(200 80% 50%)",
        },
        {
          id: "finance",
          value: "finance",
          labels: { "zh-CN": "财务", "en-US": "Finance" },
          color: "hsl(160 84% 45%)",
        },
      ],
      statuses: [
        {
          id: "active",
          value: "active",
          labels: { "zh-CN": "活跃", "en-US": "Active" },
          color: "hsl(160 84% 45%)",
        },
        {
          id: "expired",
          value: "expired",
          labels: { "zh-CN": "已过期", "en-US": "Expired" },
          color: "hsl(0 72% 51%)",
        },
      ],
      paymentMethods: [],
      currencies: [],
      platforms: [{
        id: "unused-platform",
        value: "Unused Platform",
        labels: { "zh-CN": "空平台", "en-US": "Unused Platform" },
      }],
    },
    updateCategories: vi.fn(),
    updatePlatforms: vi.fn(),
    updateStatuses: vi.fn(),
    updatePaymentMethods: vi.fn(),
    updateCurrencies: vi.fn(),
  }),
}));

vi.mock("@/modules/subscriptions/application/use-subscription-crud", () => ({
  useSubscriptionCrud: () => ({
    editingSubscription: undefined,
    editDialogOpen: false,
    cloningSubscription: null,
    cloneDialogOpen: false,
    handleAddSubscription: vi.fn(),
    handleDeleteSubscription: mocks.handleDeleteSubscription,
    handleCloneSubscription: vi.fn(),
    handleEditSubscription: mocks.handleEditSubscription,
    handleTogglePinnedSubscription: mocks.handleTogglePinnedSubscription,
    handleTogglePublicHiddenSubscription: mocks.handleTogglePublicHiddenSubscription,
    handleSaveSubscription: mocks.handleSaveSubscription,
    handleSaveClonedSubscription: vi.fn(),
    handleEditDialogOpenChange: mocks.handleEditDialogOpenChange,
    handleCloneDialogOpenChange: vi.fn(),
  }),
}));

vi.mock("@/modules/subscriptions/application/use-subscription-export", () => ({
  useSubscriptionExport: () => ({
    exportToJSON: mocks.exportToJSON,
    exportToJSONWithSecrets: mocks.exportToJSONWithSecrets,
    exportToCSV: mocks.exportToCSV,
  }),
}));

vi.mock("@/components/import-data-dialog", () => ({
  ImportDataDialogContent: ({ open }: { open: boolean }) => <div data-testid="import-dialog-state">{String(open)}</div>,
}));

vi.mock("@/components/header", () => ({
  Header: ({ subscriptionActions }: { subscriptionActions?: ReactNode }) => (
    <header data-testid="header">
      {mocks.renderHeaderActions ? subscriptionActions : null}
    </header>
  ),
}));

vi.mock("@/components/ai-recognize-subscription-dialog", () => ({
  AIRecognizeSubscriptionDialogContent: ({ open }: { open: boolean }) => (
    <div data-testid="ai-recognition-dialog">
      {String(open)}
    </div>
  ),
}));

vi.mock("@/components/subscription-card", () => ({
  SubscriptionCard: ({
    subscription,
    inheritedReminderDays,
    priceReferenceCurrency,
    onTogglePinned,
    onTogglePublicHidden,
    onViewDetails,
  }: {
    subscription: Subscription;
    inheritedReminderDays: number;
    priceReferenceCurrency: string | null;
    onTogglePinned?: (id: string) => void;
    onTogglePublicHidden?: (id: string) => void;
    onViewDetails?: (id: string) => void;
  }) => (
    <article data-testid="subscription-card">
      {subscription.name}
      <span data-testid="subscription-card-reminder">{inheritedReminderDays}</span>
      <span data-testid="subscription-card-reference">{priceReferenceCurrency ?? "off"}</span>
      <button type="button" onClick={() => onViewDetails?.(subscription.id)}>
        查看 {subscription.name} 的详情
      </button>
      <button type="button" onClick={() => onTogglePinned?.(subscription.id)}>
        置顶 {subscription.name}
      </button>
      <button type="button" onClick={() => onTogglePublicHidden?.(subscription.id)}>
        公开切换 {subscription.name}
      </button>
    </article>
  ),
}));

vi.mock("@/components/subscription-detail-dialog", () => ({
  SubscriptionDetailDialog: ({
    open,
    subscription,
    priceReferenceCurrency,
    onEditSubscription,
  }: {
    open: boolean;
    subscription: Subscription | null;
    priceReferenceCurrency: string | null;
    onEditSubscription?: (subscription: Subscription) => void;
  }) => (
    <div data-testid="subscription-detail-dialog">
      {open && subscription ? (
        <>
          <span>{subscription.name} 详情 {priceReferenceCurrency ?? "off"}</span>
          <button type="button" onClick={() => onEditSubscription?.(subscription)}>
            编辑详情 {subscription.name}
          </button>
        </>
      ) : null}
    </div>
  ),
}));

vi.mock("@/components/add-subscription-dialog", () => ({
  AddSubscriptionDialog: ({ trigger }: { trigger?: ReactNode }) => trigger ?? null,
}));

vi.mock("@/components/edit-subscription-dialog", () => ({
  EditSubscriptionDialog: () => null,
}));

vi.mock("@/components/subscription-dialog", () => ({
  SubscriptionDialog: () => null,
}));

export function mockSubscriptionsPageSettings(timezone = DEFAULT_SUBSCRIPTIONS_PAGE_SETTINGS.settings.timezone) {
  mocks.useSettingsEnvelope.mockReturnValue({
    data: {
      ...DEFAULT_SUBSCRIPTIONS_PAGE_SETTINGS,
      settings: { ...DEFAULT_SUBSCRIPTIONS_PAGE_SETTINGS.settings, timezone },
    },
  });
}

beforeEach(() => {
  mocks.renderHeaderActions = false;
  mocks.useSubscriptionIndex.mockImplementation((filters) =>
    subscriptionIndexQueryFixture(mocks.useInfiniteSubscriptions().subscriptions ?? [], filters));
  mocks.useSubscriptionFacets.mockImplementation(() =>
    subscriptionFacetsQueryFixture(mocks.useInfiniteSubscriptions().subscriptions ?? []));
});


export { mocks };
