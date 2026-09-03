import { cn } from "@/lib/utils";
import { riskColor } from "@/lib/utils";

interface ProgressProps {
  value: number; // 0-1
  className?: string;
  showLabel?: boolean;
  colorByRisk?: boolean;
}

export function Progress({ value, className, showLabel, colorByRisk }: ProgressProps) {
  const pct = Math.round(value * 100);
  const color = colorByRisk ? riskColor(value) : "#0EA5E9";

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="flex-1 h-1.5 rounded-full bg-slate-700 overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
      {showLabel && (
        <span className="text-xs font-mono w-9 text-right" style={{ color }}>
          {pct}%
        </span>
      )}
    </div>
  );
}
