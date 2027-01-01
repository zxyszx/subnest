import { netflixLoginCode } from "./shared-inbox-code";
import { ApiError } from "@/lib/api-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BadgeInfo, Check, ChevronDown, Copy, Download, Eye, EyeOff, FileText, FolderOpen, Inbox, KeyRound, Mail, Paperclip, RefreshCw, ShieldCheck, UserRound } from "lucide-react";
import { useParams } from "react-router";
import { SubscriptionLogo } from "@/components/subscription-logo";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import { newszxcnService } from "@/services/newszxcn-service";
import { useSystemColorScheme } from "@/hooks/use-system-color-scheme";
import { copyTextToClipboard } from "@/shared/browser/clipboard";
import { useI18n } from "@/i18n/I18nProvider";

type Message = { id: string; subject?: string; from?: string; fromName?: string; receivedAt?: string; snippet?: string; hasAttachments?: boolean };
type Attachment = { id: string; filename?: string; sizeBytes?: number };
type Detail = Message & { folder?: string; bodyText?: string; bodyHtml?: string; attachments?: Attachment[] };
type ListResult = { items?: Message[]; mailboxAddress?: string; windowMinutes?: number; nextCursor?: string | null; folderIds?: string[]; folderNames?: Record<string, string>; platformName?: string; accountNumber?: number; logo?: string | null; loginAccount?: string; password?: string; additionalCredential?: { name: string; value: string }; seat?: { number: number; memberName: string; expiresAt: string | null } };
const copy = { denied: "无权访问共享收件箱", inbox: "共享收件箱", readonly: "只读", refresh: "刷新邮件", showAccount: "查看账号", hideAccount: "收起账号", latest: "最新邮件", mailUnit: "封", loading: "正在加载邮件...", empty: "当前范围内没有邮件", unknown: "未知发件人", noSubject: "（无主题）", select: "选择一封邮件查看详情", back: "返回列表", body: "邮件正文", attachments: "附件", readonlyHelp: "只读页面，无法回复、转发、删除或修改邮件。", loadingDetail: "正在加载邮件内容..." };

function rangeLabel(minutes?: number) { if (!minutes) return "只读分享"; if (minutes < 60) return `最近 ${minutes} 分钟`; if (minutes < 1440) return `最近 ${minutes / 60} 小时`; return `最近 ${minutes / 1440} 天`; }
export function relativeMailTime(value: string | undefined, now: number, locale: string) {
  const stamp = Date.parse(value ?? "");
  if (!Number.isFinite(stamp)) return "";
  const minutes = Math.floor((now - stamp) / 60000);
  if (minutes < -1 || minutes >= 1440) {
    return new Date(stamp).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  }
  if (minutes <= 0) return locale.startsWith("zh") ? "刚刚" : "Just now";
  const formatter = new Intl.RelativeTimeFormat(locale);
  return minutes < 60 ? formatter.format(-minutes, "minute") : formatter.format(-Math.floor(minutes / 60), "hour");
}

function timeLabel(value?: string) { if (!value) return ""; const date = new Date(value); return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("zh-CN", { hour12: false }); }
function accessLost(error: unknown) {
  return error instanceof ApiError && ([401, 403, 410].includes(error.status) ||
    (error.status === 404 && error.code !== "NEWSZXCN_MESSAGE_UNAVAILABLE") ||
    ["NEWSZXCN_READ_DENIED", "NEWSZXCN_GRANT_UNAVAILABLE", "SHARING_SEAT_PAUSED", "SHARING_SEAT_EXPIRED", "LINK_EXPIRED"].includes(error.code ?? ""));
}

export function sharedInboxErrorMessage(cause: unknown) {
  if (cause instanceof ApiError) {
    switch (cause.code) {
      case "SHARING_SEAT_PAUSED": return "车位已停用";
      case "SHARING_SEAT_EXPIRED": return "车位已到期，请联系管理员续费";
      case "NEWSZXCN_READ_DENIED": return "邮箱授权无法读取，请联系管理员核对邮箱连接和分享授权";
      case "NEWSZXCN_GRANT_UNAVAILABLE": return "邮箱服务找不到分享授权，请联系管理员核对链接";
      case "NEWSZXCN_MESSAGE_UNAVAILABLE": return "邮件已不在分享范围内";
      case "LINK_EXPIRED": return "分享链接已过期";
    }
    if (cause.status === 404 || cause.status === 403) return "分享链接无效、已关闭或已过期";
  }
  return "暂时无法读取共享收件箱，请重试";
}
export function mailDocument(html: string) {
  const document = new DOMParser().parseFromString(html, "text/html");
  document.querySelectorAll("script,iframe,object,embed,base,meta,link,form input,form button").forEach((node) => node.remove());
  for (const element of document.querySelectorAll("*")) {
    for (const attr of Array.from(element.attributes)) {
      if (/^on|^srcset$|^ping$/i.test(attr.name)) element.removeAttribute(attr.name);
    }
  }
  for (const anchor of document.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href")?.trim() ?? "";
    if (!/^(https?:|mailto:)/i.test(href)) {
      anchor.removeAttribute("href");
      continue;
    }
    anchor.setAttribute("target", "_blank");
    anchor.setAttribute("rel", "noopener noreferrer");
  }
  // Keep the sender's media queries inside the sandbox, without importing head scripts or metadata.
  const styles = Array.from(document.head.querySelectorAll("style"), (style) => style.outerHTML).join("");
  // Only stretch desktop-sized containers. Small logo cells and button tables keep their widths.
  for (const node of document.querySelectorAll<HTMLElement>("table,td,th,div,section,center")) {
    const width = node.style.width || node.getAttribute("width") || "";
    if (/^\d+(?:\.\d+)?(?:px)?$/i.test(width) && Number.parseFloat(width) >= 280) {
      node.setAttribute("data-mail-wide", "");
    }
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'">
  <style>
    html,body{margin:0;background:#fff;color:#111827}
    body{padding:20px;font:14px/1.65 Arial,sans-serif;overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
    *,*:before,*:after{box-sizing:border-box}
    img,table{max-width:100%}img{height:auto}pre{white-space:pre-wrap}a[href]{cursor:pointer}
  </style>${styles}
  <style>
    @media(max-width:700px){
      body{padding:8px!important}
      body,table,td,th,div,section,p,pre,a,img,svg,center{min-width:0!important;max-width:100%!important;overflow-wrap:anywhere!important}
      table[data-mail-wide],table[width="100%"]{table-layout:fixed!important;width:100%!important}
      [data-mail-wide]:not(table){width:auto!important}
      td,th,a,p,div,span{white-space:normal!important}
      td[data-mail-wide],th[data-mail-wide]{padding-inline:min(4vw,16px)!important}
      img{height:auto!important;max-width:100%!important}
      pre{white-space:pre-wrap!important}
    }
  </style></head><body>${document.body.innerHTML}</body></html>`;
}

export default function SharedInbox() {
  const { shortKey = "" } = useParams();
  return <InboxView key={shortKey} shortKey={shortKey} />;
}

function InboxView({ shortKey }: { shortKey: string }) {
  useSystemColorScheme();
  const { t } = useI18n();
  const [list, setList] = useState<ListResult>({}); const [selectedId, setSelectedId] = useState(""); const [loadedDetail, setDetail] = useState<Detail | null>(null); const [mobileDetail, setMobileDetail] = useState(false); const [loading, setLoading] = useState(true); const [refreshing, setRefreshing] = useState(false); const [error, setError] = useState("");
  const detail = loadedDetail?.id === selectedId ? loadedDetail : null;
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [accountExpanded, setAccountExpanded] = useState(false);
  const [copied, setCopied] = useState<"account" | "password" | "additional" | null>(null);
  const [detailError, setDetailError] = useState("");
  const [detailRevision, setDetailRevision] = useState(0);
  const selectedIdRef = useRef("");
  const listRequest = useRef<AbortController | null>(null);
  const messages = list.items ?? [];
  const latest = useRef<{ stamp: number; ids: Set<string> } | null>(null);
  const [arrivals, setArrivals] = useState<string[]>([]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!arrivals.length) return;
    const timer = window.setTimeout(() => setArrivals([]), 6000);
    return () => window.clearTimeout(timer);
  }, [arrivals]);
  const [revoked, setRevoked] = useState(false);
  const clearAccess = useCallback((message: string, denied: boolean) => {
    latest.current = null;
    setArrivals([]);
    setRevoked(denied);
    selectedIdRef.current = "";
    setList({});
    setSelectedId("");
    setDetail(null);
    setPasswordVisible(false);
    setAccountExpanded(false);
    setMobileDetail(false);
    setCopied(null);
    setRefreshing(false);
    setError(message);
  }, []);
  const load = useCallback(async (silent = false, cursor?: string) => {
    if (silent && listRequest.current) return;
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    if (silent) setRefreshing(true); else setLoading(true);
    try {
      const result = await newszxcnService.publicMessages(shortKey, cursor, controller.signal) as ListResult;
      if (controller.signal.aborted) return;
      if (!Array.isArray(result.items)) throw new Error("Missing mailbox items");
      setRevoked(false);
      setError("");
      if (cursor) {
        setList((previous) => ({ ...previous, nextCursor: result.nextCursor ?? null, items: [...new Map([...(previous.items ?? []), ...result.items!].map((item) => [item.id, item])).values()] }));
        return;
      }
      // Compare only first pages. Older rows exposed by pagination or expiry are not arrivals.
      const previous = latest.current;
      const stamp = (item: Message) => Date.parse(item.receivedAt ?? "") || 0;
      if (previous) {
        const added = result.items.filter(item => !previous.ids.has(item.id) && stamp(item) >= previous.stamp);
        if (added.length) setArrivals(added.map(item => item.id));
      }
      latest.current = {
        stamp: Math.max(previous?.stamp ?? 0, ...result.items.map(stamp)),
        ids: new Set(result.items.map(item => item.id)),
      };
      setNow(Date.now());
      setList(result);
      const currentId = selectedIdRef.current;
      const nextId = result.items.some((item) => item.id === currentId) ? currentId : result.items[0]?.id ?? "";
      selectedIdRef.current = nextId;
      setSelectedId(nextId);
      if (nextId !== currentId) setMobileDetail(false);
      if (silent && nextId && nextId === currentId) setDetailRevision((value) => value + 1);
    } catch (cause) {
      if (controller.signal.aborted) return;
      const message = sharedInboxErrorMessage(cause);
      if (cursor && !accessLost(cause)) toast.error(message);
      else clearAccess(message, accessLost(cause));
    } finally {
      if (listRequest.current === controller) {
        listRequest.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [shortKey, clearAccess]);
  useEffect(() => {
    setList({});
    setSelectedId("");
    selectedIdRef.current = "";
    setMobileDetail(false);
    setAccountExpanded(false);
    setPasswordVisible(false);
    void load();
    return () => { listRequest.current?.abort(); listRequest.current = null; };
  }, [load]);
  useEffect(() => {
    if (revoked) return;
    const refresh = () => { if (document.visibilityState === "visible") { setNow(Date.now()); void load(true); } };
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [load, revoked]);
  useEffect(() => {
    setDetail((previous) => previous?.id === selectedId ? previous : null);
    setDetailError("");
    if (!selectedId) return;
    const controller = new AbortController();
    void newszxcnService.publicMessage(shortKey, selectedId, controller.signal).then(
      (result) => { if (!controller.signal.aborted) setDetail(result as Detail); },
      (cause: unknown) => {
        if (controller.signal.aborted) return;
        setDetail(null);
        if (accessLost(cause)) {
          listRequest.current?.abort();
          listRequest.current = null;
          clearAccess(sharedInboxErrorMessage(cause), true);
        } else if (cause instanceof ApiError && cause.code === "NEWSZXCN_MESSAGE_UNAVAILABLE") {
          setList((previous) => ({ ...previous, items: previous.items?.filter((item) => item.id !== selectedId) ?? [] }));
          selectedIdRef.current = "";
          setSelectedId("");
          setMobileDetail(false);
          toast.error(sharedInboxErrorMessage(cause));
        } else setDetailError(sharedInboxErrorMessage(cause));
      },
    );
    return () => controller.abort();
  }, [shortKey, selectedId, detailRevision, clearAccess]);
  const copyCredential = async (value: string, target: "account" | "password" | "additional") => {
    const result = await copyTextToClipboard(value);
    if (!result.ok) { toast.error(t("sharing.copyFailed")); return; }
    setCopied(target);
    window.setTimeout(() => setCopied((current) => current === target ? null : current), 2_000);
    toast.success(t("sharing.copySuccess"));
  };
  const bodyHtml = detail?.bodyHtml;
  const srcDoc = useMemo(() => bodyHtml ? mailDocument(bodyHtml) : "", [bodyHtml]);
  if (error) return <main className="grid min-h-svh place-items-center bg-background p-6 text-foreground"><section className="max-w-md text-center"><ShieldCheck className="mx-auto h-10 w-10 text-muted-foreground" /><h1 className="mt-4 text-xl font-semibold">{copy.inbox}</h1><p role="alert" className="mt-2 text-sm text-muted-foreground">{error}</p><Button className="mt-4 min-h-11" onClick={() => void load()}>{copy.refresh}</Button></section></main>;
  return <main className="flex h-dvh min-h-0 flex-col overflow-hidden bg-muted/30 text-foreground touch-pan-y">
    <header className="max-h-[55dvh] shrink-0 overflow-y-auto overscroll-contain border-b bg-card px-4 py-3 sm:px-6">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {list.platformName ? <div className="relative shrink-0"><SubscriptionLogo name={list.platformName} logo={list.logo} size="md" />{list.accountNumber ? <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full border-2 border-card bg-primary px-1 text-[10px] font-semibold text-primary-foreground">{list.accountNumber}</span> : null}</div> : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground"><Mail className="h-5 w-5" /></span>}
          <div className="min-w-0"><h1 className="truncate text-sm font-semibold sm:text-base">{list.platformName ? `${list.platformName}${list.seat ? ` · 车位 ${list.seat.number}` : ""}` : list.mailboxAddress || copy.inbox}</h1><p className="truncate text-xs text-muted-foreground">{list.seat ? `${list.seat.memberName}${list.seat.expiresAt ? ` · ${t("sharing.expiresAt")} ${list.seat.expiresAt}` : ""}` : (list.platformName && list.mailboxAddress) || rangeLabel(list.windowMinutes)}</p></div>
        </div>
        {list.seat ? <Button variant="outline" size="sm" className="min-h-11 shrink-0 px-2" onClick={() => setAccountExpanded((value) => !value)} aria-expanded={accountExpanded} aria-controls="shared-account-details">{accountExpanded ? copy.hideAccount : copy.showAccount}<ChevronDown className={cn("ml-1 h-4 w-4 transition-transform", accountExpanded && "rotate-180")} /></Button> : <span className="hidden items-center gap-1 text-xs text-muted-foreground sm:flex"><ShieldCheck className="h-4 w-4" />{copy.readonly}</span>}
      </div>
      {list.seat && accountExpanded ? <div id="shared-account-details" className="mt-3 overflow-hidden rounded-lg border bg-muted/20 sm:grid sm:grid-cols-2 lg:grid-cols-4">
        <button type="button" className="flex min-h-11 w-full items-center gap-3 border-b px-3 text-left hover:bg-muted/50 sm:border-b-0" onClick={() => list.loginAccount && void copyCredential(list.loginAccount, "account")}><UserRound className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1"><span className="block text-[11px] text-muted-foreground">{t("sharing.loginAccount")}</span><span className="block truncate text-sm font-medium">{list.loginAccount || "-"}</span></span>{copied === "account" ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4 text-muted-foreground" />}</button>
        <div className="flex min-h-11 items-center gap-3 border-b px-3 sm:border-b-0"><KeyRound className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1"><span className="block text-[11px] text-muted-foreground">{t("sharing.password")}</span><span className="block truncate text-sm font-medium">{list.password ? passwordVisible ? list.password : "••••••••" : "-"}</span></span>{list.password ? <><button type="button" className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-muted" onClick={() => setPasswordVisible((value) => !value)} aria-label={t(passwordVisible ? "sharing.hidePassword" : "sharing.showPassword")}>{passwordVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button><button type="button" className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-muted" onClick={() => void copyCredential(list.password!, "password")} aria-label={t("sharing.copyPassword")}>{copied === "password" ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}</button></> : null}</div>
        {list.additionalCredential ? <button type="button" className="flex min-h-11 w-full items-center gap-3 border-b px-3 text-left hover:bg-muted/50 sm:border-b-0" onClick={() => void copyCredential(list.additionalCredential!.value, "additional")}><BadgeInfo className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1"><span className="block truncate text-[11px] text-muted-foreground">{list.additionalCredential.name}</span><span className="block truncate text-sm font-medium">{list.additionalCredential.value}</span></span>{copied === "additional" ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4 text-muted-foreground" />}</button> : null}
        <div className="flex min-h-11 items-center gap-3 px-3"><FolderOpen className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1"><span className="block text-[11px] text-muted-foreground">{t("sharing.authorizedFolders")} · {rangeLabel(list.windowMinutes)}</span><span className="block truncate text-sm font-medium">{list.folderIds?.map((id) => list.folderNames?.[id] || id).join("、") || t("sharing.inboxFolder")}</span></span></div>
      </div> : null}
    </header>
    <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(18rem,23rem)_minmax(0,1fr)]">
      <section className={cn("min-h-0 border-r bg-card", mobileDetail && "hidden md:block")}><div className="flex h-12 items-center justify-between border-b pl-4 pr-2"><span className="flex items-center gap-2 text-sm font-semibold"><Inbox className="h-4 w-4" />{copy.latest}</span><div className="flex items-center gap-1"><span className="mr-1 text-xs text-muted-foreground">{messages.length} {copy.mailUnit}</span><Button variant="ghost" size="icon" onClick={() => void load(true)} disabled={loading || refreshing} aria-label={copy.refresh}><RefreshCw className={cn("h-4 w-4", (loading || refreshing) && "animate-spin")} /></Button></div></div><div className="h5-mobile-sheet-scroll h-[calc(100%-3rem)] overflow-y-auto overscroll-contain touch-pan-y">{loading ? <div className="p-8 text-center text-sm text-muted-foreground">{copy.loading}</div> : messages.length === 0 ? <div className="p-10 text-center text-sm text-muted-foreground">{copy.empty}</div> : messages.map((message) => (
        <MailRow now={now} fresh={arrivals.includes(message.id)} key={message.id} message={message} selected={selectedId === message.id}
          code={netflixLoginCode(detail?.id === message.id ? { ...message, ...detail } : message)}
          onOpen={() => { selectedIdRef.current = message.id; setSelectedId(message.id); setMobileDetail(true); }} />
      ))}{list.nextCursor ? <div className="p-3"><Button variant="outline" className="min-h-11 w-full" disabled={refreshing} onClick={() => void load(true, list.nextCursor ?? undefined)}>{t("sharing.loadMoreMail")}</Button></div> : null}</div></section>
      <section className={cn("h5-mobile-sheet-scroll min-h-0 min-w-0 overflow-y-auto overscroll-contain touch-pan-y", !mobileDetail && "hidden md:block")}>{!selectedId ? <div className="grid h-full place-items-center text-sm text-muted-foreground">{copy.select}</div> : <article key={selectedId} className="mx-auto max-w-4xl p-2 sm:p-8"><Button variant="ghost" size="sm" className="-ml-2 mb-3 md:hidden" onClick={() => setMobileDetail(false)}><ArrowLeft className="mr-1 h-4 w-4" />{copy.back}</Button>{detail ? <><div className="rounded-xl border bg-card p-3 shadow-sm sm:p-7"><h2 className="wrap-break-word text-xl font-semibold sm:text-2xl">{detail.subject || copy.noSubject}</h2><div className="mt-4 border-b pb-4 text-sm"><p className="font-medium">{detail.fromName || detail.from}</p><p className="break-all text-muted-foreground">{detail.fromName ? detail.from : ""}</p><p className="mt-1 text-muted-foreground">{timeLabel(detail.receivedAt)}{detail.folder ? ` · ${detail.folder}` : ""}</p></div><div className="-mx-3 mt-3 overflow-hidden border-y bg-white text-black sm:mx-0 sm:mt-5 sm:rounded-lg sm:border">{detail.bodyHtml ? <iframe title={copy.body} sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" srcDoc={srcDoc} className="block min-h-112 w-full border-0 bg-white" /> : <pre className="whitespace-pre-wrap wrap-anywhere p-4 font-sans text-sm leading-7 sm:p-5">{detail.bodyText || detail.snippet}</pre>}</div>{detail.attachments?.length ? <div className="mt-5"><h3 className="mb-2 text-sm font-semibold">{copy.attachments}</h3><div className="divide-y rounded-md border">{detail.attachments.map((attachment) => <a key={attachment.id} href={`/api/shared-inbox/${encodeURIComponent(shortKey)}/attachments/${encodeURIComponent(attachment.id)}`} className="flex min-h-12 items-center gap-2 px-3 py-2 text-sm hover:bg-muted/40"><FileText className="h-4 w-4" /><span className="min-w-0 flex-1 truncate">{attachment.filename || copy.attachments}</span><Download className="h-4 w-4" /></a>)}</div></div> : null}<p className="mt-6 flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4" />{copy.readonlyHelp}</p></div></> : <div className="py-16 text-center text-sm text-muted-foreground">{detailError ? <><p role="alert">{detailError}</p><Button variant="outline" className="mt-3 min-h-11" onClick={() => setDetailRevision((value) => value + 1)}>{copy.refresh}</Button></> : copy.loadingDetail}</div>}</article>}</section>
    </div>
  </main>;
}

function MailRow({ message, selected, code, onOpen, fresh, now }: {
  fresh: boolean; now: number;
  message: Message; selected: boolean; code: string | undefined; onOpen: () => void;
}) {
  const { t, locale } = useI18n();
  const [copied, setCopied] = useState(0);
  useEffect(() => setCopied(0), [code]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(0), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copyCode = async () => {
    if (!code) return;
    const result = await copyTextToClipboard(code);
    if (result.ok) setCopied(Date.now());
    else { setCopied(0); toast.error(t("sharing.copyFailed")); }
  };
  return (
    <div data-arrival={fresh || undefined} className={cn("relative border-b p-4 hover:bg-muted/50 motion-safe:transition-colors", fresh ? "bg-primary/10 before:absolute before:inset-y-0 before:left-0 before:w-0.75 before:bg-primary" : selected && "bg-muted")}>
      <button type="button" onClick={onOpen} className="block w-full text-left after:absolute after:inset-0">
        <span className="flex items-center justify-between gap-3">
          <span className="min-w-0 truncate text-sm font-medium">{message.fromName || message.from || copy.unknown}</span>
          <time title={timeLabel(message.receivedAt)} className={cn("shrink-0 text-xs", fresh ? "font-semibold text-primary" : "text-muted-foreground")}>{relativeMailTime(message.receivedAt, now, locale)}</time>
        </span>
        <span className="mt-1 flex items-center gap-1 truncate text-sm">
          <span className="truncate">{message.subject || copy.noSubject}</span>
          {message.hasAttachments && <Paperclip className="h-3.5 w-3.5 shrink-0" />}
        </span>
      </button>
      <div className="mt-1 flex h-5.5 min-w-0 items-center gap-2">
        {code && <button type="button" onClick={() => void copyCode()}
          aria-label={copied ? t("sharing.copySuccess") : t("subscription.copy") + t("auth.mfaCode")}
          className={cn("relative z-10 inline-flex h-5.5 shrink-0 items-center gap-1.5 rounded-md border px-2 text-xs font-medium after:absolute after:inset-x-0 after:-top-0.5 after:-bottom-2",
            copied ? "border-green-600/35 bg-green-100 text-green-700 dark:bg-green-400/15 dark:text-green-400" : "border-foreground/20 bg-foreground/5 hover:bg-foreground/10")}>
          <KeyRound className="size-3.25" />
          <span className="sr-only" aria-live="polite">{copied ? t("sharing.copySuccess") : t("auth.mfaCode")}</span>
          <strong className="font-mono text-xs tracking-wide text-foreground">{code}</strong>
          {copied ? <Check className="size-3.25" /> : <Copy className="size-3.25" />}
        </button>}
        {message.snippet && <button type="button" onClick={onOpen} className="relative min-w-0 flex-1 truncate text-left text-xs text-muted-foreground">{message.snippet}</button>}
      </div>
    </div>
  );
}
