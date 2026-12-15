import { ApiError } from "@/lib/api-client";
import { useEffect, useState } from "react";
import { BadgeInfo, CalendarClock, Check, Copy, Eye, EyeOff, KeyRound, RefreshCw, ShieldCheck, UserRound } from "lucide-react";
import { useParams } from "react-router";
import { SubscriptionLogo } from "@/components/subscription-logo";
import { toast } from "@/components/ui/sonner";
import { copyTextToClipboard } from "@/shared/browser/clipboard";
import { onlineTotpService } from "@/services/online-totp-service";
import { useI18n } from "@/i18n/I18nProvider";
import type { z } from "zod";
import type { onlineTotpPublicPayloadSchema } from "@renewlet/shared/schemas/online-totp";
import { onlineTotpCopy } from "@/pages/online-totp-copy";
import { useSystemColorScheme } from "@/hooks/use-system-color-scheme";

type PublicAccount = z.infer<typeof onlineTotpPublicPayloadSchema>;

export default function PublicOnlineTotpPage() {
  useSystemColorScheme();
  const { t, locale } = useI18n();
  const text = onlineTotpCopy(locale);
  const { shareKey = "" } = useParams();
  const [account, setAccount] = useState<PublicAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [accessMessage, setAccessMessage] = useState("");
  const [now, setNow] = useState(0);
  const [copied, setCopied] = useState<"code" | "account" | "password" | "additional" | null>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);

  const [attempt, setAttempt] = useState(0);
  const [temporary, setTemporary] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    let expires = 0;
    let failures = 0;
    let transient = false;
    let retryAt = 0;
    async function load() {
      if (pending || controller.signal.aborted) return;
      pending = true;
      setLoading(true);
      setError(false);
      try {
        const data = await onlineTotpService.publicAccount(shareKey, controller.signal);
        if (controller.signal.aborted) return;
        expires = Date.parse(data.validUntil);
        if (expires <= Date.now()) throw new Error("Expired response");
        failures = 0;
        retryAt = 0;
        setNow(Date.now());
        setAccount(data);
      } catch (cause) {
        if (controller.signal.aborted) return;
        const status = cause instanceof ApiError ? cause.status : 0;
        transient = !status || status === 408 || status >= 500;
        failures++;
        retryAt = transient && failures <= 3 ? Date.now() + 2000 * 2 ** (failures - 1) : Infinity;
        setTemporary(transient);
        setAccessMessage(status === 429 ? text.rateLimited : cause instanceof ApiError && cause.code === "SHARING_SEAT_PAUSED" ? "已停用" : cause instanceof ApiError && cause.code === "SHARING_SEAT_EXPIRED" ? "续费已到期，请联系管理员续费" : "");
        setError(true);
        setAccount(null);
      } finally {
        pending = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    function tick() {
      if (document.hidden) return;
      const time = Date.now();
      setNow(time);
      if (time >= expires && time >= retryAt) void load();
    }
    function reconnect() {
      if (transient && failures && !document.hidden) void load();
      else tick();
    }
    void load();
    const timer = window.setInterval(tick, 1000);
    window.addEventListener("online", reconnect);
    window.addEventListener("pageshow", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("online", reconnect);
      window.removeEventListener("pageshow", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [shareKey, attempt, text.rateLimited]);

  const copyValue = async (value: string, target: "code" | "account" | "password" | "additional") => {
    const result = await copyTextToClipboard(value);
    if (result.ok) {
      setCopied(target);
      window.setTimeout(() => setCopied((current) => current === target ? null : current), 2_000);
      toast.success(t("sharing.copySuccess"));
    } else toast.error(t("sharing.copyFailed"));
  };
  const copyCode = async () => { if (account && Date.now() < Date.parse(account.validUntil)) await copyValue(account.code, "code"); };

  if (error) {
    return <main className="grid min-h-svh grid-cols-1 place-items-center bg-background p-6 text-foreground"><section className="max-w-md text-center"><ShieldCheck className="mx-auto h-10 w-10 text-muted-foreground" /><h1 className="mt-4 text-xl font-semibold">{temporary ? text.connectionFailed : accessMessage || text.publicUnavailable}</h1>{!temporary && !accessMessage && <p className="mt-2 text-sm text-muted-foreground">{text.publicUnavailableHint}</p>}
      {temporary && <button type="button" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 text-primary-foreground" onClick={() => setAttempt(value => value + 1)}><RefreshCw className="size-4" />{text.retryLoad}</button>}</section></main>;
  }

  const seconds = account ? Math.max(0, Math.ceil((Date.parse(account.validUntil) - now) / 1_000)) : 0;
  const showServiceName = account?.serviceName && account.serviceName.trim().toLocaleLowerCase() !== account.platformName.trim().toLocaleLowerCase();
  return <main className="grid min-h-svh grid-cols-1 place-items-center overflow-y-auto bg-muted/30 px-4 py-8 text-foreground touch-pan-y sm:p-6">
    <section className="w-full min-w-0 max-w-lg rounded-xl border bg-card p-4 shadow-sm sm:p-7">
      {loading || !account ? <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground"><RefreshCw className="mr-2 h-4 w-4 animate-spin" />{text.publicLoading}</div> : <>
        <div className="flex items-center gap-3 border-b pb-4"><div className="relative shrink-0"><SubscriptionLogo name={account.platformName} logo={account.logo} size="md" /><span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full border-2 border-card bg-primary px-1 text-[10px] font-semibold text-primary-foreground">{account.accountNumber}</span></div><div className="min-w-0 flex-1"><p className="text-xs font-medium text-muted-foreground">{text.publicTitle}</p><h1 className="mt-0.5 wrap-anywhere text-xl font-semibold">{account.platformName}{account.seat ? ` · ${t("sharing.inboxSeat", { number: account.seat.number })}` : ""}</h1>{account.seat ? <p className="truncate text-sm text-muted-foreground">{account.seat.memberName}</p> : showServiceName ? <p className="truncate text-sm text-muted-foreground">{account.serviceName}</p> : null}</div></div>
        <button type="button" aria-label={text.copyCode} className="mt-4 block w-full rounded-lg border bg-muted/25 px-4 py-5 text-center transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-6 sm:py-6" onClick={() => void copyCode()}>
          <p className="font-mono text-4xl font-bold tabular-nums tracking-normal sm:text-5xl">{account.code.slice(0, 3)} {account.code.slice(3)}</p>
          <div className="mx-auto mt-5 h-2 max-w-72 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-[width] duration-1000" style={{ width: `${Math.max(0, Math.min(100, seconds / 30 * 100))}%` }} /></div>
          <p className="mt-3 text-xs tabular-nums text-muted-foreground">{text.publicHint} · {text.remaining(seconds)}</p>
          <span className="mt-4 inline-flex min-h-9 items-center gap-2 rounded-md bg-primary/10 px-3 text-sm font-medium text-primary">{copied === "code" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied === "code" ? t("sharing.copySuccess") : text.copyCode}</span>
        </button>
        <div className="mt-3 flex min-h-12 w-full items-center gap-3 rounded-lg border bg-secondary/30 px-3"><UserRound className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1"><span className="block text-xs text-muted-foreground">{text.account}</span><span className="block truncate text-sm font-medium text-foreground">{account.account}</span></span><button type="button" className="inline-flex h-9 w-18 shrink-0 items-center justify-end gap-1.5 rounded-md px-2 text-xs font-medium text-primary hover:bg-primary/10" onClick={() => void copyValue(account.account, "account")} aria-label={t("sharing.copyAccount")}>{copied === "account" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied === "account" ? t("sharing.copySuccess") : text.copy}</button></div>
        {account.password ? <div className="mt-2 flex min-h-12 items-center gap-3 rounded-lg border bg-secondary/30 px-3"><KeyRound className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1"><span className="block text-xs text-muted-foreground">{t("sharing.password")}</span><span className="block truncate text-sm font-medium text-foreground">{passwordVisible ? account.password : "••••••••"}</span></span><button type="button" className="grid h-9 w-9 shrink-0 place-items-center rounded-md hover:bg-muted" onClick={() => setPasswordVisible((value) => !value)} aria-label={t(passwordVisible ? "sharing.hidePassword" : "sharing.showPassword")}>{passwordVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button><button type="button" className="inline-flex h-9 w-18 shrink-0 items-center justify-end gap-1.5 rounded-md px-2 text-xs font-medium text-primary hover:bg-primary/10" onClick={() => void copyValue(account.password!, "password")} aria-label={t("sharing.copyPassword")}>{copied === "password" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied === "password" ? t("sharing.copySuccess") : text.copy}</button></div> : null}
        {account.additionalCredential ? <button type="button" className="mt-2 flex min-h-12 w-full items-center gap-3 rounded-lg border bg-secondary/30 px-3 text-left hover:bg-muted/40" onClick={() => void copyValue(account.additionalCredential!.value, "additional")}><BadgeInfo className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1"><span className="block truncate text-xs text-muted-foreground">{account.additionalCredential.name}</span><span className="block truncate text-sm font-medium text-foreground">{account.additionalCredential.value}</span></span><span className="inline-flex h-9 w-18 shrink-0 items-center justify-end gap-1.5 rounded-md px-2 text-xs font-medium text-primary">{copied === "additional" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied === "additional" ? t("sharing.copySuccess") : text.copy}</span></button> : null}
        {account.seat?.expiresAt ? <div className="mt-2 flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm"><CalendarClock className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="text-muted-foreground">{t("sharing.expiresAt")}</span><span className="ml-auto font-medium tabular-nums">{account.seat.expiresAt}</span></div> : null}
      </>}
    </section>
  </main>;
}
