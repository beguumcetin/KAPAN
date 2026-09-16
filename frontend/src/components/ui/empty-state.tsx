import { Inbox } from "lucide-react";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  /** Ne bulunamadı — ör. "Bu filtrede alert yok". */
  title: string;
  /** Neden boş olduğu ve kullanıcının ne yapabileceği. */
  hint?: string;
  icon?: React.ElementType;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  title,
  hint,
  icon: Icon = Inbox,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center",
        className,
      )}
    >
      <Icon size={22} className="text-slate-600" />
      <div className="space-y-1">
        <p className="text-sm font-semibold text-slate-300">{title}</p>
        {hint && <p className="max-w-xs text-xs text-slate-500">{hint}</p>}
      </div>
      {action}
    </div>
  );
}
