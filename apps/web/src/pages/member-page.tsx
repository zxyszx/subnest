import { sharingPlatformLogo } from "@/lib/sharing-platform-logo";
import { useEffect, useState, useRef } from "react";
import { useLocation } from "react-router";
import { CalendarDays, Clock3, Mail, ShieldCheck, ChevronRight, RefreshCw, Copy, Eye, EyeOff } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { useSystemColorScheme } from "@/hooks/use-system-color-scheme";
import { copyTextToClipboard } from "@/shared/browser/clipboard";
import { ApiError } from "@/lib/api-client";
import { memberAccess, memberPage } from "@/services/member-service";
import { SubscriptionLogo } from "@/components/subscription-logo";
import { daysBetweenDateOnly } from "@/lib/time/date-only";
import { useRouteReady } from "@/components/route-progress";

export default function MemberPage() {
  const { hash } = useLocation();
  useSystemColorScheme();
  useRouteReady();
  return <Portfolio key={hash} token={hash.slice(1)} />;
}
function Portfolio({ token }: { token: string }) {
  const { t } = useI18n();
  const [data, setData] = useState<Awaited<ReturnType<typeof memberPage>> | null>();
  const [revision, refreshPage] = useState(0);
  const [failure, setFailure] = useState<
    "sharing.memberInvalid" | "error.tooManyAttempts" | "sharing.memberUnavailable"
  >("sharing.memberInvalid");
  const refreshNow = () => {
    setData(undefined);
    refreshPage((n) => n + 1);
  };
  useEffect(() => {
    if (
      !/^(?:[a-zA-Z0-9_-]{12}|[a-zA-Z0-9_-]{43}|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.test(
        token,
      )
    ) {
      setData(null);
      return;
    }
    let controller: AbortController | undefined;
    let invalid = false;
    const refresh = () => {
      if (invalid || document.hidden) return;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      void memberPage(token, request.signal).then(
        (value) => {
          if (!request.signal.aborted) setData(value);
        },
        (error: unknown) => {
          if (request.signal.aborted) return;
          invalid = error instanceof ApiError && error.status === 404;
          setFailure(
            invalid
              ? "sharing.memberInvalid"
              : error instanceof ApiError && error.status === 429
                ? "error.tooManyAttempts"
                : "sharing.memberUnavailable",
          );
          setData(null);
        },
      );
    };
    const visibility = () => {
      if (document.hidden) {
        controller?.abort();
        if (!invalid) setData(undefined);
      } else refresh();
    };
    document.addEventListener("visibilitychange", visibility);
    refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      controller?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", refresh);
    };
  }, [token, revision]);
  const labels = {
    active: "sharing.active",
    expired: "sharing.memberExpired",
    future: "sharing.memberFuture",
    paused: "sharing.paused",
    archived: "sharing.memberOld",
  } as const;
  const [selected, setSelected] = useState("");
  const items = data?.items ?? [];
  const current =
    items.find((item) => item.id === selected) ?? items.find((item) => item.status === "active") ?? items[0];
  const days = current?.today && current.end ? daysBetweenDateOnly(current.today, current.end) : undefined;
  const method = current?.status === "active" ? current.method : undefined;
  return (
    <main className="mx-auto min-h-dvh max-w-5xl px-4 py-7 sm:px-8 sm:py-12">
      <header className="mb-6 flex items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight">{t("sharing.memberPortal")}</h1>
        {items.length > 0 && (
          <span className="rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold text-primary">
            {items.length}
          </span>
        )}
        <button
          type="button"
          className="ml-auto inline-flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm hover:bg-muted"
          onClick={refreshNow}
        >
          <RefreshCw className="size-4" />
          {t("notification.refresh")}
        </button>
      </header>
      {!current ? (
        <p role="status">
          {t(data === undefined ? "common.loading" : data === null ? failure : "sharing.memberNoSubscriptions")}
        </p>
      ) : (
        <div className="grid items-start gap-5 md:grid-cols-[minmax(15rem,2fr)_minmax(0,3fr)]">
          <div className="flex snap-x gap-3 overflow-x-auto p-1 md:grid md:overflow-visible">
            {items.map((item) => {
              const active = current.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  aria-controls="member-details"
                  onClick={() => setSelected(item.id)}
                  className="flex w-full min-w-0 shrink-0 snap-start items-center gap-4 rounded-xl border bg-card p-4 text-left shadow-sm transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary/10 max-md:not-only:w-[85%]"
                >
                  <span aria-hidden="true" className="relative">
                    <SubscriptionLogo name={item.platform} logo={sharingPlatformLogo(item.platform)} />
                    {item.accountNumber != null && (
                      <span className="absolute -top-2 -right-2 min-w-5 rounded-full bg-primary px-1 text-center text-xs leading-5 font-bold text-primary-foreground ring-2 ring-card">
                        {item.accountNumber}
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate">{item.platform}</strong>
                    <span className="block truncate text-sm text-muted-foreground">
                      {item.status === "active"
                        ? item.loginAccount || item.accountHint || t(labels[item.status])
                        : t(labels[item.status])}
                    </span>
                    {item.number != null && (
                      <span className="text-xs text-muted-foreground">
                        {t("sharing.seatNumber")} {item.number}
                      </span>
                    )}
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className={active ? "size-4 shrink-0 text-primary" : "size-4 shrink-0 text-muted-foreground"}
                  />
                </button>
              );
            })}
          </div>
          <article
            id="member-details"
            aria-live="polite"
            className="min-w-0 rounded-2xl border bg-card p-5 shadow-sm sm:p-7"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-3">
                <span aria-hidden="true" className="shrink-0">
                  <SubscriptionLogo
                    size="sm"
                    name={current.platform}
                    logo={sharingPlatformLogo(current.platform)}
                  />
                </span>
                <h2 className="min-w-0 text-lg font-semibold wrap-anywhere sm:text-xl">
                  {current.platform} {current.accountNumber != null && "#" + current.accountNumber}
                </h2>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-medium ${current.status === "expired" ? "bg-destructive/10 text-destructive" : current.status === "active" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-muted"}`}
              >
                {t(
                  current.leaveAtExpiry && current.status === "active"
                    ? "sharing.leaveAtExpiry"
                    : labels[current.status],
                )}
              </span>
            </div>
            <dl className="mt-4 divide-y text-sm">
              <Credentials
                key={JSON.stringify([
                  current.version,
                  current.id,
                  current.number,
                  current.accountNumber,
                  current.status,
                  current.loginAccount,
                  revision,
                ])}
                token={token}
                item={current}
                onChanged={refreshNow}
              />
              {current.number != null && (
                <div className="flex justify-between gap-3 py-3">
                  <dt className="text-muted-foreground">{t("sharing.seatNumber")}</dt>
                  <dd>{current.number}</dd>
                </div>
              )}
              {current.start && (
                <div className="flex justify-between gap-3 py-3">
                  <dt className="text-muted-foreground">{t("sharing.startDate")}</dt>
                  <dd>{current.start}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3 py-3">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <CalendarDays className="size-4" />
                  {t("sharing.memberEnd")}
                </dt>
                <dd>{current.end || "—"}</dd>
              </div>
              {(current.status === "active" || current.status === "expired") &&
                days !== undefined &&
                (current.status !== "expired" || days < 0) && (
                  <div className="flex flex-wrap justify-between gap-2 py-3">
                    <dt className="flex items-center gap-2 text-muted-foreground">
                      <Clock3 className="size-4" />
                      {t("sharing.remainingTime")}
                    </dt>
                    <dd
                      className={
                        current.status === "expired"
                          ? "font-semibold text-destructive"
                          : "font-semibold text-primary"
                      }
                    >
                      {t(current.status === "expired" ? "sharing.expiredDays" : "sharing.remainingDays", {
                        days: Math.abs(days),
                      })}
                    </dd>
                  </div>
                )}
            </dl>
            {current.status === "active" && (!method || method === "none") && (
              <p className="mt-4 flex justify-between gap-2 rounded-lg bg-muted/60 p-4 text-sm">
                <span>{t("sharing.verificationMethod")}</span>
                <span className="text-muted-foreground">{t("sharing.memberNotConfigured")}</span>
              </p>
            )}
            {method && method !== "none" && (
              <section className="mt-4 space-y-2 rounded-lg bg-muted/60 p-4">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  {method === "email" ? <Mail className="size-4" /> : <ShieldCheck className="size-4" />}
                  {t(method === "email" ? "sharing.emailMethod" : "sharing.totpMethod")}
                </h3>
                <Verification
                  key={JSON.stringify([
                    current.version,
                    current.id,
                    current.accountNumber,
                    current.number,
                    method,
                    revision,
                  ])}
                  token={token}
                  item={current}
                  onChanged={refreshNow}
                  method={method}
                />
              </section>
            )}
          </article>
        </div>
      )}
    </main>
  );
}

type Item = Awaited<ReturnType<typeof memberPage>>["items"][number];
const actionClass =
  "inline-flex shrink-0 items-center gap-1 rounded-md p-2 text-primary hover:bg-primary/10 disabled:opacity-50 [&_svg]:size-4";
function changed(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.status === 409 || (error.status === 404 && error.message.startsWith("LINK_UNAVAILABLE")))
  );
}
function Credentials({ token, item, onChanged }: { token: string; item: Item; onChanged: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!password) return;
    const timer = setTimeout(() => setPassword(""), 20000);
    return () => clearTimeout(timer);
  }, [password]);
  const active = item.status === "active";
  const login = item.loginAccount;
  async function copy(value: string) {
    const result = await copyTextToClipboard(value);
    setNotice(t(result.ok ? "sharing.copySuccess" : "sharing.copyFailed"));
  }
  async function read(copyOnly: boolean, field: "account" | "password" = "password") {
    request.current?.abort();
    const c = new AbortController();
    request.current = c;
    setNotice("");
    try {
      const value = (await memberAccess(token, item, field, c.signal))[
        field === "account" ? "loginAccount" : "password"
      ];
      if (c.signal.aborted) return;
      if (!value) throw Error();
      if (copyOnly) await copy(value);
      else setPassword(value);
    } catch (err) {
      if (c.signal.aborted) return;
      setPassword("");
      if (changed(err)) onChanged();
      else setNotice(t("sharing.memberUnavailable"));
    }
  }
  return (
    <>
      {(login || item.accountHint) && (
        <div className="flex items-center justify-between gap-3 py-2">
          <dt className="shrink-0 text-muted-foreground">{t("sharing.loginAccount")}</dt>
          <dd className="flex min-w-0 items-center gap-1">
            <span className="wrap-anywhere">{login || item.accountHint}</span>
            {active && login && (
              <button
                className={actionClass}
                aria-label={t("sharing.copyAccount")}
                onClick={() => void read(true, "account")}
              >
                <Copy />
              </button>
            )}
          </dd>
        </div>
      )}
      {(!active || item.hasPassword) && (
        <div className="flex flex-wrap items-center justify-between gap-2 py-2">
          <dt className="text-muted-foreground">{t("sharing.password")}</dt>
          <dd className="flex min-w-0 items-center gap-1">
            <span className="font-mono wrap-anywhere">{password || "********"}</span>
            {active && (
              <>
                <button
                  className={actionClass}
                  aria-label={t(password ? "sharing.hidePassword" : "sharing.showPassword")}
                  onClick={() => (password ? setPassword("") : void read(false))}
                >
                  {password ? <EyeOff /> : <Eye />}
                </button>
                <button
                  className={actionClass}
                  aria-label={t("sharing.copyPassword")}
                  onClick={() => void read(true)}
                >
                  <Copy />
                </button>
              </>
            )}
          </dd>
        </div>
      )}
      {notice && (
        <div role="status" className="text-right text-xs">
          {notice}
        </div>
      )}
    </>
  );
}

function MailboxInfo({ token, item }: { token: string; item: Item }) {
  const { t } = useI18n();
  const [info, setInfo] = useState<{ address: string; folders: string[] } | null>();
  const { id, version } = item;
  useEffect(() => {
    const c = new AbortController();
    void memberAccess(token, { id, version }, "mailbox", c.signal).then(
      (value) => {
        if (!c.signal.aborted)
          setInfo(
            value.mailboxAddress && value.folderNames?.length
              ? { address: value.mailboxAddress, folders: value.folderNames }
              : null,
          );
      },
      () => {
        if (!c.signal.aborted) setInfo(null);
      },
    );
    return () => c.abort();
  }, [token, id, version]);
  if (info === undefined) return <p aria-busy="true">…</p>;
  if (!info) return <p role="status">{t("sharing.memberUnavailable")}</p>;
  return (
    <div className="space-y-1">
      <p>{info.address}</p>
      <p>
        <span className="text-muted-foreground">{t("sharing.authorizedFolders")} </span>
        {info.folders.join(" · ")}
      </p>
    </div>
  );
}
function Verification({
  token,
  item,
  method,
  onChanged,
}: {
  token: string;
  item: Item;
  onChanged: () => void;
  method: "email" | "totp";
}) {
  const { t } = useI18n();
  const [result, setResult] = useState<Awaited<ReturnType<typeof memberAccess>>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(
      () => setResult(undefined),
      result.validUntil ? Math.max(0, Date.parse(result.validUntil) - Date.now()) : 60000,
    );
    return () => clearTimeout(timer);
  }, [result]);
  async function load(id = "") {
    request.current?.abort();
    const c = new AbortController();
    request.current = c;
    setBusy(true);
    setError(false);
    setResult(undefined);
    try {
      const value = await memberAccess(token, item, method, c.signal, id);
      if (!c.signal.aborted) setResult(value);
    } catch (err) {
      if (c.signal.aborted) return;
      if (changed(err)) onChanged();
      else setError(true);
    } finally {
      if (!c.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className="space-y-2 text-sm wrap-anywhere">
      {method === "email" && <MailboxInfo token={token} item={item} />}
      <button disabled={busy} onClick={() => void load()} className={actionClass}>
        <RefreshCw className={busy ? "animate-spin" : ""} />
        {t(method === "email" ? "sharing.memberRead" : "sharing.memberCode")}
      </button>
      {error && <p role="alert">{t("sharing.memberUnavailable")}</p>}
      {result?.code && (
        <output className="block select-all font-mono text-2xl tracking-widest">{result.code}</output>
      )}
      {result?.items?.length === 0 && <p>{t("sharing.memberMailEmpty")}</p>}
      {result?.items?.map((m) => (
        <button
          key={m.id}
          className="block w-full rounded-md bg-card p-3 text-left hover:underline"
          onClick={() => void load(m.id)}
        >
          {m.subject || m.id}
          <span className="block text-xs text-muted-foreground">{m.snippet}</span>
        </button>
      ))}
      {result?.subject && <strong className="block">{result.subject}</strong>}
      {(result?.bodyText || result?.bodyHtml) && (
        <p className="max-h-72 overflow-auto whitespace-pre-wrap">
          {result.bodyText || result.bodyHtml?.replace(/<[^>]*>/g, " ")}
        </p>
      )}
    </div>
  );
}
