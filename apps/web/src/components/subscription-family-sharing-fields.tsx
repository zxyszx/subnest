import { useEffect, useMemo, useRef, useState } from "react";
import { Ban, ChevronDown, Folder, Copy, Eye, EyeOff, Loader2, Mail, RefreshCw, ShieldCheck, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { FormField, FormFieldRow } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/i18n/I18nProvider";
import type { FamilySharingFormState } from "@/types/subscription-form";
import { subscriptionService } from "@/services/subscription-service";
import { copyTextToClipboard } from "@/shared/browser/clipboard";
import { toast } from "@/components/ui/sonner";
import { generateFamilySharingPassword } from "@/lib/family-sharing-password";
import { newszxcnService, type NewSzxcnFolder, type NewSzxcnMailbox } from "@/services/newszxcn-service";
import { onlineTotpService } from "@/services/online-totp-service";
import type { OnlineTotpAccount } from "@renewlet/shared/schemas/online-totp";

const ranges = [{ value: 30, label: "最近 30 分钟" }, { value: 60, label: "最近 1 小时" }, { value: 360, label: "最近 6 小时" }, { value: 1440, label: "最近 1 天" }, { value: 10080, label: "最近 7 天" }];
const systemFolderNames: Record<string, string> = {
  inbox: "收件箱", archive: "已归档", drafts: "草稿箱", sent: "已发送",
  trash: "已删除", deleted: "已删除", junk: "垃圾邮件", spam: "垃圾邮件",
};

function folderLabel(folder: NewSzxcnFolder) {
  const role = folder.role?.toLowerCase();
  const name = folder.name.trim().toLowerCase();
  return (role && systemFolderNames[role]) || systemFolderNames[name] || folder.name;
}

function formatMailboxLabel(mailbox: NewSzxcnMailbox) {
  const displayName = mailbox.displayName?.trim();
  const address = mailbox.address.trim();
  return displayName && displayName.toLocaleLowerCase() !== address.toLocaleLowerCase()
    ? `${displayName} · ${address}`
    : address;
}

export function SubscriptionFamilySharingFields({ id, subscriptionId, value, onChange, error, onShareSetupPendingChange, showEnabledControl = true }: {
  id: (name: string) => string;
  subscriptionId?: string | undefined;
  value: FamilySharingFormState;
  onChange: (value: FamilySharingFormState) => void;
  error?: string | undefined;
  onShareSetupPendingChange?: ((pending: boolean) => void) | undefined;
  showEnabledControl?: boolean | undefined;
}) {
  const { t } = useI18n();
  const tRef = useRef(t);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [additionalCredentialLoading, setAdditionalCredentialLoading] = useState(false);
  const [savedAdditionalCredentialValue, setSavedAdditionalCredentialValue] = useState("");
  const [mailboxes, setMailboxes] = useState<NewSzxcnMailbox[]>([]);
  const [inboxLoading, setInboxLoading] = useState(false);
  const [inboxFailed, setInboxFailed] = useState(false);
  const [folders, setFolders] = useState<NewSzxcnFolder[]>([]);
  const [folderError, setFolderError] = useState(false);
  const [mailboxExplicitlyCleared, setMailboxExplicitlyCleared] = useState(false);
  const [totpAccounts, setTotpAccounts] = useState<OnlineTotpAccount[]>([]);
  const [totpLoading, setTotpLoading] = useState(false);
  const [totpFailed, setTotpFailed] = useState(false);
  const [totpLoaded, setTotpLoaded] = useState(false);
  useEffect(() => { tRef.current = t; }, [t]);
  const mode = value.verificationMode ?? "email";
  const legacyMailbox = !mailboxExplicitlyCleared && !value.mailboxId && !value.verificationLink
    ? mailboxes.find((mailbox) => mailbox.address.trim().toLowerCase() === value.loginAccount.trim().toLowerCase())
    : undefined;
  const matchedMailbox = mailboxes.find((mailbox) => mailbox.id === value.mailboxId)
    ?? legacyMailbox;
  const mailboxId = matchedMailbox?.id;
  const selectedFolders = value.folderIds ?? [];
  useEffect(() => {
    setFolders([]);
    setFolderError(false);
    if (!mailboxId || !value.enabled || mode !== "email") return;
    let cancelled = false;
    void newszxcnService.folders(mailboxId).then(result => {
      if (!cancelled) setFolders(result.items);
    }).catch(() => { if (!cancelled) setFolderError(true); });
    return () => { cancelled = true; };
  }, [mailboxId, value.enabled, mode]);
  const inboxSetupRequired = Boolean(showEnabledControl && value.enabled && mode === "email");
  const inboxSetupPending = inboxSetupRequired && inboxLoading;
  const normalizedLoginAccount = value.loginAccount.trim().toLowerCase();
  const totpMatches = useMemo(
    () => totpAccounts.filter((account) => account.enabled && account.account.trim().toLowerCase() === normalizedLoginAccount),
    [normalizedLoginAccount, totpAccounts],
  );
  const update = <K extends keyof FamilySharingFormState>(key: K, next: FamilySharingFormState[K]) => onChange({ ...value, [key]: next });
  const occupiedSeats = value.occupiedSeats ?? 0;
  const disableBlocked = showEnabledControl && value.enabled && occupiedSeats > 0;
  const setSharingEnabled = (enabled: boolean) => {
    update("enabled", enabled);
  };
  const setVerificationMode = (verificationMode: "email" | "totp" | "none") => {
    onChange({
      ...value,
      enabled: true,
      verificationMode,
      // Keep each mode's draft values so switching modes is reversible until save.
      totpAccountId: value.totpAccountId ?? "",
    });
  };

  useEffect(() => {
    onShareSetupPendingChange?.(inboxSetupPending);
  }, [inboxSetupPending, onShareSetupPendingChange]);
  useEffect(() => {
    if (!value.enabled || mode !== "email") return;
    let cancelled = false;
    setInboxLoading(true);
    setInboxFailed(false);
    void newszxcnService.mailboxes().then(mailboxResult => {
      if (!cancelled) {
        setMailboxes(mailboxResult.items);

      }
    }).catch(() => {
      if (!cancelled) {
        setMailboxes([]);
        setInboxFailed(true);
      }
    }).finally(() => { if (!cancelled) setInboxLoading(false); });
    return () => { cancelled = true; };
  }, [value.enabled, mode]);
  useEffect(() => {
    if (!showEnabledControl || !value.enabled || mode !== "email" || !matchedMailbox) return;
    if (!value.mailboxId) onChange({ ...value, mailboxId: matchedMailbox.id });
  }, [matchedMailbox, mode, onChange, showEnabledControl, value]);
  useEffect(() => {
    if (!value.enabled || mode !== "totp") return;
    const controller = new AbortController();
    setTotpLoading(true);
    setTotpLoaded(false);
    setTotpFailed(false);
    void onlineTotpService.list(controller.signal).then((result) => { if (!controller.signal.aborted) { setTotpAccounts(result.accounts); setTotpLoaded(true); } })
      .catch(() => { if (!controller.signal.aborted) setTotpFailed(true); })
      .finally(() => { if (!controller.signal.aborted) setTotpLoading(false); });
    return () => controller.abort();
  }, [value.enabled, mode]);
  useEffect(() => {
    if (!value.enabled || mode !== "totp" || !totpLoaded) return;
    const matchId = totpMatches.length === 1 ? totpMatches[0]!.id : totpMatches.some((account) => account.id === value.totpAccountId) ? value.totpAccountId : "";
    if (value.totpAccountId !== matchId) onChange({ ...value, totpAccountId: matchId ?? "" });
  }, [value, mode, totpMatches, onChange, totpLoaded]);
  useEffect(() => {
    if (!subscriptionId || !value.hasAdditionalCredential || value.additionalCredentialValue || savedAdditionalCredentialValue || value.removeAdditionalCredential) return;
    let cancelled = false;
    setAdditionalCredentialLoading(true);
    void subscriptionService.familyCredentials(subscriptionId).then((credentials) => {
      if (cancelled || !credentials.additionalCredential) return;
      setSavedAdditionalCredentialValue(credentials.additionalCredential.value);
    }).catch(() => {
      if (!cancelled) toast.error(tRef.current("subscription.familySharing.additionalCredentialUnavailable"));
    }).finally(() => {
      if (!cancelled) setAdditionalCredentialLoading(false);
    });
    return () => { cancelled = true; };
  }, [savedAdditionalCredentialValue, subscriptionId, value.additionalCredentialValue, value.hasAdditionalCredential, value.removeAdditionalCredential]);

  const readSavedPassword = async () => {
    if (!subscriptionId || !value.hasPassword || value.password) return value.password;
    setPasswordLoading(true);
    try {
      const password = await subscriptionService.familyPassword(subscriptionId);
      update("password", password);
      return password;
    } catch {
      toast.error(t("subscription.familySharing.passwordUnavailable"));
      return "";
    } finally { setPasswordLoading(false); }
  };
  const togglePassword = async () => {
    if (!passwordVisible && value.hasPassword && !value.password && !await readSavedPassword()) return;
    setPasswordVisible((current) => !current);
  };
  const copyPassword = async () => {
    const password = await readSavedPassword();
    if (!password) return;
    const result = await copyTextToClipboard(password);
    toast[result.ok ? "success" : "error"](t(result.ok ? "subscription.familySharing.passwordCopied" : "subscription.familySharing.passwordCopyFailed"));
  };

  return <section className="grid gap-4">
    {showEnabledControl ? <div className="flex items-center justify-between gap-4">
      <div className="min-w-0"><Label htmlFor={id("familySharingEnabled")} className={`flex items-center gap-2 text-sm font-medium ${disableBlocked ? "cursor-not-allowed" : "cursor-pointer"}`}><UsersRound className="h-4 w-4" />{t("subscription.familySharing.title")}</Label><p id={id("familySharingHelp")} className={`mt-1 text-xs leading-5 ${disableBlocked ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{t(disableBlocked ? "subscription.familySharing.disableBlocked" : "subscription.familySharing.help", disableBlocked ? { count: occupiedSeats } : undefined)}</p></div>
      <Switch id={id("familySharingEnabled")} checked={value.enabled} disabled={disableBlocked} onCheckedChange={setSharingEnabled} aria-label={t("subscription.familySharing.title")} aria-describedby={id("familySharingHelp")} />
    </div> : null}
    {value.enabled ? <div
      className={showEnabledControl ? "grid gap-4 border-t border-border pt-3" : "grid gap-4"}
      data-subscription-validation-field="familySharing"
      tabIndex={-1}
      aria-invalid={Boolean(error)}
      aria-describedby={error ? id("familySharing-error") : undefined}
    >
      <FormFieldRow alignAt="sm" rowClassName="sm:grid-cols-[minmax(0,1fr)_8rem]">
        <FormField id={id("familySharingLoginAccount")} label={t("subscription.familySharing.loginAccount")} description={t("subscription.familySharing.loginAccountHelp")}>{(field) => <Input id={field.id} value={value.loginAccount} onChange={(event) => update("loginAccount", event.target.value)} placeholder={t("subscription.familySharing.loginAccountPlaceholder")} autoComplete="username" required aria-describedby={field.describedBy} />}</FormField>
        <FormField id={id("familySharingCapacity")} label={t("subscription.familySharing.capacity")}>{(field) => <Input id={field.id} type="number" min={1} max={100} value={value.capacity} onChange={(event) => update("capacity", event.target.value)} required aria-describedby={field.describedBy} />}</FormField>
      </FormFieldRow>
      <fieldset className="grid gap-2"><legend className="text-sm font-medium">{t("sharing.verificationMethod")}</legend><div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {([ ["email", "sharing.emailMethod", Mail], ["totp", "sharing.totpMethod", ShieldCheck], ["none", "sharing.disabledMethod", Ban] ] as const).map(([choice, label, Icon]) => {
          const selected = mode === choice;
          return <label key={choice} className={`relative flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ${selected ? "border-primary bg-primary/10 text-primary" : "border-border bg-background hover:bg-muted/50"}`}><input className="absolute inset-0 cursor-pointer opacity-0" type="radio" name={id("verificationMode")} value={choice} checked={selected} onChange={() => setVerificationMode(choice)} /><Icon className="h-4 w-4" />{t(label)}</label>;
        })}
      </div></fieldset>
      {mode === "totp" ? <FormField id={id("familySharingTotpAccount")} label={t("sharing.totpSelect")}>{(field) => <>
        <select id={field.id} aria-label={t("sharing.totpRecord")} aria-describedby={field.describedBy} className="min-h-11 w-full min-w-0 rounded-md border border-border bg-background px-3 text-sm" value={value.totpAccountId ?? ""} disabled={totpLoading || totpFailed || totpMatches.length === 0} onChange={(event) => update("totpAccountId", event.target.value)}>
          <option value="">{t("sharing.totpSelectPlaceholder")}</option>
          {totpMatches.map((account) => <option key={account.id} value={account.id}>{account.platformName} #{account.accountNumber} · {account.account}{account.serviceName ? ` · ${account.serviceName}` : ""}</option>)}
        </select>
        <div className="text-xs" role="status">
          {totpLoading ? <span className="text-muted-foreground">{t("sharing.totpMatching")}</span> : totpFailed ? <span className="text-destructive">{t("sharing.totpLoadError")}</span> : totpMatches.length === 0 ? <span className="text-destructive">{t("sharing.totpMissing")}</span> : totpMatches.length === 1 ? <span className="text-primary">{t("sharing.totpMatched")}{totpMatches[0]!.platformName} #{totpMatches[0]!.accountNumber}</span> : null}
        </div>
      </>}</FormField> : null}

      {mode === "email" ? <FormField id={id("familySharingMailbox")} label={t("sharing.mailboxSelection")}>{(field) => <SearchableSelect
        id={field.id}
        value={matchedMailbox?.id ?? "__unselected__"}
        onValueChange={(selected) => {
          const mailboxId = selected === "__unselected__" ? "" : selected;
          setMailboxExplicitlyCleared(!mailboxId);
          if (mailboxId !== value.mailboxId) onChange({ ...value, mailboxId, folderIds: [], verificationLink: "" });
        }}
        options={[{ value: "__unselected__", label: t("sharing.mailboxUnselected") }, ...mailboxes.map((mailbox) => ({ value: mailbox.id, label: formatMailboxLabel(mailbox), keywords: [mailbox.address] }))]}
        placeholder={inboxLoading ? t("sharing.loadingLinks") : t("sharing.mailboxUnselected")}
        searchPlaceholder={t("sharing.searchMailbox")}
        emptyMessage={t("sharing.mailboxNoMatches")}
        disabled={inboxLoading}
        aria-label={t("sharing.mailboxSelection")}
        aria-describedby={field.describedBy}
        initialRenderLimit={0}
        renderValue={(option) => option?.label ?? t("sharing.mailboxUnselected")}
        renderOption={(option) => option.label}
      />}</FormField> : null}
      {mode === "email" && inboxFailed && <p role="alert" className="text-xs text-destructive">{t("sharing.loadLinksFailed")}</p>}
      {mode === "email" && mailboxId && <fieldset className="grid min-w-0 gap-2">
        <details key={mailboxId} open={showEnabledControl} className="group rounded-md border bg-background">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <Folder className="size-4 shrink-0 text-primary" />
            {t("sharing.authorizedFolders")}
            <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground">
              {folders.filter(folder => selectedFolders.includes(folder.id)).map(folderLabel).join("、")}
            </span>
            <span className="shrink-0 text-xs tabular-nums">{selectedFolders.length} / {folders.length}</span>
            <ChevronDown className="size-4 shrink-0 group-open:rotate-180" />
          </summary>
          <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto overscroll-contain border-t p-2 sm:grid-cols-2">
            {folders.map(folder => <label key={folder.id} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-md px-3 text-sm hover:bg-muted has-checked:bg-primary/10 has-checked:text-primary">
              <input className="size-4 shrink-0 accent-primary" type="checkbox" aria-label={folderLabel(folder)} checked={selectedFolders.includes(folder.id)} onChange={event => {
                const ids = selectedFolders.filter(id => id !== folder.id && folders.some(item => item.id === id));
                if (event.target.checked) ids.push(folder.id);
                onChange({ ...value, mailboxId, folderIds: ids.sort(), verificationLink: "" });
              }} /><span className="min-w-0 wrap-anywhere">{folderLabel(folder)}</span>
            </label>)}
          </div>
        </details>
        <p role="status" className="text-xs text-muted-foreground">{folderError ? t("sharing.loadLinksFailed") : t("sharing.memberFolders")}</p>
        <label className="mt-1 flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
          {t("sharing.recentMailRange")}
          <select className="h-10 rounded-md border bg-background px-3 text-sm" value={value.windowMinutes ?? 30} onChange={e=>update("windowMinutes",Number(e.target.value))}>
            {ranges.map(r=><option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </label>
        <p className="text-xs text-muted-foreground">{t("sharing.mailWindowHint")}</p>
      </fieldset>}
      <FormField id={id("familySharingPassword")} label={t("subscription.familySharing.password")} description={t(value.hasPassword ? "subscription.familySharing.passwordKeepHint" : "subscription.familySharing.passwordOptionalHint")}>{(field) => <div className="relative">
        <Input id={field.id} type={passwordVisible ? "text" : "password"} value={value.password} onChange={(event) => update("password", event.target.value)} placeholder={value.hasPassword ? value.passwordMask : t("subscription.familySharing.passwordPlaceholder")} autoComplete="new-password" aria-describedby={field.describedBy} className="pr-32" />
        <Button type="button" variant="ghost" size="icon" className="absolute right-22 top-0 h-full w-11" aria-label={t("subscription.familySharing.generatePassword")} title={t("subscription.familySharing.generatePassword")} onClick={() => { update("password", generateFamilySharingPassword()); setPasswordVisible(true); toast.success(t("subscription.familySharing.passwordGenerated")); }}><RefreshCw className="h-4 w-4" /></Button>
        {value.hasPassword || value.password ? <Button type="button" variant="ghost" size="icon" className="absolute right-11 top-0 h-full w-11" disabled={passwordLoading} onClick={() => void copyPassword()} aria-label={t("subscription.familySharing.copyPassword")}><Copy className="h-4 w-4" /></Button> : null}
        <Button type="button" variant="ghost" size="icon" className="absolute right-0 top-0 h-full w-11" disabled={passwordLoading} onClick={() => void togglePassword()} aria-label={t(passwordVisible ? "subscription.familySharing.hidePassword" : "subscription.familySharing.showPassword")}>{passwordLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : passwordVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</Button>
      </div>}</FormField>
      <div className="grid gap-3 rounded-md border border-border bg-muted/20 p-3">
        <FormField id={id("familySharingAdditionalCredentialName")} label={t("subscription.familySharing.additionalCredentialName")} description={t("subscription.familySharing.additionalCredentialHelp")}>{(field) => <Input
          id={field.id}
          value={value.additionalCredentialName}
          onChange={(event) => onChange({ ...value, additionalCredentialName: event.target.value, removeAdditionalCredential: false })}
          placeholder={t("subscription.familySharing.additionalCredentialNamePlaceholder")}
          maxLength={80}
          aria-describedby={field.describedBy}
        />}</FormField>
        <FormField id={id("familySharingAdditionalCredentialValue")} label={t("subscription.familySharing.additionalCredentialValue")} description={value.hasAdditionalCredential && !value.removeAdditionalCredential ? t("subscription.familySharing.additionalCredentialKeepHint") : undefined}>{(field) => <div className="relative">
          <Input
            id={field.id}
            value={value.additionalCredentialValue || savedAdditionalCredentialValue}
            onChange={(event) => {
              setSavedAdditionalCredentialValue("");
              onChange({ ...value, additionalCredentialValue: event.target.value, removeAdditionalCredential: false });
            }}
            placeholder={additionalCredentialLoading ? t("subscription.familySharing.additionalCredentialLoading") : t("subscription.familySharing.additionalCredentialValuePlaceholder")}
            maxLength={1024}
            aria-describedby={field.describedBy}
            className={(value.additionalCredentialValue || savedAdditionalCredentialValue || value.hasAdditionalCredential) && !value.removeAdditionalCredential ? "pr-12" : undefined}
            disabled={additionalCredentialLoading}
          />
          {(value.additionalCredentialValue || savedAdditionalCredentialValue || value.hasAdditionalCredential) && !value.removeAdditionalCredential ? <Button type="button" variant="ghost" size="icon" className="absolute right-0 top-0 h-full w-11" disabled={additionalCredentialLoading} aria-label={t("subscription.familySharing.copyAdditionalCredential")} onClick={async () => {
            let credential = value.additionalCredentialValue || savedAdditionalCredentialValue;
            if (!credential && subscriptionId) {
              setAdditionalCredentialLoading(true);
              try { credential = (await subscriptionService.familyCredentials(subscriptionId)).additionalCredential?.value ?? ""; }
              catch { toast.error(t("subscription.familySharing.additionalCredentialUnavailable")); }
              finally { setAdditionalCredentialLoading(false); }
            }
            if (!credential) return;
            const result = await copyTextToClipboard(credential);
            toast[result.ok ? "success" : "error"](t(result.ok ? "subscription.familySharing.additionalCredentialCopied" : "subscription.familySharing.additionalCredentialCopyFailed"));
          }}>{additionalCredentialLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />}</Button> : null}
        </div>}</FormField>
        {value.hasAdditionalCredential && !value.removeAdditionalCredential ? <Button type="button" variant="ghost" size="sm" className="w-fit px-0 text-muted-foreground hover:bg-transparent hover:text-destructive" onClick={() => {
          setSavedAdditionalCredentialValue("");
          onChange({ ...value, additionalCredentialName: "", additionalCredentialValue: "", removeAdditionalCredential: true });
        }}>{t("subscription.familySharing.removeAdditionalCredential")}</Button> : null}
      </div>
      <FieldError id={id("familySharing-error")} message={error} />
    </div> : null}
  </section>;
}
