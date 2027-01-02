import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, Inbox, Loader2, Mail, Plug, RefreshCw, Search } from "lucide-react";
import {useSharingAccounts} from "@/hooks/use-sharing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import { newszxcnService, type NewSzxcnMailbox } from "@/services/newszxcn-service";
const copy = { title: "共享收件箱", description: "在家庭共享中选择邮箱、授权文件夹和邮件查看范围。", apiConnection: "邮箱连接", connected: "连接正常", configureHelp: "配置只读 API 后载入邮箱，令牌仅保存在服务端。", enabled: "已连接", unconfigured: "待配置", apiAddress: "服务地址", tokenKeep: "API 令牌（留空保持不变）", tokenEnter: "输入只读 API 令牌", apiToken: "API 令牌", save: "保存配置", test: "测试连接", myMailboxes: "邮箱列表", mailboxHelp: "连接邮箱后，在订阅的家庭共享中设置邮件权限。", search: "搜索邮箱，例如 01", all: "全部状态", shared: "已分享", unshared: "未分享", refresh: "刷新", loading: "正在读取邮箱", empty: "没有匹配的邮箱", configureFirst: "请先配置邮箱连接" };
type Filter = "all" | "shared" | "closed";
export function NewSzxcnAdminPanel({ id, className, showHeader = true }: { id?: string; className?: string; showHeader?: boolean }) {
  const accounts = useSharingAccounts();
  const sharedByMailbox = useMemo(() => new Set(accounts.data?.accounts.filter(a => a.familySharingEnabled && a.verificationMode === "email" && a.folderIds?.length && a.mailboxId).map(a=>a.mailboxId)), [accounts.data]);
  const [baseUrl, setBaseUrl] = useState("https://mail.newszxcn.com");
  const [token, setToken] = useState("");
  const [configured, setConfigured] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [mailboxes, setMailboxes] = useState<NewSzxcnMailbox[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const config = await newszxcnService.getConfig();
      if (!config.integration) { setConfigured(false); setConfigOpen(true); setMailboxes([]); return; }
      setConfigured(true); setBaseUrl(config.integration.baseUrl);
      setMailboxes((await newszxcnService.mailboxes()).items);
    } catch (error) { toast.error(error instanceof Error ? error.message : "无法读取共享收件箱配置"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  const visible = useMemo(() => mailboxes
    .filter((mailbox) => mailbox.address.toLowerCase().includes(query.trim().toLowerCase()))
    .filter((mailbox) => filter === "all" || (filter === "shared") === sharedByMailbox.has(mailbox.id))
    .sort((a, b) => a.address.localeCompare(b.address)), [mailboxes, query, filter, sharedByMailbox]);
  const saveConfig = async () => {
    setSaving(true);
    try {
      await newszxcnService.saveConfig(token.trim() ? { baseUrl, token: token.trim() } : { baseUrl });
      setToken(""); setConfigured(true); setConfigOpen(false); toast.success("NewSzxcn API 配置已加密保存"); await reload();
    } catch (error) { toast.error(error instanceof Error ? error.message : "保存失败"); }
    finally { setSaving(false); }
  };
  const testConnection = async () => {
    try { const result = await newszxcnService.test(); toast.success(`连接成功，共 ${result.mailboxes.length} 个邮箱`); }
    catch (error) { toast.error(error instanceof Error ? error.message : "连接失败"); }
  };

  return <section id={id} className={cn("overflow-hidden", className)}>
    {showHeader ? <header className="border-b border-border pb-4">
      <div className="flex items-start gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"><Inbox className="h-4 w-4" /></span><div><h2 className="text-lg font-semibold">{copy.title}</h2><p className="mt-1 text-sm text-muted-foreground">{copy.description}</p></div></div>
    </header> : null}
    <div className="mb-4 flex flex-wrap items-center gap-2 xl:gap-3">
      <div className="relative min-w-0 basis-full sm:max-w-72 sm:flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" value={query} onChange={event => setQuery(event.target.value)}
          aria-label={copy.search} placeholder={copy.search} className="h-11 pl-9 md:h-10" />
      </div>
      <Button variant="outline" size="icon" className="size-11 md:size-10" onClick={() => { void reload();void accounts.refetch(); }} aria-label={copy.refresh} title={copy.refresh}><RefreshCw /></Button>
      <span className="hidden text-sm text-muted-foreground lg:inline">{copy.myMailboxes} ({visible.length}/{mailboxes.length})</span>
      <Select value={filter} onValueChange={value => setFilter(value as Filter)}>
        <SelectTrigger className="ml-auto h-11 w-24 px-2 sm:w-28 md:h-10 xl:w-32" aria-label={copy.all}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{copy.all}</SelectItem>
          <SelectItem value="shared">{copy.shared}</SelectItem>
          <SelectItem value="closed">{copy.unshared}</SelectItem>
        </SelectContent>
      </Select>
      <Button variant="outline" aria-expanded={configOpen} onClick={() => setConfigOpen(value => !value)}
        className="h-11 gap-1.5 px-2 sm:px-3 md:h-10" title={configured ? baseUrl : copy.configureHelp}>
        <Plug className={configured ? "text-emerald-600" : "text-muted-foreground"} />
        {copy.apiConnection}
        <span className="hidden text-xs text-muted-foreground sm:inline">{configured ? copy.enabled : copy.unconfigured}</span>
        <ChevronDown className={configOpen ? "rotate-180" : ""} />
      </Button>
    </div>
      {configOpen ? <div className="mb-4 grid gap-4 rounded-lg border bg-card/60 p-4">
        <p className="text-sm text-muted-foreground">{copy.mailboxHelp}</p>
        <div className="grid gap-2"><Label htmlFor="newszxcn-api-url">{copy.apiAddress}</Label><Input id="newszxcn-api-url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} /></div>
        <div className="grid gap-2"><Label htmlFor="newszxcn-api-token">{copy.apiToken}</Label><Input id="newszxcn-api-token" value={token} onChange={(event) => setToken(event.target.value)} type="password" placeholder={configured ? copy.tokenKeep : copy.tokenEnter} /></div>
        <div className="flex flex-wrap gap-2"><Button onClick={() => void saveConfig()} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : copy.save}</Button>{configured ? <Button variant="outline" onClick={() => void testConnection()}><Plug className="mr-2 h-4 w-4" />{copy.test}</Button> : null}</div>
      </div> : null}
    <div className="overflow-hidden rounded-lg border bg-card/60">
      {loading ? <div className="flex min-h-48 items-center justify-center text-muted-foreground"><Loader2 className="mr-2 h-4 w-4" />{copy.loading}</div> : visible.length === 0 ? <div className="flex min-h-48 flex-col items-center justify-center p-6 text-center text-muted-foreground"><Inbox className="mb-2 h-8 w-8" /><p>{configured ? copy.empty : copy.configureFirst}</p></div> : <div className="divide-y divide-border">{visible.map((mailbox) => {
        const summary = sharedByMailbox.has(mailbox.id);
        const status = summary ? copy.shared : copy.unshared;
        const displayName = mailbox.displayName?.trim();
        const hasDistinctDisplayName = Boolean(displayName && displayName.toLowerCase() !== mailbox.address.trim().toLowerCase());
        return <div key={mailbox.id} className="grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto] hover:bg-muted/30 sm:gap-x-3 sm:px-4 sm:py-3">
          <div className="flex min-w-0 items-center gap-3"><Mail className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /><div className="min-w-0"><p className="truncate text-sm font-medium sm:text-base">{mailbox.address}</p>{hasDistinctDisplayName ? <p className="truncate text-xs text-muted-foreground">{displayName}</p> : null}</div></div>
          <span className={cn("col-start-1 row-start-2 ml-7 mt-0.5 inline-flex w-fit max-w-[calc(100%-1.75rem)] truncate rounded-md px-1.5 py-0.5 text-[11px] sm:col-auto sm:row-auto sm:ml-0 sm:mt-0 sm:max-w-64 sm:px-2 sm:py-1 sm:text-xs", summary ? "bg-emerald-500/10 font-medium text-emerald-600" : "bg-muted text-muted-foreground")}>{status}</span>
        </div>;
      })}</div>}
    </div>
  </section>;
}
