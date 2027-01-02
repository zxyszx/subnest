/**
 * 弹窗设计系统原语。
 *
 * 架构位置：封装 Radix Dialog，并接入全站浮层容器，让弹窗内 Popover/Select/Dropdown
 * 挂到同一层级，避免 z-index 与滚动锁互相踩踏。
 *
 * 注意： 修改浮层容器逻辑会影响裁剪、配置管理和订阅表单中的嵌套浮层。
 */
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { FloatingPortalContainerProvider } from "@/components/ui/floating-portal-container";
import { useModalSurface } from "@/components/ui/use-modal-surface";
import { cn } from "@/lib/utils";

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    data-dialog-overlay=""
    className={cn(
      "fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

type DialogContentProps = React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  closeLabel?: string;
  hideClose?: boolean;
  dismissMode?: "default" | "explicit";
  layout?: "content" | "frame";
  overlayClassName?: string;
};

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({
  className,
  children,
  closeLabel = "Close",
  hideClose = false,
  dismissMode = "default",
  layout = "content",
  overlayClassName,
  onEscapeKeyDown,
  onInteractOutside,
  onPointerDownOutside,
  ...props
}, ref) => {
  const { contentRef, overlayRef } = useModalSurface();
  const [portalContainer, setPortalContainer] = React.useState<HTMLElement | null>(null);
  const setRefs = React.useCallback(
    (node: React.ElementRef<typeof DialogPrimitive.Content> | null) => {
      contentRef(node);
      setPortalContainer(node);
      if (typeof ref === "function") {
        ref(node);
      } else if (ref) {
        ref.current = node;
      }
    },
    [ref, contentRef],
  );

  return (
    <DialogPortal>
      <DialogOverlay ref={overlayRef} data-modal-overlay="" className={overlayClassName} />
      <DialogPrimitive.Content
        ref={setRefs}
        data-modal-content=""
        className={cn(
          "h5-dialog-panel fixed inset-0 z-50 m-auto flex max-w-lg flex-col gap-4 overflow-hidden rounded-lg border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
          layout === "content" && "h-fit",
          className,
        )}
        // 表单/敏感工作流只能走弹窗内的 X、取消、关闭、完成按钮，避免外部点击或 Escape 丢弃本地编辑状态。
        onEscapeKeyDown={(event) => {
          onEscapeKeyDown?.(event);
          if (dismissMode === "explicit") event.preventDefault();
        }}
        onInteractOutside={(event) => {
          onInteractOutside?.(event);
          if (dismissMode === "explicit") event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          onPointerDownOutside?.(event);
          if (dismissMode === "explicit") event.preventDefault();
        }}
        {...props}
      >
        <FloatingPortalContainerProvider container={portalContainer}>
          {children}
          {!hideClose && <DialogPrimitive.Close
            data-dialog-close=""
            className="absolute right-1.5 top-1.5 z-20 grid size-11 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none sm:right-3 sm:top-3 sm:size-9"
          >
            <X className="size-5" aria-hidden="true" />
            <span className="sr-only">{closeLabel}</span>
          </DialogPrimitive.Close>}
        </FloatingPortalContainerProvider>
      </DialogPrimitive.Content>
    </DialogPortal>
  );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col gap-1.5 text-center sm:text-left", className)} {...props} />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
