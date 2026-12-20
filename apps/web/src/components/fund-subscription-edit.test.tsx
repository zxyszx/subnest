import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useSubscriptionAnalytics } from "@/hooks/use-subscriptions";
import { sharingQueryKeys } from "@/hooks/use-sharing";
import type { SubscriptionFormSubmission } from "@/types/subscription";
import { useFundSubscriptionEdit } from "./fund-subscription-edit";

const service = vi.hoisted(() => ({
  analytics: vi.fn(),
  detail: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/i18n/I18nProvider", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/services/subscription-service", () => ({ subscriptionService: service }));
vi.mock("@/components/edit-subscription-dialog", () => ({
  EditSubscriptionDialog: ({
    subscription,
    onSave,
  }: {
    subscription: SubscriptionFormSubmission | null;
    onSave: (changes: SubscriptionFormSubmission) => Promise<void>;
  }) =>
    subscription && (
      <button onClick={() => void onSave({ ...subscription, paymentMethod: "paypal" })}>
        Save {subscription.name}
      </button>
    ),
}));

function FundsTest() {
  const { data } = useSubscriptionAnalytics();
  const { editSubscription, editDialog } = useFundSubscriptionEdit();
  return (
    <>
      {data?.map((item) => (
        <button key={item.id} onClick={() => editSubscription(item)}>
          {item.name} {item.paymentMethod}
        </button>
      ))}
      {editDialog}
    </>
  );
}

it("edits the selected subscription from its full detail and refreshes the funds data after binding", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sharingQueryKeys.accounts, []);
  const other = { id: "first", name: "One" };
  const target = { id: "second", name: "Two" };
  const detail = { ...target, notes: "Retain these notes" };
  const updated = { ...detail, paymentMethod: "paypal" };
  service.analytics.mockResolvedValueOnce([other, target]).mockResolvedValue([other, updated]);
  service.detail.mockRejectedValueOnce(new Error("temporary")).mockResolvedValue(detail);
  service.update.mockResolvedValue(updated);

  render(
    <QueryClientProvider client={client}>
      <FundsTest />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Two" }));
  fireEvent.click(await screen.findByRole("button", { name: "system.retry" }));
  fireEvent.click(await screen.findByRole("button", { name: "Save Two" }));
  await waitFor(() => expect(service.update).toHaveBeenCalledWith("second", updated));
  expect(await screen.findByRole("button", { name: "Two paypal" })).toBeVisible();
  expect(client.getQueryState(sharingQueryKeys.accounts)?.isInvalidated).toBe(true);
});
