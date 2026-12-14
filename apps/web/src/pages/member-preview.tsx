import { useState } from "react";
import { Pencil, Plus, UsersRound } from "lucide-react";
import { Header } from "@/components/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useI18n } from "@/i18n/I18nProvider";
import { useRouteReady } from "@/components/route-progress";

type Member = { id: number; name: string; plan: string; expires: string; active: boolean };

export default function MemberPreview() {
  useRouteReady(false);
  const { t, locale } = useI18n();
  const label = (zh: string, en: string) => locale === "zh-CN" ? zh : en;
  const [members, setMembers] = useState<Member[]>([]);
  const [draft, setDraft] = useState<Member | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(0);
  const add = label("添加用户", "Add user");
  const edit = label("编辑用户", "Edit user");
  const statuses = [label("全部", "All"), label("启用", "Active"), label("停用", "Disabled")];
  const preview = label("预览 · 刷新后清空", "Preview · cleared on reload");
  const visible = members.filter(m => (!filter || m.active === (filter === 1)) &&
    (m.name + " " + m.plan).toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <Header />
    <main className="mx-auto w-full max-w-screen-2xl space-y-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-xl font-semibold">{t("admin.title")}</h1><p className="text-xs text-muted-foreground">{preview}</p></div>
        <Button onClick={() => setDraft({ id: 0, name: "", plan: "", expires: "", active: true })}><Plus />{add}</Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">{statuses.map((status, i) => <Button key={status} size="sm" aria-pressed={filter === i}
          variant={filter === i ? "default" : "ghost"} onClick={() => setFilter(i)}>{status} {members.filter(m => !i || m.active === (i === 1)).length}</Button>)}</div>
        <Input type="search" className="sm:max-w-xs" value={query} onChange={event => setQuery(event.target.value)}
          aria-label={label("搜索用户", "Search users")} placeholder={label("搜索用户或套餐", "Search users or plans")} />
      </div>
      <section className="divide-y rounded-lg border bg-card text-sm">
        <div className="hidden grid-cols-5 bg-muted/50 p-4 text-muted-foreground sm:grid">
          {[label("用户名", "Username"), label("套餐", "Plan"), label("到期时间", "Expires"), label("状态", "Status"), label("操作", "Actions")].map(s => <span key={s}>{s}</span>)}
        </div>
        {!visible.length && <div className="grid min-h-56 place-content-center justify-items-center gap-3 text-muted-foreground">
          <UsersRound />{members.length ? label("没有匹配的用户", "No matching users") : label("暂无用户", "No users")}
        </div>}
        {visible.map(m => <div key={m.id} className="grid grid-cols-2 items-center gap-y-2 p-4 wrap-anywhere sm:grid-cols-5">
          <strong>{m.name}</strong><span>{m.plan || "–"}</span><span>{m.expires || "–"}</span><span>{statuses[m.active ? 1 : 2]}</span>
          <Button className="w-fit" variant="outline" onClick={() => setDraft(m)}><Pencil />{edit}</Button>
        </div>)}
      </section>
      <Dialog open={!!draft} onOpenChange={open => { if (!open) setDraft(null); }}>
        {draft && <DialogContent closeLabel={t("common.close")} className="max-h-[90dvh] overflow-y-auto bg-card">
          <DialogHeader><DialogTitle>{draft.id ? edit : add}</DialogTitle><DialogDescription>{preview}</DialogDescription></DialogHeader>
          <form className="grid gap-4 text-sm" onSubmit={event => {
            event.preventDefault();
            if (!draft.name.trim()) return;
            const next = { ...draft, name: draft.name.trim(), id: draft.id || members.length + 1 };
            setMembers(draft.id ? members.map(m => m.id === draft.id ? next : m) : [...members, next]);
            setDraft(null);
            setFilter(0);
            setQuery("");
          }}>
            <label>{label("用户名", "Username")}<Input required maxLength={80} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
            <label>{label("套餐", "Plan")}<Input maxLength={80} value={draft.plan} onChange={e => setDraft({ ...draft, plan: e.target.value })} /></label>
            <label>{label("到期时间", "Expires")}<Input type="date" value={draft.expires} onChange={e => setDraft({ ...draft, expires: e.target.value })} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={draft.active} onChange={e => setDraft({ ...draft, active: e.target.checked })} />{statuses[1]}</label>
            <Button type="submit" disabled={!draft.name.trim()}>{label("保存", "Save")}</Button>
          </form>
        </DialogContent>}
      </Dialog>
    </main>
  </>;
}
