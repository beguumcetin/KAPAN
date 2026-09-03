import * as RadixDialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dialog = RadixDialog.Root;
export const DialogTrigger = RadixDialog.Trigger;

export function DialogContent({
  className,
  children,
  title,
}: {
  className?: string;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm data-[state=open]:animate-fade-in" />
      <RadixDialog.Content
        className={cn(
          "fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2",
          "w-full max-w-2xl max-h-[90vh] overflow-y-auto",
          "rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl",
          "data-[state=open]:animate-fade-in",
          className
        )}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          {title && <RadixDialog.Title className="text-base font-semibold text-slate-100">{title}</RadixDialog.Title>}
          <RadixDialog.Close className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors">
            <X size={18} />
          </RadixDialog.Close>
        </div>
        <div className="p-6">{children}</div>
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}
