import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Mail, Inbox, ChevronRight, Copy, RefreshCw } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n/I18nProvider";
import { ApiError } from "@/lib/api-client";
import { memberAccess, type memberPage } from "@/services/member-service";
import { copyTextToClipboard } from "@/shared/browser/clipboard";
import { mailDocument, relativeMailTime } from "./mail-document";
import { netflixLoginCode } from "./shared-inbox-code";

type Response = Awaited<ReturnType<typeof memberAccess>>;
type Message = NonNullable<Response["items"]>[number];
type Props = {
  token: string;
  item: Awaited<ReturnType<typeof memberPage>>["items"][number];
  onChanged: () => void;
  children: ReactNode;
};

function timestamp(m: Message) {
  return Date.parse(m.receivedAt ?? "") || 0;
}

export function MemberInbox({ token, item, onChanged, children }: Props) {
  const { t, locale } = useI18n();
  const { id, version, windowMinutes = 30 } = item;
  const [list, setList] = useState<Message[]>([]);
  const [cursor, setCursor] = useState("");
  const [selected, setSelected] = useState<Message>();
  const [detail, setDetail] = useState<Response>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(Date.now);
  const request = useRef<AbortController | null>(null);
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  }, [onChanged]);

  const load = useCallback(
    async (message?: Message, next = "") => {
      request.current?.abort();
      const c = new AbortController();
      request.current = c;
      setBusy(true);
      setError(false);
      setSelected(message);
      setDetail(undefined);
      try {
        const value = await memberAccess(token, { id, version }, "email", c.signal, message?.id, next);
        if (c.signal.aborted) return;
        setNow(Date.now());
        if (message) {
          setDetail(value);
        } else {
          setList((previous) => {
            const rows = [...(next ? previous : []), ...(value.items ?? [])];
            return [...new Map(rows.map((m) => [m.id, m])).values()].sort((a, b) => timestamp(b) - timestamp(a));
          });
          setCursor(value.nextCursor || "");
        }
      } catch (err) {
        if (c.signal.aborted) return;
        setList([]);
        setCursor("");
        setSelected(undefined);
        setError(true);
        if (err instanceof ApiError && (err.status === 409 || err.code === "LINK_UNAVAILABLE")) changed.current();
      } finally {
        if (!c.signal.aborted) setBusy(false);
      }
    },
    [token, id, version],
  );

  useEffect(() => {
    void load();
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => {
      clearInterval(timer);
      request.current?.abort();
    };
  }, [load]);

  const range =
    windowMinutes < 60
      ? t("sharing.mailMinutes", { n: windowMinutes })
      : windowMinutes < 1440
        ? t("sharing.mailHours", { n: windowMinutes / 60 })
        : t("sharing.mailDays", { n: windowMinutes / 1440 });
  const cutoff = now - windowMinutes * 60000;
  const visible = list.filter((m) => !timestamp(m) || timestamp(m) > cutoff);
  const opened = visible.find((m) => m.id === selected?.id);
  const empty = t("sharing.memberMailEmpty");
  return (
    <div className="space-y-3 text-sm wrap-anywhere">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-base font-semibold md:text-lg">
          <Inbox className="size-5 text-primary" />
          {t("channel.email")}
        </h3>
        <button
          disabled={busy}
          onClick={() => void load()}
          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg bg-primary/10 px-2 text-xs sm:gap-1.5 sm:px-3 sm:text-sm font-medium text-primary hover:bg-primary/15 disabled:opacity-60"
        >
          <RefreshCw className={busy ? "size-4 animate-spin" : "size-4"} />
          {t("sharing.memberRead")}
        </button>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="shrink-0 text-xs text-muted-foreground sm:text-sm">{range}</span>
        {children}
      </div>
      {error ? (
        <p role="alert">{t("sharing.memberUnavailable")}</p>
      ) : (
        !visible.length && (
          <p role="status" className="py-3 text-center text-muted-foreground">
            {busy ? t("common.loading") : empty}
          </p>
        )
      )}
      <ul className="divide-y divide-border/70 border-y border-border/70 md:max-h-[clamp(16rem,42dvh,28rem)] md:overflow-y-auto md:overscroll-contain">
        {visible.map((m) => {
          const code = netflixLoginCode({ from: m.from ?? "", subject: m.subject ?? "", snippet: m.snippet ?? "" });
          return (
            <li key={m.id} className="portal-letter">
              <button
                aria-haspopup="dialog"
                className="flex w-full items-center gap-2 text-left hover:text-primary"
                onClick={() => void load(m)}
              >
                <span className="letter-icon">
                  <Mail size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 font-semibold">{m.subject || t("sharing.mailNoSubject")}</span>
                  <time className="mt-1 block text-xs text-muted-foreground" title={m.receivedAt ?? ""}>
                    {relativeMailTime(m.receivedAt ?? undefined, now, locale)}
                  </time>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>
              {code && <CodeCopy code={code} wide />}
            </li>
          );
        })}
      </ul>
      {cursor && (
        <button className="w-full py-2 text-primary" disabled={busy} onClick={() => void load(undefined, cursor)}>
          {t("sharing.loadMoreMail")}
        </button>
      )}
      <Dialog
        open={!!opened}
        onOpenChange={(open) => {
          if (open) return;
          request.current?.abort();
          setSelected(undefined);
          setDetail(undefined);
          setBusy(false);
        }}
      >
        <DialogContent
          closeLabel={t("common.close")}
          aria-describedby={undefined}
          className="h-[82dvh] max-w-3xl gap-3 p-4 sm:p-6"
        >
          <DialogTitle className="pr-9 wrap-anywhere">
            {detail?.subject || opened?.subject || t("sharing.mailNoSubject")}
          </DialogTitle>
          <p className="text-xs wrap-anywhere text-muted-foreground">
            {opened?.from} {relativeMailTime(opened?.receivedAt ?? undefined, now, locale)}
          </p>
          {busy ? (
            <p role="status">{t("common.loading")}</p>
          ) : detail?.bodyHtml?.trim() ? (
            <iframe
              title={t("sharing.mailBody")}
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              referrerPolicy="no-referrer"
              srcDoc={mailDocument(detail.bodyHtml)}
              className="min-h-0 w-full flex-1 rounded-lg border bg-white"
            />
          ) : (
            <div className="overflow-auto text-sm whitespace-pre-wrap wrap-anywhere">
              {(detail?.bodyText || opened?.snippet || "")
                .split(/(https?:\/\/[^\s<>"'\]）】。，]+[\w/#=-])/gi)
                .map((part, i) =>
                  i % 2 ? (
                    <a className="text-primary underline" key={i} target="_blank" rel="noopener noreferrer" href={part}>
                      {part}
                    </a>
                  ) : (
                    part
                  ),
                )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function CodeCopy({ code, wide = false }: { code: string; wide?: boolean }) {
  const { t } = useI18n();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 2000);
    return () => clearTimeout(timer);
  }, [notice]);
  return (
    <button
      className={
        wide
          ? "portal-pin flex w-full items-center gap-2 [&>output]:mr-auto"
          : "inline-flex min-h-10 items-center gap-2 rounded-lg border border-primary/20 bg-card px-2 text-primary sm:gap-3 sm:px-3 hover:bg-primary/5"
      }
      onClick={async () => {
        const result = await copyTextToClipboard(code);
        setNotice(t(result.ok ? "sharing.copySuccess" : "sharing.copyFailed"));
      }}
    >
      <output className="font-mono text-xl font-semibold tracking-widest">{code}</output>
      <Copy className="size-4" />
      <span className="text-xs">{notice || t("subscription.copy")}</span>
    </button>
  );
}
