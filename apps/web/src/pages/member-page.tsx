import "./member-portal.css";
import { PRODUCT_NAME } from "@/lib/product-brand";
import { MemberInbox, CodeCopy } from "./member-inbox";
import { sharingPlatformLogo } from "@/lib/sharing-platform-logo";
import { useEffect, useState, useRef } from "react";
import { useLocation } from "react-router";
import {
  CalendarDays,
  ChevronDown,
  KeyRound,
  UserRound,
  Layers3,
  Armchair,
  Folder,
  ShieldCheck,
  ChevronRight,
  RefreshCw,
  Copy,
  Eye,
  EyeOff,
} from "lucide-react";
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
  const [expanded, setExpanded] = useState("");
  const [selected, setSelected] = useState("");
  const items = data?.items ?? [];
  const current =
    items.find((item) => item.id === selected) ?? items.find((item) => item.status === "active") ?? items[0];
  const days = current?.today && current.end ? daysBetweenDateOnly(current.today, current.end) : undefined;
  const method = current?.status === "active" ? current.method : undefined;
  return (
    <main className="member-portal">
      <header className="portal-bar">
        <div className="portal-width flex items-center gap-3">
          <span className="portal-mark">
            <Layers3 size={22} />
          </span>
          <strong className="text-xl tracking-tight">{PRODUCT_NAME}</strong>
          <h1 className="border-l pl-3 text-sm font-medium text-muted-foreground">{t("sharing.memberPortal")}</h1>
          <button className="portal-refresh ml-auto" onClick={refreshNow} aria-label={t("notification.refresh")}>
            <RefreshCw className="size-4" />
            <span className="hidden sm:block">{t("notification.refresh")}</span>
          </button>
        </div>
      </header>
      <div className={`portal-width portal-body ${items.length === 1 ? "portal-single" : ""}`}>
        {!current ? (
          <p role="status">
            {t(data === undefined ? "common.loading" : data === null ? failure : "sharing.memberNoSubscriptions")}
          </p>
        ) : (
          <div
            className={`portal-shell grid grid-cols-1 ${items.length > 1 ? "lg:grid-cols-[24%_minmax(0,1fr)]" : ""}`}
          >
            {items.length > 1 && (
              <nav
                aria-label={t("subscriptions.title")}
                className="portal-nav flex snap-x overflow-x-auto lg:block lg:max-h-[75dvh] lg:overflow-y-auto"
              >
                <h2 className="hidden items-center justify-between px-3 pb-5 text-base font-semibold lg:flex">
                  {t("subscriptions.title")}
                  <span className="portal-count">{items.length}</span>
                </h2>
                {items.map((item) => {
                  const active = current.id === item.id;
                  const remaining = item.today && item.end ? daysBetweenDateOnly(item.today, item.end) : undefined;
                  const repeated = items.some(
                    (other) =>
                      other.id !== item.id &&
                      other.platform === item.platform &&
                      other.accountNumber === item.accountNumber,
                  );
                  return (
                    <button
                      key={item.id}
                      aria-pressed={active}
                      aria-controls="member-details"
                      onClick={(event) => {
                        setExpanded("");
                        setSelected(item.id);
                        event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
                      }}
                      className={`portal-tab flex flex-1 snap-start flex-col items-center gap-1 lg:w-full lg:flex-row lg:gap-3 lg:text-left ${items.length > 4 ? "min-w-22" : "min-w-0"}`}
                    >
                      <span className="relative shrink-0">
                        <SubscriptionLogo
                          size="sm"
                          className="border-0 bg-transparent shadow-none max-lg:size-8"
                          name={item.platform}
                          logo={sharingPlatformLogo(item.platform)}
                        />
                        {item.accountNumber != null && (
                          <span className="absolute -top-1 -right-2 rounded-full bg-primary px-1 text-[10px] text-primary-foreground lg:hidden">
                            {item.accountNumber}
                          </span>
                        )}
                      </span>
                      <span className="min-w-0 max-w-full">
                        <strong className="block truncate text-xs font-semibold lg:text-base">
                          {item.platform}{" "}
                          {item.accountNumber != null && (
                            <span className="hidden lg:inline">#{item.accountNumber}</span>
                          )}
                        </strong>
                        <span
                          className={`text-xs text-muted-foreground lg:mt-1 lg:block lg:text-sm ${repeated ? "block" : "hidden"}`}
                        >
                          {item.number != null && (
                            <>
                              {t("sharing.seatNumber")} {item.number}
                              <span className="hidden lg:inline"> · </span>
                            </>
                          )}
                          <span className="hidden lg:inline">
                            {item.status === "active" && remaining !== undefined && remaining >= 0
                              ? t("sharing.remainingDays", { days: remaining })
                              : t(labels[item.status])}
                          </span>
                        </span>
                      </span>
                      <ChevronRight className="ml-auto hidden size-4 shrink-0 text-muted-foreground lg:block" />
                    </button>
                  );
                })}
              </nav>
            )}
            <article id="member-details" className="portal-details min-w-0">
              <div className="portal-pass">
                <svg className="portal-orbit" aria-hidden="true" viewBox="0 0 540 200" fill="none">
                  {Array.from({ length: 15 }, (_, i) => (
                    <ellipse
                      key={i}
                      cx="266"
                      cy="108"
                      rx="240"
                      ry={40 + i * 3}
                      transform={`rotate(${-42 + i * 3} 266 108)`}
                      stroke="currentColor"
                      strokeWidth="0.8"
                    />
                  ))}
                </svg>
                <div className="relative flex flex-wrap items-center gap-3 md:gap-5">
                  <SubscriptionLogo
                    size="md"
                    className="portal-logo shrink-0 border-0 shadow-none"
                    name={current.platform}
                    logo={sharingPlatformLogo(current.platform)}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 lg:gap-5">
                      <h2 className="text-xl font-semibold tracking-tight wrap-anywhere lg:text-3xl">
                        {current.platform} {current.accountNumber != null && "#" + current.accountNumber}
                      </h2>
                      <span className="portal-status" data-state={current.status}>
                        {t(
                          current.leaveAtExpiry && current.status === "active"
                            ? "sharing.leaveAtExpiry"
                            : labels[current.status],
                        )}
                      </span>
                    </div>
                    {current.number != null && (
                      <p className="mt-1 flex items-center gap-1.5 text-sm">
                        <Armchair size={16} />
                        {t("sharing.seatNumber")} {current.number}
                      </p>
                    )}
                  </div>
                  <div className="portal-expiry flex w-full flex-row-reverse items-center justify-between gap-1 text-xs tabular-nums md:w-auto md:flex-col md:items-end md:text-sm">
                    {current.status === "future" && current.start && (
                      <span>{t("sharing.startDate")} <time>{current.start}</time></span>
                    )}
                    {(current.status === "active" || current.status === "expired") &&
                      days !== undefined &&
                      (current.status !== "expired" || days < 0) && (
                        <strong className="text-sm font-semibold md:text-2xl">
                          {t(current.status === "expired" ? "sharing.expiredDays" : "sharing.remainingDays", {
                            days: Math.abs(days),
                          })}
                        </strong>
                      )}
                    <span>
                      {t("sharing.memberEnd")} <time>{current.end || "—"}</time>
                    </span>
                  </div>
                </div>
              </div>
              <div
                className={`portal-columns grid min-w-0 grid-cols-1 ${current.status === "active" ? "md:grid-cols-[37%_minmax(0,1fr)]" : ""}`}
              >
                <div key={current.id} className="portal-account min-w-0">
                  <h3 className="hidden min-h-9 items-center gap-2 text-lg font-semibold md:flex">
                    <UserRound className="size-5 text-primary" />
                    {t("sharing.accountDetails")}
                  </h3>
                  <button
                    className="flex min-h-12 w-full items-center gap-2 text-sm font-medium md:hidden"
                    aria-expanded={expanded === current.id}
                    aria-controls="account-panel"
                    onClick={() => setExpanded(expanded === current.id ? "" : current.id)}
                  >
                    <KeyRound className="size-4 text-primary" />
                    {t("sharing.accountDetails")}
                    <ChevronDown className={`ml-auto size-4 ${expanded === current.id ? "rotate-180" : ""}`} />
                  </button>
                  <div id="account-panel" className={expanded === current.id ? "" : "hidden md:block"}>
                    <dl className="space-y-2 pb-4 text-sm md:mt-4">
                      <Credentials
                        key={JSON.stringify([
                          current.version,
                          current.id,
                          current.number,
                          current.accountNumber,
                          current.status,
                          current.loginAccount,
                          expanded,
                          revision,
                        ])}
                        token={token}
                        item={current}
                        onChanged={refreshNow}
                      />
                    </dl>
                    <dl className="space-y-3 border-t pt-4 pb-4 text-sm">
                      {current.number != null && (
                        <div className="flex justify-between">
                          <dt className="flex items-center gap-2 text-muted-foreground">
                            <Armchair className="size-4" />
                            {t("sharing.seatNumber")}
                          </dt>
                          <dd>{current.number}</dd>
                        </div>
                      )}
                      {current.start && (
                        <div className="flex justify-between">
                          <dt className="flex items-center gap-2 text-muted-foreground">
                            <CalendarDays className="size-4" />
                            {t("sharing.startDate")}
                          </dt>
                          <dd>{current.start}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                </div>
                {current.status === "active" && (!method || method === "none") && (
                  <p className="portal-channel flex items-start justify-between gap-2 text-sm">
                    <span>{t("sharing.verificationMethod")}</span>
                    <span className="text-muted-foreground">{t("sharing.memberNotConfigured")}</span>
                  </p>
                )}
                {method && method !== "none" && (
                  <section
                    className="portal-channel min-w-0" data-method={method}
                    aria-label={t(method === "email" ? "sharing.emailMethod" : "sharing.totpMethod")}
                  >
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
              </div>
            </article>
          </div>
        )}
      </div>
    </main>
  );
}

type Item = Awaited<ReturnType<typeof memberPage>>["items"][number];
const actionClass =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-primary hover:bg-primary/10 disabled:opacity-50 [&_svg]:size-4";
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
        <div className="space-y-1 py-2">
          <dt className="shrink-0 text-muted-foreground">{t("sharing.loginAccount")}</dt>
          <dd className="flex min-w-0 items-center gap-1 font-medium [&>span]:mr-auto">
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
        <div className="space-y-1 py-2">
          <dt className="text-muted-foreground">{t("sharing.password")}</dt>
          <dd className="flex min-w-0 items-center gap-1 font-medium [&>span]:mr-auto">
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
                <button className={actionClass} aria-label={t("sharing.copyPassword")} onClick={() => void read(true)}>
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

function MailFolders({ token, item }: { token: string; item: Item }) {
  const { t } = useI18n();
  const [info, setInfo] = useState<string[] | null>();
  const { id, version } = item;
  useEffect(() => {
    const c = new AbortController();
    void memberAccess(token, { id, version }, "mailbox", c.signal).then(
      (value) => {
        if (!c.signal.aborted) setInfo(value.folderNames?.length ? value.folderNames : null);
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
    <span className="inline-flex min-w-0 items-center gap-1 text-xs font-medium sm:text-sm">
      <Folder className="size-3.5 shrink-0 text-primary" />
      <span className="wrap-anywhere">{info.join(" · ")}</span>
    </span>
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
  if (method === "email") {
    return (
      <MemberInbox token={token} item={item} onChanged={onChanged}>
        <MailFolders token={token} item={item} />
      </MemberInbox>
    );
  }
  return <AutoTotp token={token} item={item} onChanged={onChanged} />;
}

function AutoTotp({ token, item, onChanged }: { token: string; item: Item; onChanged: () => void }) {
  const { t } = useI18n();
  const { id, version } = item;
  const [result, setResult] = useState<{ code: string; seconds: number } | null>();
  const [retry, setRetry] = useState(0);
  const refresh = useRef(onChanged);
  useEffect(() => {
    refresh.current = onChanged;
  }, [onChanged]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    function retryLater() {
      setResult(null);
      timer = setTimeout(load, Math.min(30000, 2000 * 2 ** Math.min(failures++, 4)));
    }
    async function load() {
      if (controller.signal.aborted || document.hidden) return;
      try {
        const { code, validUntil } = await memberAccess(token, { id, version }, "totp", controller.signal);
        if (controller.signal.aborted) return;
        const until = Date.parse(validUntil ?? "");
        if (!code || !(until > Date.now())) {
          retryLater();
          return;
        }
        failures = 0;
        const tick = () => {
          const left = until - Date.now();
          if (left <= 0) {
            setResult(undefined);
            timer = setTimeout(load, 150);
            return;
          }
          setResult({ code, seconds: Math.ceil(left / 1000) });
          timer = setTimeout(tick, Math.min(1000, left));
        };
        tick();
      } catch (err) {
        if (controller.signal.aborted) return;
        if (changed(err)) refresh.current();
        else if (!(err instanceof ApiError) || err.status === 0 || err.status >= 500) retryLater();
        else {
          setResult(null);
          if (err.status === 429) timer = setTimeout(load, 60000);
        }
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [token, id, version, retry]);

  return (
    <div className="space-y-4 text-sm">
      <h3 className="flex min-h-9 items-center gap-2 text-base font-semibold md:text-lg">
        <ShieldCheck className="size-4 text-primary" />
        {t("sharing.totpMethod")}
      </h3>
      {result ? (
        <div className="mx-auto flex max-w-xs flex-col items-center gap-3 py-2 [&_output]:text-2xl">
          <CodeCopy key={result.code} code={result.code} />
          <div className="flex w-full items-center gap-3 text-xs text-muted-foreground tabular-nums">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className={result.seconds <= 5 ? "h-full bg-orange-500" : "h-full bg-primary"}
                style={{ width: Math.min(100, (result.seconds / 30) * 100) + "%" }}
              />
            </div>
            {result.seconds}s
          </div>
        </div>
      ) : result === null ? (
        <button
          className="min-h-11 text-primary"
          onClick={() => {
            setResult(undefined);
            setRetry((n) => n + 1);
          }}
        >
          {t("system.retry")}
        </button>
      ) : (
        <span role="status">{t("common.loading")}</span>
      )}
    </div>
  );
}
