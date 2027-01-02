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
import { ReceiptText, Wallet, ContactRound, LayoutDashboard, List, CalendarDays, BarChart3, Settings, UsersRound, ShieldCheck, Inbox, MoreHorizontal, Menu, Moon, Sun, PanelLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { lazy, Suspense, useState, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { SubscriptionFormSubmission } from '@/types/subscription';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AccountMenu } from '@/components/account-menu';
import { RenewletBrandMark } from '@/components/brand/renewlet-brand-mark';
import { getHeaderDesktopNavLinkClass, headerLayout } from '@/components/header-layout';
import { authClient } from '@/lib/auth-client';
import { useI18n } from '@/i18n/I18nProvider';
import type { MessageKey } from '@/i18n/messages';
import { RouteProgress } from '@/components/route-progress';
import { PRODUCT_NAME } from '@/lib/product-brand';
import { useTheme } from '@/lib/theme-provider';

const AddSubscriptionDialog = lazy(async () => {
  const module = await import('@/components/add-subscription-dialog');
  return { default: module.AddSubscriptionDialog };
});
const SystemUpdateDialog = lazy(() => import('@/components/system-update-dialog').then(({ SystemUpdateDialog }) => ({ default: SystemUpdateDialog })));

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

type NavIconKey = "orders" | "members" | "dashboard" | "subscriptions" | "funds" | "sharing" | "sharedInbox" | "online2fa" | "calendar" | "statistics" | "settings";
type NavItem = { path: string; labelKey: MessageKey; icon: NavIconKey; adminOnly?: boolean };

/** 导航项配置：路径 / 文案 / 图标 key。 */
const navItems: NavItem[] = [
  { path: '/', labelKey: 'nav.dashboard', icon: "dashboard" },
  { path: '/subscriptions', labelKey: 'nav.subscriptions', icon: "subscriptions" },
  { path: '/funds', labelKey: 'nav.funds', icon: "funds" },
  { path: '/sharing', labelKey: 'nav.sharing', icon: "sharing" },
  { path: '/users', labelKey: 'sharing.members', icon: "members" },
  { path: '/online-2fa', labelKey: 'nav.online2fa', icon: "online2fa" },
  { path: '/shared-inboxes', labelKey: 'nav.sharedInbox', icon: "sharedInbox", adminOnly: true },
  { path: '/calendar', labelKey: 'nav.calendar', icon: "calendar" },
  { path: '/orders', labelKey: 'sharing.orders', icon: "orders" },
  { path: '/statistics', labelKey: 'nav.statistics', icon: "statistics" },
  { path: '/settings', labelKey: 'nav.settings', icon: "settings" },
];
const illustratedNavIcons: Record<NavIconKey, string> = {
  members: "users", dashboard: "home", subscriptions: "subscription", funds: "packages", sharing: "nodes", sharedInbox: "subscribe-files",
  online2fa: "certificates", calendar: "templates", orders: "custom-rules", statistics: "logs", settings: "settings",
};

function HeaderNavIcon({ icon, className }: { icon: NavIconKey; className: string }) {
  return <span className={`header-nav-icon ${className}`} aria-hidden="true">
    {renderNavIcon(icon, "header-nav-outline size-full")}
    <img className="header-nav-illustration hidden size-full object-contain" src={`/images/anime-nav/${illustratedNavIcons[icon]}.png`} alt="" loading="lazy" />
  </span>;
}

function renderNavIcon(icon: NavIconKey, className: string) {
  switch (icon) {
    case "members":
      return <ContactRound className={className} />;
    case "dashboard":
      return <LayoutDashboard className={className} />;
    case "subscriptions":
      return <List className={className} />;
    case "funds":
      return <Wallet className={className} />;
    case "sharing":
      return <UsersRound className={className} />;
    case "sharedInbox":
      return <Inbox className={className} />;
    case "online2fa":
      return <ShieldCheck className={className} />;
    case "calendar":
      return <CalendarDays className={className} />;
    case "orders":
      return <ReceiptText className={className} />;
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
  const navRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [hiddenPaths, setHiddenPaths] = useState<string[]>([]);
  const desktopPrimaryItems = visibleNavItems.filter(item => !hiddenPaths.includes(item.path));
  const desktopMoreItems = visibleNavItems.filter(item => hiddenPaths.includes(item.path));
  const desktopMoreActive = desktopMoreItems.some((item) => pathname === item.path || pathname.startsWith(`${item.path}/`));
  useEffect(() => {
    const nav = navRef.current;
    const measure = measureRef.current;
    if (!nav || !measure) return;
    const update = () => {
      if (!nav.clientWidth) return;
      const widths = Array.from(measure.children, item => item.getBoundingClientRect().width);
      const moreWidth = widths.pop() ?? 0;
      const gap = parseFloat(getComputedStyle(nav).columnGap) || 0;
      let used = widths.reduce((total, width) => total + width + gap, -gap);
      // Keep orders and statistics adjacent as secondary tools move into More.
      const hidden: string[] = [];
      if (used > nav.clientWidth) {
        used += moreWidth + gap;
        const links = Array.from(measure.children).slice(0, -1);
        const priority = ["/settings", "/calendar", "/shared-inboxes", "/online-2fa", "/funds", "/statistics", "/orders", "/users", "/sharing", "/subscriptions", "/"];
        for (const path of priority) {
          if (used <= nav.clientWidth) break;
          const index = links.findIndex(el => el.getAttribute("data-path") === path);
          if (index < 0) continue;
          used -= widths[index]! + gap;
          hidden.push(path);
        }
      }
      setHiddenPaths(hidden);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [sidebar, visibleNavItems.length]);



  return (
    <>
    <header className={headerLayout.shell} data-testid="app-header" data-sidebar={sidebar ? (collapsed ? "collapsed" : "expanded") : undefined}>
      <RouteProgress />
      <div className={headerLayout.inner} data-testid="app-header-inner">
        <div className={`${headerLayout.primaryCluster} flex-1 max-md:gap-1`}>
          <button ref={mobileMenuTrigger} type="button" className="order-3 reference-nav-button flex h-11 w-11 shrink-0 items-center justify-center border-2 border-border bg-background/75 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring md:hidden" aria-label={t("nav.more")} aria-expanded={mobileMenuOpen} aria-controls="mobile-primary-navigation" onClick={() => setMobileMenuOpen((value) => !value)} data-testid="app-header-mobile-menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className={headerLayout.brandCluster} data-header-brand>
            <RenewletBrandMark size="sm" href="/" data-testid="app-header-brand-mark" />
            <div className={`${headerLayout.brandTextGroup} md:hidden lg:block`} data-header-brand-text>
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
          {!sidebar && <nav ref={navRef} className={`${headerLayout.desktopNav} relative flex-1`} data-testid="app-header-desktop-nav">
            <div aria-hidden="true" className="pointer-events-none invisible absolute inset-x-0 h-0 overflow-hidden">
            <div ref={measureRef} className="flex w-max">
              {visibleNavItems.map(item => <span data-path={item.path} key={item.path} className={getHeaderDesktopNavLinkClass(false)}>
                <HeaderNavIcon icon={item.icon} className={headerLayout.desktopNavIcon} />
                <span className={headerLayout.desktopNavLabel}>{t(item.labelKey)}</span>
              </span>)}
              <span className={`${getHeaderDesktopNavLinkClass(false)} w-9 justify-center px-2`}><MoreHorizontal className={headerLayout.desktopNavIcon} /></span>
            </div>
            </div>
            {desktopPrimaryItems.map((item) => (
              <NavLink
                key={item.path}
                href={item.path}
                end={item.path === "/"}
                title={t(item.labelKey)}
                aria-label={t(item.labelKey)}
                className={({ isActive }) => getHeaderDesktopNavLinkClass(isActive)}
              >
                <HeaderNavIcon icon={item.icon} className={headerLayout.desktopNavIcon} />
                <span className={headerLayout.desktopNavLabel}>{t(item.labelKey)}</span>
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
                <DropdownMenuContent align="start" className="w-52" aria-label={t("nav.moreDescription")}>
                  {desktopMoreItems.map((item) => (
                    <DropdownMenuItem
                      key={item.path}
                      className={pathname === item.path || pathname.startsWith(`${item.path}/`) ? "text-primary" : undefined}
                      onSelect={() => router.push(item.path)}
                    >
                      <HeaderNavIcon icon={item.icon} className="mr-3 h-4 w-4 shrink-0" />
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

          {isAuthenticated && systemDialogOpen ? (
            <Suspense fallback={null}><SystemUpdateDialog
              open={systemDialogOpen}
              onOpenChange={setSystemDialogOpen}
              canManageUpdates={sessionData?.user.role === "admin"}
              menuOnly
            /></Suspense>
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
          <HeaderNavIcon icon={item.icon} className="h-5 w-5 shrink-0" />{t(item.labelKey)}
        </NavLink>)}
      </nav> : null}
    </header>
    {sidebar && <nav className="workspace-side-nav hidden md:flex" aria-label={t("nav.sidebar")} data-testid="app-header-sidebar">
      {visibleNavItems.map((item) => (
        <NavLink key={item.path} href={item.path} end={item.path === "/"} title={t(item.labelKey)} aria-label={t(item.labelKey)}
          className={({ isActive }) => `${getHeaderDesktopNavLinkClass(isActive)} ${collapsed ? "justify-center px-0" : ""}`}>
          <HeaderNavIcon icon={item.icon} className={headerLayout.desktopNavIcon} />
          {!collapsed && <span>{t(item.labelKey)}</span>}
        </NavLink>
      ))}
    </nav>}
    </>
  );
}
