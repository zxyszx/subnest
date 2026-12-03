import { createContext, useContext, type ReactNode } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";

export const SharingLinkTargetContext = createContext<string | null>(null);

export const EmbeddedSharingLinksContext = createContext(false);

/** Reuse link management in an account tab and in the standalone inbox workflow. */
export function SharingLinksSurface({ children, onClose, className }: {
  children: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  const embedded = useContext(EmbeddedSharingLinksContext);
  if (embedded) return <section className="min-w-0 space-y-4 p-1">{children}</section>;
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}><DialogContent className={className}>{children}</DialogContent></Dialog>;
}
