/**
 * 顶部导航栏（桌面）与三横线展开导航（移动端）。
 *
 * 作用：
 * - 提供全局导航（仪表盘/订阅/日历/统计/设置）
 * - 移动端账户菜单（设置、主题与退出）
 * - 可选：在支持的页面提供“新增订阅”入口
 *
 * 桌面使用横向导航；账户、主题与版本更新统一放在顶部。
 */

import Link, { NavLink } from '@/components/router-link';
import { usePathname, useRouter } from '@/lib/router';
import { LayoutDashboard, List, CalendarDays, BarChart3, Settings, UsersRound, ShieldCheck, Inbox, MoreHorizontal, Menu, Moon, Sun, PanelLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { lazy, Suspense, useState, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { SubscriptionFormSubmission } from '@/types/subscription';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AccountMenu } from '@/components/account-menu';
import { RenewletBrandMark } from '@/components/brand/renewlet-brand-mark';
import { getHeaderDesktopNavLinkClass, headerLayout, referenceNavCapacity } from '@/components/header-layout';
import { authClient } from '@/lib/auth-client';
import { SystemUpdateDialog } from '@/components/system-update-dialog';
import { useI18n } from '@/i18n/I18nProvider';
import type { MessageKey } from '@/i18n/messages';
import { RouteProgress } from '@/components/route-progress';
import { PRODUCT_NAME } from '@/lib/product-brand';
import { useTheme } from '@/lib/theme-provider';

const AddSubscriptionDialog = lazy(async () => {
  const module = await import('@/components/add-subscription-dialog');
  return { default: module.AddSubscriptionDialog };
});

interface HeaderProps {
  /** 新增订阅回调（传入订阅主体数据，不包含 id）。不传则隐藏“新增订阅”按钮。 */
  onAddSubscription?: (submission: SubscriptionFormSubmission) => void;
  /** 当前用户已有标签建议，用于新增订阅弹窗复用。 */
  availableTags?: readonly string[] | undefined;
  platformSuggestions?: readonly { name: string; logo?: string | null | undefined }[] | undefined;
  /** 订阅页专属快捷动作，渲染在“新增订阅”旁边。 */
  subscriptionActions?: ReactNode;
  /** 当前页面的主操作，渲染在主题与退出等全局工具之前。 */
  pageActions?: ReactNode;
}

type NavIconKey = "dashboard" | "subscriptions" | "sharing" | "sharedInbox" | "online2fa" | "calendar" | "statistics" | "settings";
type NavItem = { path: string; labelKey: MessageKey; icon: NavIconKey; adminOnly?: boolean };

/** 导航项配置：路径 / 文案 / 图标 key。 */
const navItems: NavItem[] = [
  { path: '/', labelKey: 'nav.dashboard', icon: "dashboard" },
  { path: '/subscriptions', labelKey: 'nav.subscriptions', icon: "subscriptions" },
  { path: '/sharing', labelKey: 'nav.sharing', icon: "sharing" },
  { path: '/online-2fa', labelKey: 'nav.online2fa', icon: "online2fa" },
  { path: '/shared-inboxes', labelKey: 'nav.sharedInbox', icon: "sharedInbox", adminOnly: true },
  { path: '/calendar', labelKey: 'nav.calendar', icon: "calendar" },
  { path: '/statistics', labelKey: 'nav.statistics', icon: "statistics" },
  { path: '/settings', labelKey: 'nav.settings', icon: "settings" },
];
const desktopPrimaryPaths = new Set(["/", "/subscriptions", "/sharing", "/statistics"]);

function renderNavIcon(icon: NavIconKey, className: string) {
  switch (icon) {
    case "dashboard":
      return <LayoutDashboard className={className} />;
    case "subscriptions":
      return <List className={className} />;
    case "sharing":
      return <UsersRound className={className} />;
    case "sharedInbox":
      return <Inbox className={className} />;
    case "online2fa":
      return <ShieldCheck className={className} />;
    case "calendar":
      return <CalendarDays className={className} />;
    case "statistics":
      return <BarChart3 className={className} />;
    case "settings":
      return <Settings className={className} />;
  }
}

/** Header 组件：全局导航 + 主题切换 + 新增订阅入口。 */
export function Header({ onAddSubscription, availableTags, platformSuggestions, subscriptionActions, pageActions }: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useI18n();
  const { resolvedTheme, setTheme } = useTheme();
  const { data: sessionData } = authClient.useSession();
  const [systemDialogOpen, setSystemDialogOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebar, setSidebar] = useState(() => {
    try { return localStorage.getItem("subnest_sidebar") === "1"; } catch { return false; }
  });
  const [collapsed, setCollapsed] = useState(false);
  const layoutLabel = t(sidebar ? "nav.switchToTop" : "nav.switchToSidebar");
  const mobileMenuTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => { setMobileMenuOpen(false); }, [pathname]);
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setMobileMenuOpen(false); mobileMenuTrigger.current?.focus(); }
    };
    const outside = (event: PointerEvent) => {
      const node = event.target;
      if (node instanceof Node && !mobileMenuTrigger.current?.closest("header")?.contains(node)) setMobileMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("keydown", onKeyDown); document.removeEventListener("pointerdown", outside); };
  }, [mobileMenuOpen]);
  const isAuthenticated = Boolean(sessionData?.user);
  const visibleNavItems = navItems.filter((item) => !item.adminOnly || sessionData?.user.role === "admin");
  const [wideNavigation, setWideNavigation] = useState(() => window.innerWidth >= 1536);
  const desktopPrimaryItems = visibleNavItems.filter((item) => wideNavigation || desktopPrimaryPaths.has(item.path));
  const desktopMoreItems = visibleNavItems.filter((item) => !wideNavigation && !desktopPrimaryPaths.has(item.path));
  const desktopMoreActive = desktopMoreItems.some((item) => pathname === item.path || pathname.startsWith(`${item.path}/`));
  const [navCapacity, setNavCapacity] = useState(() => referenceNavCapacity(1920, 4));
  useEffect(() => {
    const resize = () => {
      const width = window.innerWidth;
      setWideNavigation(width >= 1536);
      setNavCapacity(referenceNavCapacity(width, desktopPrimaryItems.length));
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [desktopPrimaryItems.length]);



  return (
    <>
    <header className={headerLayout.shell} data-testid="app-header" data-sidebar={sidebar ? (collapsed ? "collapsed" : "expanded") : undefined}>
      <RouteProgress />
      <div className={headerLayout.inner} data-testid="app-header-inner">
        <div className={headerLayout.primaryCluster}>
          <button ref={mobileMenuTrigger} type="button" className="reference-nav-button flex h-11 w-11 shrink-0 items-center justify-center border-2 border-border bg-background/75 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring md:hidden" aria-label={t("nav.more")} aria-expanded={mobileMenuOpen} aria-controls="mobile-primary-navigation" onClick={() => setMobileMenuOpen((value) => !value)} data-testid="app-header-mobile-menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className={headerLayout.brandCluster} data-header-brand>
            <RenewletBrandMark size="sm" href="/" data-testid="app-header-brand-mark" />
            <div className={`${headerLayout.brandTextGroup} ${navCapacity.hideBrand && !sidebar ? "hidden" : "hidden md:block"}`} data-header-brand-text>
              <Link
                href="/"
                className={headerLayout.brandTitleLink}
              >
                <span className={headerLayout.brandTitle}>{PRODUCT_NAME}</span>
              </Link>
            </div>
          </div>
          {sidebar && <button type="button" className={`${getHeaderDesktopNavLinkClass(false)} hidden w-9 justify-center px-2 md:inline-flex`}
            aria-label={t(collapsed ? "nav.expandSidebar" : "nav.collapseSidebar")}
            title={t(collapsed ? "nav.expandSidebar" : "nav.collapseSidebar")}
            aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? <ChevronRight className={headerLayout.desktopNavIcon} /> : <ChevronLeft className={headerLayout.desktopNavIcon} />}
          </button>}

          <span data-header-page-title className="hidden text-sm font-medium text-muted-foreground">{t(visibleNavItems.find((item) => item.path === pathname)?.labelKey ?? "nav.dashboard")}</span>
          {!sidebar && <nav className={headerLayout.desktopNav} data-testid="app-header-desktop-nav">
            {desktopPrimaryItems.map((item, index) => (
              <NavLink
                key={item.path}
                href={item.path}
                end={item.path === "/"}
                title={t(item.labelKey)}
                aria-label={t(item.labelKey)}
                className={({ isActive }) => `${getHeaderDesktopNavLinkClass(isActive)} ${index >= desktopPrimaryItems.length - navCapacity.compactCount ? "w-9 justify-center px-2" : ""}`}
              >
                {renderNavIcon(item.icon, headerLayout.desktopNavIcon)}
                <span className={`${headerLayout.desktopNavLabel} ${index >= desktopPrimaryItems.length - navCapacity.compactCount ? "hidden" : ""}`}>{t(item.labelKey)}</span>
              </NavLink>
            ))}
            {desktopMoreItems.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className={`${getHeaderDesktopNavLinkClass(desktopMoreActive)} w-9 justify-center px-2`}
                    aria-label={t("nav.more")}
                    aria-current={desktopMoreActive ? "page" : undefined}
                  >
                    <MoreHorizontal className={headerLayout.desktopNavIcon} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48 rounded-none border-2" aria-label={t("nav.moreDescription")}>
                  {desktopMoreItems.map((item) => (
                    <DropdownMenuItem
                      key={item.path}
                      className={pathname === item.path || pathname.startsWith(`${item.path}/`) ? "text-primary" : undefined}
                      onSelect={() => router.push(item.path)}
                    >
                      {renderNavIcon(item.icon, "mr-3 h-4 w-4 shrink-0")}
                      <span>{t(item.labelKey)}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </nav>}
        </div>

        <div className={headerLayout.actions} data-testid="app-header-actions">
          {onAddSubscription ? (
            <Suspense fallback={null}>
              <AddSubscriptionDialog onAdd={onAddSubscription} availableTags={availableTags} platformSuggestions={platformSuggestions} />
            </Suspense>
          ) : null}
          {onAddSubscription ? subscriptionActions : null}

          {pageActions}

          {isAuthenticated ? (
            <SystemUpdateDialog
              open={systemDialogOpen}
              onOpenChange={setSystemDialogOpen}
              canManageUpdates={sessionData?.user.role === "admin"}
              triggerClassName="shrink-0"
              badgeClassName="reference-nav-button header-version-badge h-9 max-w-24 border-2 px-2 text-xs sm:max-w-none"
            />
          ) : null}

          {isAuthenticated ? (
            <>
              <button type="button" className={`${getHeaderDesktopNavLinkClass(sidebar)} hidden w-9 justify-center px-2 md:inline-flex`}
                aria-label={layoutLabel} title={layoutLabel} aria-pressed={sidebar}
                onClick={() => {
                  setSidebar(!sidebar);
                  try { localStorage.setItem("subnest_sidebar", sidebar ? "0" : "1"); } catch { /* Keep the current layout. */ }
                }}>
                <PanelLeft className={headerLayout.desktopNavIcon} />
              </button>
              <button type="button" className={`${getHeaderDesktopNavLinkClass(false)} hidden w-9 justify-center px-2 md:inline-flex`}
                aria-label={t("header.toggleTheme")} title={t("header.toggleTheme")}
                onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
                {resolvedTheme === "dark" ? <Sun className={headerLayout.desktopNavIcon} /> : <Moon className={headerLayout.desktopNavIcon} />}
              </button>
              <AccountMenu compact onOpenVersion={() => setSystemDialogOpen(true)} className="reference-nav-button border-2 border-border bg-background/75 md:min-h-9 md:w-9 xl:w-auto xl:max-w-28 xl:gap-2 xl:px-1.5" />
            </>
          ) : null}

        </div>
      </div>

      {mobileMenuOpen ? <nav id="mobile-primary-navigation" aria-label={t("nav.moreDescription")} className="absolute left-4 top-full mt-2 grid max-h-[calc(var(--app-viewport-height)-5rem)] w-56 max-w-[calc(100vw-2rem)] gap-1 overflow-y-auto rounded-none border-2 border-border bg-background p-2 shadow-lg md:hidden" data-testid="app-header-mobile-nav">
        {visibleNavItems.map((item) => <NavLink key={item.path} href={item.path} end={item.path === "/"} onClick={() => setMobileMenuOpen(false)} className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm ${isActive ? "bg-primary/10 font-semibold text-primary" : "text-muted-foreground hover:bg-secondary"}`}>
          {renderNavIcon(item.icon, "h-5 w-5 shrink-0")}{t(item.labelKey)}
        </NavLink>)}
      </nav> : null}
    </header>
    {sidebar && <nav className="workspace-side-nav hidden md:flex" aria-label={t("nav.sidebar")} data-testid="app-header-sidebar">
      {visibleNavItems.map((item) => (
        <NavLink key={item.path} href={item.path} end={item.path === "/"} title={t(item.labelKey)} aria-label={t(item.labelKey)}
          className={({ isActive }) => `${getHeaderDesktopNavLinkClass(isActive)} ${collapsed ? "justify-center px-0" : ""}`}>
          {renderNavIcon(item.icon, headerLayout.desktopNavIcon)}
          {!collapsed && <span>{t(item.labelKey)}</span>}
        </NavLink>
      ))}
    </nav>}
    </>
  );
}
