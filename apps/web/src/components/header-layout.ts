import { cn } from "@/lib/utils";

export const headerLayout = {
  shell: "relative sticky top-0 z-50 border-b border-primary/20 bg-background/80 backdrop-blur supports-backdrop-filter:bg-background/60",
  inner: "mx-auto flex h-16 w-full items-center justify-between gap-3 px-4 sm:px-6",
  primaryCluster: "flex min-w-0 items-center gap-4 sm:gap-6",
  brandCluster: "flex min-w-0 items-center gap-2 sm:gap-3",
  brandTextGroup: "relative h-9 min-w-0",
  brandTitleLink:
    "flex h-9 min-w-0 items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
  brandTitle: "truncate text-base font-semibold leading-none tracking-tight text-primary",
  desktopNav: "hidden min-w-0 items-center gap-2 md:flex md:gap-3",
  desktopNavIcon: "h-4.5 w-4.5 shrink-0",
  desktopNavLabel: "whitespace-nowrap",
  desktopNavSkeletonLabel: "h-4 w-16",
  actions: "flex min-w-0 shrink-0 items-center justify-end gap-2",
  mobileNav: "fixed inset-x-0 bottom-0 z-50 grid min-h-16 grid-cols-5 border-t border-border/80 bg-card/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur-xl lg:hidden",
  mobileNavIcon: "h-5 w-5",
} as const;

const headerDesktopNavLinkBase =
  "reference-nav-button focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring inline-flex h-9 w-auto shrink-0 items-center justify-start gap-2 border-2 border-border bg-background/75 px-3 text-sm font-semibold tracking-widest whitespace-nowrap transition-all";

const headerDesktopNavSkeletonItem =
  "flex h-10 w-auto items-center justify-start gap-2 rounded-lg px-3 xl:px-4";

const headerMobileNavLinkBase = "flex min-h-16 min-w-0 touch-manipulation flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-medium leading-tight transition-colors active:bg-primary/10";

export function getHeaderDesktopNavLinkClass(isActive: boolean) {
  return cn(
    headerDesktopNavLinkBase,
    isActive ? "border-primary/55 bg-primary/20 text-primary" : "text-foreground hover:bg-accent/35 hover:text-accent-foreground",
  );
}

export function getHeaderDesktopUtilityLinkClass(isActive: boolean) {
  return cn(
    "hidden h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:inline-flex",
    isActive ? "border-primary/55 bg-primary/20 text-primary" : "text-foreground hover:bg-accent/35 hover:text-accent-foreground",
  );
}

export function getHeaderDesktopNavSkeletonItemClass() {
  return headerDesktopNavSkeletonItem;
}

export function getHeaderMobileNavLinkClass(isActive: boolean) {
  return cn(headerMobileNavLinkBase, isActive ? "text-primary" : "text-muted-foreground");
}

/** Match the reference topbar: hide the wordmark first, then labels from the end. */
export function referenceNavCapacity(width: number, count: number) {
  const fullWidth = count * (115 + 12) - 12;
  const hideBrand = fullWidth > width - 430;
  const available = width - (hideBrand ? 340 : 430);
  return { hideBrand, compactCount: Math.max(0, Math.min(count, Math.ceil((fullWidth - available) / 71))) };
}
