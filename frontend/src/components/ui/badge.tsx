import { cn } from "@/lib/utils";
import { KPN_MAP } from "@/lib/kpnData";
import { Tooltip } from "./tooltip";

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "danger" | "warning" | "success" | "info" | "outline";
}

const variants = {
  default: "bg-slate-700 text-slate-200",
  danger:  "bg-danger/15 text-danger border border-danger/30",
  warning: "bg-warning/15 text-warning border border-warning/30",
  success: "bg-safe/15 text-safe border border-safe/30",
  info:    "bg-brand/15 text-brand border border-brand/30",
  outline: "border border-slate-600 text-slate-300",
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

export function SeverityBadge({ severity }: { severity: string }) {
  const map: Record<string, BadgeProps["variant"]> = {
    CRITICAL: "danger", HIGH: "warning", MEDIUM: "info", LOW: "outline",
  };
  return <Badge variant={map[severity] ?? "outline"}>{severity}</Badge>;
}

export function KpnBadge({ code }: { code: string }) {
  const def = KPN_MAP[code];
  const badge = (
    <Badge variant="info" className="font-mono cursor-help">
      {code}
    </Badge>
  );
  if (!def) return badge;
  return (
    <Tooltip
      content={
        <div className="space-y-1">
          <p className="font-semibold text-slate-100">{def.name}</p>
          <p className="text-slate-400 leading-snug">{def.description}</p>
          <p className="mt-1">
            <span
              className={cn(
                "inline-block rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                def.severity === "CRITICAL" && "bg-danger/20 text-danger",
                def.severity === "HIGH"     && "bg-warning/20 text-warning",
                def.severity === "MEDIUM"   && "bg-brand/20 text-brand",
                def.severity === "LOW"      && "bg-slate-700 text-slate-300"
              )}
            >
              {def.severity}
            </span>
          </p>
        </div>
      }
    >
      {badge}
    </Tooltip>
  );
}
