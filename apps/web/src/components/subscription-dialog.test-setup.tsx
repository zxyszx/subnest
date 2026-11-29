// 订阅弹窗测试覆盖新增/编辑状态机、默认货币同步和 date-only 自动推算边界。
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, vi } from "vitest";
import { assertDateOnly } from "@/lib/time/date-only";
import { subscriptionCycleFixture, type SubscriptionFixtureOverrides } from "@/test/subscription-fixtures";
import type { Subscription } from "@/types/subscription";
import { preloadSubscriptionDialog } from "./subscription-dialog";

const mocks = vi.hoisted(() => ({
  logoPickerProps: null as null | { value?: string; serviceName?: string },
  config: {
    categories: [{ id: "productivity", value: "productivity", labels: { "zh-CN": "效率工具", "en-US": "Productivity" } }],
    statuses: [{ id: "active", value: "active", labels: { "zh-CN": "活跃", "en-US": "Active" } }],
    paymentMethods: [{ id: "alipay", value: "alipay", labels: { "zh-CN": "支付宝", "en-US": "Alipay" } }],
    currencies: [
      { id: "CNY", value: "CNY", labels: { "zh-CN": "¥ 人民币 (CNY)", "en-US": "¥ Chinese Yuan (CNY)" }, enabled: true },
      { id: "USD", value: "USD", labels: { "zh-CN": "$ 美元 (USD)", "en-US": "$ US Dollar (USD)" }, enabled: true },
      { id: "EUR", value: "EUR", labels: { "zh-CN": "€ 欧元 (EUR)", "en-US": "€ Euro (EUR)" }, enabled: true },
    ],
  },
}));
const FIXED_DIALOG_NOW = new Date("2026-06-01T12:00:00.000Z");

vi.mock("@/contexts/CustomConfigContext", () => ({
  useCustomConfigState: () => ({ config: mocks.config }),
}));

vi.mock("@/hooks/use-settings", () => ({
  useSettings: () => ({
    data: { defaultCurrency: "USD", notificationReminderDays: 5 },
  }),
}));

vi.mock("@/hooks/use-exchange-rates", () => ({
  useExchangeRates: () => ({
    convert: (amount: number) => amount,
  }),
}));

vi.mock("@/components/logo-picker", () => ({
  LogoPicker: (props: { value?: string; serviceName?: string }) => {
    mocks.logoPickerProps = props;
    return null;
  },
}));

vi.mock("@/services/newszxcn-service", () => ({
  newszxcnService: {
    mailboxes: vi.fn().mockResolvedValue({ items: [] }),
    links: vi.fn().mockResolvedValue({ links: [] }),
  },
}));

beforeAll(async () => {
  Element.prototype.hasPointerCapture ??= vi.fn(() => false);
  Element.prototype.setPointerCapture ??= vi.fn();
  Element.prototype.releasePointerCapture ??= vi.fn();
  await preloadSubscriptionDialog();
});

beforeEach(() => {
  mocks.logoPickerProps = null;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(FIXED_DIALOG_NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

export function setupUser() {
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}

export function makeSubscription(overrides: SubscriptionFixtureOverrides<Subscription> = {}): Subscription {
  return {
    id: "sub-1",
    name: "Critical SaaS",
    logo: undefined,
    price: "99",
    currency: "USD",
    category: "productivity",
    status: "active",
    publicHidden: false,
    paymentMethod: "alipay",
    startDate: assertDateOnly("2026-05-14"),
    nextBillingDate: assertDateOnly("2026-06-13"),
    autoRenew: false,
    autoCalculateNextBillingDate: false,
    trialEndDate: undefined,
    website: undefined,
    notes: undefined,
    reminderDays: 3,
    tags: [],
    repeatReminderEnabled: true,
    repeatReminderInterval: "1h",
    repeatReminderWindow: "72h",
    extra: {},
    pinned: false,
    ...overrides,
    ...subscriptionCycleFixture(overrides),
  };
}


export { mocks };
