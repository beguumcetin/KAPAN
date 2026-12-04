import { cn } from "@/lib/utils";
import { CHART, RISK_LABEL_TR, riskColor, riskLevel } from "@/lib/riskPalette";

interface ProgressProps {
  value: number; // 0-1
  className?: string;
  showLabel?: boolean;
  colorByRisk?: boolean;
  /** Renk tek başına anlam taşımasın diye seviye metnini de göster. */
  showLevel?: boolean;
}

export function Progress({ value, className, showLabel, colorByRisk, showLevel }: ProgressProps) {
  const pct = Math.round(value * 100);
  const color = colorByRisk ? riskColor(value) : CHART.accent;

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
      {showLabel && (
        <span className="w-9 text-right font-mono text-xs" style={{ color }}>
          {pct}%
        </span>
      )}
      {showLevel && colorByRisk && (
        <span className="w-14 text-right text-[10px] font-semibold" style={{ color }}>
          {RISK_LABEL_TR[riskLevel(value)]}
        </span>
      )}
    </div>
  );
}
