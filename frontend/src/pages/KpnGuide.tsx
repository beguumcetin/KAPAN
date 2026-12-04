import type { Severity } from "@/lib/kpnData";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useKpnRules } from "@/lib/useKpnRules";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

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
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState<Severity | "ALL">("ALL");
  const sorted = sortDefs(definitions) as typeof definitions;
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr-TR");
    return sorted.filter((def) => {
      const matchesSeverity = severity === "ALL" || def.severity === severity;
      const haystack = `${def.code} ${def.name} ${def.description}`.toLocaleLowerCase("tr-TR");
      return matchesSeverity && (!needle || haystack.includes(needle));
    });
  }, [query, severity, definitions]);

  return (
    <div className="p-6 space-y-6 animate-fade-in max-w-6xl">
      {/* Header */}
      <div>
        <h1 className="text-xl font-bold text-slate-100">KPN Kod Rehberi</h1>
        <p className="text-xs text-slate-500 mt-1">
          Kara Para Nitelendirme (KPN) kural motoru kataloğu — {definitions.length} kural
        </p>
        {isFallback && !isLoading && (
          <p className="mt-1 text-[11px] text-risk-high">
            Kural motoruna ulaşılamadı — yerel yedek katalog gösteriliyor.
          </p>
        )}
      </div>

      <div className="rounded-xl border border-brand/25 bg-brand/10 px-4 py-3 text-xs leading-relaxed text-slate-300">
        <span className="font-semibold text-brand">Karar destek sınırı: </span>
        KPN kodu alarm ve analist incelemesi üretir. KAPAN transferi otomatik bloke etmez;
        bloke veya dondurma kararı kurumun yetkili operasyon ve uyum sürecindedir.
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

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
        <div className="relative min-w-[240px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Kod, tipoloji veya açıklama ara" className="pl-9" />
        </div>
        <select value={severity} onChange={(e) => setSeverity(e.target.value as Severity | "ALL")} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300">
          <option value="ALL">Tüm seviyeler</option>
          {SEVERITY_ORDER.map((sev) => <option key={sev} value={sev}>{sev}</option>)}
        </select>
        <span className="text-[11px] text-slate-500">{filtered.length} / {definitions.length} kural gösteriliyor</span>
      </div>

      {/* KPN Cards */}
      <div className="space-y-3">
        {filtered.map((def) => (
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
                {(def.trigger_summary || def.analyst_action) && (
                  <div className="mt-3 grid gap-2 border-t border-slate-800 pt-3 text-[11px] leading-relaxed sm:grid-cols-2">
                    <p className="text-slate-400">
                      <span className="font-semibold text-slate-200">Tetikleyici: </span>
                      {def.trigger_summary ?? "Kural motoru eşiği"}
                    </p>
                    <p className="text-slate-400">
                      <span className="font-semibold text-slate-200">Analist adımı: </span>
                      {def.analyst_action ?? "İşlem bağlamını inceleyin."}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {filtered.length === 0 && (
        <p className="rounded-xl border border-slate-800 p-6 text-center text-sm text-slate-500">Filtreye uyan KPN kuralı bulunamadı.</p>
      )}

      <p className="text-[11px] text-slate-600 pt-2">
        Kaynak: <code className="text-slate-500">backend/app/services/explainer.py</code> — KPN kural motoru
      </p>
    </div>
  );
}
