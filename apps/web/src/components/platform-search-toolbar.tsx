import { useEffect, useRef, type ChangeEventHandler, type ReactNode } from "react";
import { Search } from "lucide-react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PlatformFilterOption } from "@/components/platform-filter-bar";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface PlatformSearchToolbarProps {
  platforms: readonly PlatformFilterOption[];
  selectedPlatform: string | null;
  onPlatformChange: (value: string | null) => void;
  allLabel: string;
  leading?: ReactNode;
  actions?: ReactNode;
  platformAriaLabel: string;
  searchValue: string;
  onSearchChange: ChangeEventHandler<HTMLInputElement>;
  searchPlaceholder: string;
  searchName?: string;
  controls?: ReactNode;
  className?: string;
  testId?: string;
}

export function PlatformSearchToolbar({
  platforms,
  selectedPlatform,
  onPlatformChange,
  allLabel,
  leading,
  actions,
  platformAriaLabel,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  searchName,
  controls,
  className,
  testId,
}: PlatformSearchToolbarProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (document.querySelector('[role="dialog"]') || target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);


  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-2 xl:gap-3", className)} data-testid={testId}>
      {leading}
      <div className="relative min-w-0 flex-1 sm:min-w-36 sm:max-w-72">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input ref={searchInputRef} name={searchName} type="search" enterKeyHint="search" value={searchValue}
          onChange={onSearchChange} placeholder={searchPlaceholder} aria-label={searchPlaceholder}
          className="h-11 bg-background pl-9 md:h-10" />
      </div>
      {actions}
      <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
        <Select value={selectedPlatform === null ? "all" : "p:" + selectedPlatform}
          onValueChange={value => onPlatformChange(value === "all" ? null : value.slice(2))}>
          <SelectTrigger className="h-11 w-24 gap-1 px-2 sm:w-28 md:h-10 xl:w-32 [&>span]:truncate" aria-label={platformAriaLabel}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent mobileTitle={platformAriaLabel}>
            <SelectItem value="all">{allLabel}</SelectItem>
            {platforms.map(option => <SelectItem key={option.name} value={"p:" + option.name}>{option.label ?? option.name}</SelectItem>)}
          </SelectContent>
        </Select>
        {controls}
      </div>
    </div>
  );
}
