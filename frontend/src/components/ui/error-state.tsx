import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ErrorStateProps {
  /** Ne yapılmaya çalışılıyordu — ör. "Alert listesi yüklenemedi". */
  title: string;
  /** Sunucudan dönen hata metni. Varsa aynen gösterilir. */
  detail?: string | null;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({ title, detail, onRetry, className }: ErrorStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-xl border border-danger/30 bg-danger/5 p-8 text-center",
        className,
      )}
    >
      <AlertCircle size={22} className="text-danger" />
      <div className="space-y-1">
        <p className="text-sm font-semibold text-slate-200">{title}</p>
        {detail && <p className="font-mono text-xs text-slate-500">{detail}</p>}
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw size={13} />
          Yeniden dene
        </Button>
      )}
    </div>
  );
}
