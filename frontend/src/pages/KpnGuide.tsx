import type { Severity } from "@/lib/kpnData";
import { useKpnRules } from "@/lib/useKpnRules";
import { cn } from "@/lib/utils";

const SEVERITY_ORDER: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

const severityStyle: Record<Severity, string> = {
  CRITICAL: "bg-danger/15 text-danger border border-danger/30",
  HIGH:     "bg-warning/15 text-warning border border-warning/30",
  MEDIUM:   "bg-brand/15 text-brand border border-brand/30",
  LOW:      "border border-slate-600 text-slate-400",
};

const severityBar: Record<Severity, string> = {
  CRITICAL: "bg-danger",
  HIGH:     "bg-warning",
  MEDIUM:   "bg-brand",
  LOW:      "bg-slate-600",
};

const sortDefs = (defs: { code: string; severity: Severity }[]) => [...defs].sort(
  (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)
);

export default function KpnGuide() {
  const { definitions, isFallback, isLoading } = useKpnRules();
  const sorted = sortDefs(definitions) as typeof definitions;

  return (
    <div className="p-6 space-y-6 animate-fade-in max-w-4xl">
      {/* Header */}
      <div>
        <h1 className="text-xl font-bold text-slate-100">KPN Kod Rehberi</h1>
        <p className="text-xs text-slate-500 mt-1">
          Kara Para Nitelendirme (KPN) kural motoru — {definitions.length} aktif tipoloji
        </p>
        {isFallback && !isLoading && (
          <p className="mt-1 text-[11px] text-risk-high">
            Kural motoruna ulaşılamadı — yerel yedek katalog gösteriliyor.
          </p>
        )}
      </div>

      {/* Severity summary */}
      <div className="grid grid-cols-4 gap-3">
        {SEVERITY_ORDER.map((sev) => {
          const count = definitions.filter((d) => d.severity === sev).length;
          return (
            <div
              key={sev}
              className="rounded-xl border border-slate-800 bg-slate-900 px-4 py-3 flex items-center gap-3"
            >
              <div className={cn("w-2 h-8 rounded-full shrink-0", severityBar[sev])} />
              <div>
                <p className={cn("text-xs font-bold uppercase tracking-wide", {
                  "text-danger": sev === "CRITICAL",
                  "text-warning": sev === "HIGH",
                  "text-brand": sev === "MEDIUM",
                  "text-slate-400": sev === "LOW",
                })}>{sev}</p>
                <p className="text-xl font-black text-slate-100">{count}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* KPN Cards */}
      <div className="space-y-3">
        {sorted.map((def) => (
          <div
            key={def.code}
            className="rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 transition-colors overflow-hidden"
          >
            <div className={cn("h-0.5", severityBar[def.severity])} />
            <div className="p-4 flex items-start gap-4">
              {/* Code + severity */}
              <div className="shrink-0 text-center w-24">
                <p className="font-mono font-bold text-slate-100 text-sm">{def.code}</p>
                <span
                  className={cn(
                    "mt-1.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                    severityStyle[def.severity]
                  )}
                >
                  {def.severity}
                </span>
              </div>

              {/* Divider */}
              <div className="w-px self-stretch bg-slate-800 shrink-0" />

              {/* Name + description */}
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-slate-100 text-sm">{def.name}</p>
                <p className="mt-1 text-xs text-slate-400 leading-relaxed">{def.description}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      <p className="text-[11px] text-slate-600 pt-2">
        Kaynak: <code className="text-slate-500">backend/app/services/explainer.py</code> — KPN kural motoru
      </p>
    </div>
  );
}
