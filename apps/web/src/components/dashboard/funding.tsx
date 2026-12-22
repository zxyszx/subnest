import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { apiFetch } from "@/lib/api-client";
import { fundsResponse, planFunds } from "@/lib/funds";
import { addDateOnly } from "@/lib/time/date-only";
import type { SubscriptionCollectionItem } from "@/types/subscription";

export function useDashboardFunding(
  subscriptions: SubscriptionCollectionItem[],
  today: string,
  days: number,
) {
  const query = useQuery({
    queryKey: ["funds"],
    queryFn: ({ signal }) => apiFetch("/api/app/funds", fundsResponse, { signal }),
    refetchOnMount: "always",
  });
  const forecast = useMemo(() => {
    const deficits = new Map<string, number>();
    const rows = planFunds(
      subscriptions,
      query.data?.accounts ?? [],
      today,
      false,
      addDateOnly(today, { days }),
    );
    const short = rows.filter((row) => row.first);
    for (const row of short) {
      for (const charge of row.charges) {
        if (charge.remaining !== null && charge.remaining < 0) {
          deficits.set(charge.subscription.id + ":" + charge.date, -charge.remaining);
        }
      }
    }
    return { deficits, shortCount: short.length };
  }, [subscriptions, today, days, query.data]);
  return { ...forecast, failed: query.isError };
}
