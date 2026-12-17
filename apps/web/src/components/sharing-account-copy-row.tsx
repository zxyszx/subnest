import type { ReactNode } from "react";
import { CopyButton } from "@/components/copy-button";

export function AccountCopyRow({
  icon,
  label,
  value,
  copyLabel,
  copyValue,
  getCopyValue,
  trailing,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  copyLabel: string;
  copyValue?: string | undefined;
  getCopyValue?: (() => Promise<string | null>) | undefined;
  trailing?: ReactNode;
}) {
  return (
    <div className="grid min-h-14 grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2.5 border-b px-3 py-2 last:border-b-0 lg:border-b-0">
      <div className="flex h-8 w-8 items-center justify-center rounded-md bg-muted text-muted-foreground [&_svg]:h-4 [&_svg]:w-4">{icon}</div>
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-0.5 truncate text-sm font-medium text-foreground" title={value}>{value}</div>
      </div>
      <div className="flex items-center gap-1">
        {trailing}
        {copyValue || getCopyValue ? <CopyButton value={copyValue} getValue={getCopyValue} label={copyLabel} /> : null}
      </div>
    </div>
  );
}
