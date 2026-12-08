import { BookOpen, ChevronUp, HardDrive, Languages, LogOut, Moon, RefreshCw, Settings, Sun, Tag } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useSystemVersion } from "@/hooks/use-system-version";
import { clientBuildVersion } from "@/lib/client-build-info";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "@/components/ui/sonner";
import { useUpdateSettings } from "@/hooks/use-settings";
import { useI18n } from "@/i18n/I18nProvider";
import type { Locale } from "@/i18n/locales";
import { authClient } from "@/lib/auth-client";
import { PRODUCT_NAME } from "@/lib/product-brand";
import { useRouter } from "@/lib/router";
import { useTheme } from "@/lib/theme-provider";
import { cn } from "@/lib/utils";

const InterfaceStyleSelector = lazy(() => import("@/components/interface-style-selector"));
const helpPages: Record<Locale, string> = { "zh-CN": "README.zh-CN.md", "en-US": "README.md" };

export function AccountMenu({ compact = false, className, onOpenVersion }: {
  compact?: boolean;
  className?: string;
  onOpenVersion?: () => void;
}) {
  const { data } = authClient.useSession();
  const { t, locale, commitLocalePreference } = useI18n();
  const updateSettings = useUpdateSettings();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [signingOut, setSigningOut] = useState(false);
  const user = data?.user;
  const { data: version } = useSystemVersion(Boolean(onOpenVersion), false);
  const name = user?.name || user?.email || PRODUCT_NAME;
  const initial = Array.from(name)[0]?.toUpperCase();
  const helpPage = helpPages[locale];

  const selectLanguage = async (next: Locale) => {
    try {
      const saved = await updateSettings.mutateAsync({ localePreference: next });
      commitLocalePreference(saved.settings.localePreference);
    } catch {
      toast.error(t("settings.saveFailed"), { description: t("settings.saveFailedDescription") });
    }
  };

  const logout = async () => {
    setSigningOut(true);
    try {
      await authClient.signOut();
      toast.success(t("header.logoutSuccessTitle"));
      router.replace("/login");
    } catch {
      toast.error(t("header.logoutFailedTitle"), { description: t("error.generic") });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <DropdownMenu mobilePresentation={compact ? "anchored" : "sheet"}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="account-menu-trigger"
          aria-label={`${name} · ${t("nav.settings")}`}
          title={`${name} · ${t("nav.settings")}`}
          className={cn("flex min-h-11 items-center gap-3 rounded-md px-2 text-left transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary", compact ? "w-11 shrink-0 justify-center px-0" : "w-full", className)}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-semibold text-background">
            {initial}
          </span>
          {compact && <span className="hidden min-w-0 text-center leading-tight xl:block">
            <span className="block truncate text-xs font-semibold">{name}</span>
            <span className="block text-[10px] uppercase text-muted-foreground">{user?.role}</span>
          </span>}
          {!compact && <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{name}</span>
              <span className="block truncate text-xs text-muted-foreground">{user?.email}</span>
            </span>
            <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" />
          </>}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={compact ? "bottom" : "top"} align={compact ? "end" : "start"} sideOffset={8} className="account-menu w-64 max-w-[calc(100vw-24px)] overflow-y-auto rounded-lg p-2" mobileDetent="large" mobileTitle={t("nav.settings")}>
        <DropdownMenuLabel className="min-w-0 px-2 py-3 text-center">
          <span aria-hidden="true" className="mx-auto mb-2 grid size-12 place-items-center rounded-full bg-primary text-lg text-primary-foreground">{initial}</span>
          <span className="block truncate">{name}</span>
          <span className="block truncate text-xs font-normal text-muted-foreground">{user?.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="account-menu-action" onSelect={() => router.push("/settings")}>
          <Settings className="h-4 w-4" />{t("nav.settings")}
        </DropdownMenuItem>
        <DropdownMenuItem className="account-menu-action" onSelect={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
          {resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}{t("header.toggleTheme")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <Suspense fallback={null}><InterfaceStyleSelector menu /></Suspense>
        <DropdownMenuRadioGroup aria-label={t("settings.language")} className="account-language-menu" value={locale}
          onValueChange={(value) => { if (value === "zh-CN" || value === "en-US") void selectLanguage(value); }}>
          <Languages aria-hidden="true" className="size-4 text-muted-foreground" />
          <DropdownMenuRadioItem value="zh-CN" disabled={updateSettings.isPending} onSelect={(event) => event.preventDefault()}>{t("locale.zhCN")}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="en-US" disabled={updateSettings.isPending} onSelect={(event) => event.preventDefault()}>{t("locale.enUS")}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuItem className="account-menu-action" onSelect={() => router.push("/settings#settings-cloud-backup")}>
          <HardDrive className="size-4" />{t("settings.sectionNav.cloudBackup")}
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="account-menu-action">
          <a href={`https://github.com/zxyszx/subnest/blob/main/${helpPage}`} target="_blank" rel="noopener noreferrer">
            <BookOpen className="size-4" />{t("sharing.userGuide")}
          </a>
        </DropdownMenuItem>
        {onOpenVersion && user?.role === "admin" ? <DropdownMenuItem className="account-menu-action" onSelect={onOpenVersion}>
          <RefreshCw className="size-4" />{t("system.recheck")}
        </DropdownMenuItem> : null}
        {onOpenVersion && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="account-menu-action" onSelect={onOpenVersion}>
              <Tag className="size-4" />
              {t("system.badgeVersion", { version: version?.currentVersion ?? clientBuildVersion })}
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={signingOut} className="account-menu-action text-destructive focus:text-destructive" onSelect={() => void logout()}>
          <LogOut className="h-4 w-4" />{t("header.logout")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
