import { ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { useKpnRules } from "@/lib/useKpnRules";
import { RISK_LABEL_TR, severityBadge, severityBg, severityLevel } from "@/lib/riskPalette";
import { Tooltip } from "./tooltip";

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "danger" | "warning" | "success" | "info" | "outline" | "neutral";
}

const variants = {
  default: "bg-surface-2 text-fg",
  danger:  "bg-risk-critical/15 text-risk-critical border border-risk-critical/30",
  warning: "bg-risk-high/15 text-risk-high border border-risk-high/30",
  success: "bg-risk-low/15 text-risk-low border border-risk-low/30",
  info:    "bg-brand/15 text-brand border border-brand/30",
  outline: "border border-edge-strong text-fg-muted",
  // Nötr yüzey — renk taşımaz, yalnızca yapı belirtir.
  neutral: "bg-surface-2 text-fg-muted border border-edge-strong",
};

export function Badge({ variant = "default", className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
        variants[variant],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

/** Severity renk TAŞIR — seviye bilgisinin kendisi bu rozette. */
export function SeverityBadge({ severity }: { severity: string }) {
  const level = severityLevel(severity);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs",
        severityBadge(severity),
      )}
    >
      {RISK_LABEL_TR[level]}
    </span>
  );
}

/**
 * KPN kodu bir TİPOLOJİ etiketidir, risk seviyesi değil — bu yüzden renk
 * taşımaz. Nötr yüzey + ince kenarlık + ikon; kod metni okunur kalır.
 */
export function KpnBadge({ code }: { code: string }) {
  const { map } = useKpnRules();
  const def = map[code];
  const hoverText = def ? `${def.name}: ${def.description}` : code;
  const badge = (
    <Badge variant="neutral" className="cursor-help font-mono" title={hoverText} aria-label={hoverText}>
      <ShieldAlert size={11} className="shrink-0 text-fg-subtle" />
      {code}
    </Badge>
  );
  if (!def) return badge;
  return (
    <Tooltip
      content={
        <div className="space-y-1">
          <p className="font-semibold text-fg">{def.name}</p>
          <p className="leading-snug text-fg-muted">{def.description}</p>
          <p className="mt-1">
            <span
              className={cn(
                "inline-block rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                severityBg(def.severity),
              )}
            >
              {RISK_LABEL_TR[severityLevel(def.severity)]}
            </span>
          </p>
        </div>
      }
    >
      {badge}
    </Tooltip>
  );
}
