import { useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "./ui/dropdown-menu";

type Platform = { name: string; label: string; count: number };

export function MemberPlatforms({
  items,
  value,
  onChange,
}: {
  items: Platform[];
  value: string;
  onChange: (name: string) => void;
}) {
  const { t } = useI18n();
  const strip = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(items.length);
  const ordered = items.slice();
  const index = ordered.findIndex((item) => item.name === value);
  if (limit < items.length && index > 1) ordered.splice(1, 0, ...ordered.splice(index, 1));
  useLayoutEffect(() => {
    const bar = strip.current!,
      probe = measure.current!;
    function fit() {
      const gap = parseFloat(getComputedStyle(probe).columnGap);
      const widths = Array.from(probe.children, (el) => el.getBoundingClientRect().width + gap);
      const more = widths.pop()!;
      let remaining = bar.clientWidth + gap;
      if (widths.reduce((a, b) => a + b, 0) <= remaining) {
        setLimit(widths.length);
        return;
      }
      remaining -= more;
      let n = 0;
      for (const width of widths) {
        if (width > remaining) break;
        remaining -= width;
        n++;
      }
      setLimit(n);
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(bar);
    observer.observe(probe);
    return () => observer.disconnect();
  }, [items, value, limit]);
  const chip = ({ label, count }: Platform) => (
    <>
      <span className="truncate">{label}</span>
      <span className="tabular-nums opacity-65">{count}</span>
    </>
  );
  const more = (
    <>
      {t("sharing.morePlatforms")}
      <ChevronDown size={14} />
    </>
  );
  return (
    <div ref={strip} className="member-platforms" role="group" aria-label={t("sharing.platformFilter")}>
      <div className="platform-probe" ref={measure} aria-hidden="true">
        {ordered.map((item) => (
          <span key={item.name}>{chip(item)}</span>
        ))}
        <span>{more}</span>
      </div>
      {ordered.slice(0, limit).map((item) => (
        <button key={item.name} aria-pressed={item.name === value} onClick={() => onChange(item.name)}>
          {chip(item)}
        </button>
      ))}
      {limit < ordered.length && (
        <DropdownMenu>
          <DropdownMenuTrigger aria-pressed={ordered.slice(limit).some((item) => item.name === value)}>
            {more}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-72 overflow-y-auto">
            {ordered.slice(limit).map((item) => (
              <DropdownMenuItem
                key={item.name}
                className="justify-between gap-4"
                onSelect={() => onChange(item.name)}
              >
                {chip(item)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
