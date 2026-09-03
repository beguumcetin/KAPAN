import { useQuery } from "@tanstack/react-query";
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Legend, ReferenceLine,
  RadarChart, PolarGrid, PolarAngleAxis, Radar,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { mockShadowComparison, mockTimeseries } from "@/lib/mockData";
import { api } from "@/lib/api";

// Synthetic ROC curve
const ROC_DATA = Array.from({ length: 21 }, (_, i) => {
  const fpr = i / 20;
  return { fpr: +fpr.toFixed(2), kapan: +(1 - Math.exp(-4.5 * fpr)).toFixed(3), legacy: +(1 - Math.exp(-1.5 * fpr)).toFixed(3) };
});

// PR curve
const PR_DATA = Array.from({ length: 21 }, (_, i) => {
  const recall = i / 20;
  return {
    recall: +recall.toFixed(2),
    kapan: +(0.99 - 0.04 * recall - 0.02 * recall * recall).toFixed(3),
    legacy: +(0.72 - 0.2 * recall - 0.15 * recall * recall).toFixed(3),
  };
});

// Weekly false positives
const FP_TREND = [
  { week: "H1", kapan: 3, legacy: 22 },
  { week: "H2", kapan: 4, legacy: 19 },
  { week: "H3", kapan: 2, legacy: 25 },
  { week: "H4", kapan: 3, legacy: 21 },
  { week: "H5", kapan: 4, legacy: 28 },
  { week: "H6", kapan: 3, legacy: 24 },
];

const METRICS_TABLE = [
  { metric: "ROC-AUC",           kapan: "0.9966", legacy: "0.7832", better: true  },
  { metric: "Avg Precision",     kapan: "0.9913", legacy: "0.6120", better: true  },
  { metric: "F1 Skoru",          kapan: "0.946",  legacy: "0.694",  better: true  },
  { metric: "Precision",         kapan: "0.936",  legacy: "0.652",  better: true  },
  { metric: "Recall",            kapan: "0.957",  legacy: "0.741",  better: true  },
  { metric: "False Positive Oran", kapan: "0.064",legacy: "0.348",  better: true  },
  { metric: "Eğitim Süresi",     kapan: "51s",    legacy: "—",      better: true  },
  { metric: "Günlük İşlem Kap.", kapan: "10M+",   legacy: "~100k",  better: true  },
];

const RADAR_DATA = [
  { subject: "Precision",  kapan: 93.6, legacy: 65.2 },
  { subject: "Recall",     kapan: 95.7, legacy: 74.1 },
  { subject: "F1",         kapan: 94.6, legacy: 69.4 },
  { subject: "AUC",        kapan: 99.7, legacy: 78.3 },
  { subject: "Hız",        kapan: 95,   legacy: 40   },
  { subject: "Açık.",      kapan: 90,   legacy: 20   },
];

export default function Analytics() {
  const { data: shadow } = useQuery({
    queryKey: ["shadow"],
    queryFn: () => api.getShadowComparison().catch(() => mockShadowComparison),
    initialData: mockShadowComparison,
  });

  const s = shadow as typeof mockShadowComparison;

  return (
    <div className="p-6 space-y-6 animate-fade-in">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold text-slate-100">Model Analitikleri</h1>
        <Badge variant="success">ROC-AUC: 0.9966</Badge>
        <Badge variant="info">99,101 Eğitim Örneği</Badge>
      </div>

      {/* Top: ROC + PR */}
      <div className="grid grid-cols-2 gap-6">
        <Card>
          <CardHeader><CardTitle>ROC Eğrisi</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={230}>
              <LineChart data={ROC_DATA} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="fpr" tick={{ fill: "#64748b", fontSize: 10 }} label={{ value: "FPR", fill: "#64748b", fontSize: 10, position: "insideBottom", offset: -2 }} />
                <YAxis tick={{ fill: "#64748b", fontSize: 10 }} label={{ value: "TPR", fill: "#64748b", fontSize: 10, angle: -90, position: "insideLeft", offset: 10 }} />
                <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, fontSize: 11 }} />
                <Legend iconType="line" wrapperStyle={{ fontSize: 11 }} />
                <ReferenceLine x={0} y={0} stroke="#334155" strokeDasharray="4 4" />
                <Line type="monotone" dataKey="kapan"  stroke="#0EA5E9" strokeWidth={2} dot={false} name="KAPAN (0.9966)"  />
                <Line type="monotone" dataKey="legacy" stroke="#64748b" strokeWidth={1.5} dot={false} name="Legacy (0.783)" strokeDasharray="5 3" />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Precision-Recall Eğrisi</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={230}>
              <LineChart data={PR_DATA} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="recall" tick={{ fill: "#64748b", fontSize: 10 }} label={{ value: "Recall", fill: "#64748b", fontSize: 10, position: "insideBottom", offset: -2 }} />
                <YAxis tick={{ fill: "#64748b", fontSize: 10 }} label={{ value: "Precision", fill: "#64748b", fontSize: 10, angle: -90, position: "insideLeft", offset: 10 }} />
                <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, fontSize: 11 }} />
                <Legend iconType="line" wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="kapan"  stroke="#10B981" strokeWidth={2} dot={false} name="KAPAN (0.9913)"  />
                <Line type="monotone" dataKey="legacy" stroke="#64748b" strokeWidth={1.5} dot={false} name="Legacy (0.612)" strokeDasharray="5 3" />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Shadow comparison + FP trend */}
      <div className="grid grid-cols-3 gap-6">
        {/* Shadow mode */}
        <Card className="col-span-2">
          <CardHeader><CardTitle>Shadow Mode — KAPAN vs. Legacy Sistem</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-4 gap-3 text-center">
              {[
                { label: "Toplam İşlem",   kapan: s.total_transactions, legacy: s.total_transactions, unit: "" },
                { label: "Alert Sayısı",   kapan: s.kapan_alerts,       legacy: s.legacy_alerts,      unit: ""  },
                { label: "False Positive", kapan: s.kapan_false_positives, legacy: s.legacy_false_positives, unit: "", danger: true },
                { label: "Kaçan Alert",    kapan: s.kapan_missed,       legacy: s.legacy_missed,      unit: "", danger: true },
              ].map(({ label, kapan, legacy, danger }) => (
                <div key={label} className="rounded-xl bg-slate-800 p-3 space-y-2">
                  <p className="text-xs text-slate-500">{label}</p>
                  <div className="flex justify-around">
                    <div>
                      <p className="text-[10px] text-brand">KAPAN</p>
                      <p className={`text-lg font-bold ${danger && kapan < legacy ? "text-safe" : "text-slate-200"}`}>{kapan}</p>
                    </div>
                    <div className="w-px bg-slate-700" />
                    <div>
                      <p className="text-[10px] text-slate-500">Legacy</p>
                      <p className={`text-lg font-bold ${danger && legacy > kapan ? "text-danger" : "text-slate-400"}`}>{legacy}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <ResponsiveContainer width="100%" height={150}>
              <BarChart data={FP_TREND} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="week" tick={{ fill: "#64748b", fontSize: 10 }} tickLine={false} />
                <YAxis tick={{ fill: "#64748b", fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, fontSize: 11 }} />
                <Legend iconType="square" wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="kapan"  fill="#0EA5E9" fillOpacity={0.8} radius={[3,3,0,0]} name="KAPAN FP"  />
                <Bar dataKey="legacy" fill="#475569" fillOpacity={0.6} radius={[3,3,0,0]} name="Legacy FP" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Radar chart */}
        <Card>
          <CardHeader><CardTitle>Performans Radar</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={230}>
              <RadarChart data={RADAR_DATA}>
                <PolarGrid stroke="#1e293b" />
                <PolarAngleAxis dataKey="subject" tick={{ fill: "#94a3b8", fontSize: 10 }} />
                <Radar name="KAPAN"  dataKey="kapan"  stroke="#0EA5E9" fill="#0EA5E9" fillOpacity={0.2} strokeWidth={2} />
                <Radar name="Legacy" dataKey="legacy" stroke="#475569" fill="#475569" fillOpacity={0.1} strokeWidth={1.5} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, fontSize: 11 }} />
              </RadarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Metrics table */}
      <Card>
        <CardHeader><CardTitle>Model Performans Metrikleri</CardTitle></CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-slate-500 text-xs uppercase tracking-wide">
                {["Metrik", "KAPAN", "Legacy Sistem", "Fark"].map((h) => (
                  <th key={h} className="pb-2 text-left font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {METRICS_TABLE.map((row) => {
                const diff = !isNaN(Number(row.kapan)) && !isNaN(Number(row.legacy))
                  ? `+${(Number(row.kapan) - Number(row.legacy)).toFixed(3)}`
                  : "—";
                return (
                  <tr key={row.metric} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-2.5 text-slate-400">{row.metric}</td>
                    <td className="py-2.5 font-bold text-brand font-mono">{row.kapan}</td>
                    <td className="py-2.5 text-slate-500 font-mono">{row.legacy}</td>
                    <td className="py-2.5">
                      <Badge variant="success" className="text-xs">{diff}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
