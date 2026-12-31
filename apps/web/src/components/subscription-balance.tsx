import { useContext } from "react";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { useI18n } from "@/i18n/I18nProvider";
import { apiFetch } from "@/lib/api-client";
import { fundsResponse, scale } from "@/lib/funds";

type BalanceProps = { method: string; currency: string };

export function SubscriptionBalance(props: BalanceProps) {
  const client = useContext(QueryClientContext);
  return client ? <BalanceSummary {...props} /> : null;
}

function BalanceSummary({ method, currency }: BalanceProps) {
  const { t, locale } = useI18n();
  const query = useQuery({
    queryKey: ["funds"],
    queryFn: ({ signal }) => apiFetch("/api/app/funds", fundsResponse, { signal }),
    refetchOnMount: "always",
  });
  const account = query.data?.accounts.find(a => a.method === method && a.currency === currency);
  const format = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(value / scale);
  return (
    <div role="status" className="grid gap-1 rounded-lg bg-secondary/50 px-3 py-2 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
        <span>{t("funds.balance")} · {currency}</span>
        <strong className="text-sm text-foreground">
          {query.isError ? t("funds.error") : query.isPending ? t("funds.loading")
            : account ? format(account.balance) : t("funds.unrecorded")}
        </strong>
      </div>
      {account && !query.isError && account.reserve > 0 && <span>{t("funds.reserve")} · {format(account.reserve)}</span>}
      <p>{t("funds.intro")}</p>
    </div>
  );
}
