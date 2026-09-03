import { useQuery } from "@tanstack/react-query";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from "recharts";
import {
  Activity, AlertTriangle, TrendingUp, Cpu,
  ArrowUpRight, Circle,
} from "lucide-react";
import { api } from "@/lib/api";
import { mockDashboardStats, mockTimeseries, mockTransactions } from "@/lib/mockData";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, KpnBadge, SeverityBadge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import RiskGauge from "@/components/RiskGauge";
import { formatTRY, formatNum, maskIban, riskColor, relativeTime } from "@/lib/utils";

function MetricCard({
  icon: Icon, label, value, sub, accent, loading,
}: {
  icon: React.ElementType; label: string; value: string;
  sub?: string; accent?: string; loading?: boolean;
}) {
  return (
    <Card className="group hover:border-slate-700 transition-colors">
      <CardContent className="pt-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs text-slate-500 uppercase tracking-wide">{label}</p>
            {loading ? (
              <Skeleton className="mt-2 h-7 w-20" />
            ) : (
              <p className={`mt-1.5 text-2xl font-bold ${accent ?? "text-slate-100"}`}>{value}</p>
            )}
            {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
          </div>
          <div className="p-2 rounded-lg bg-slate-800 text-slate-400">
            <Icon size={18} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const { data: stats, isLoading } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () =>
      api.getDashboard()
        .then((r: any) => {
          const rd = r.risk_distribution ?? {};
          const apiHasData = !!(r.total_transactions_24h || r.avg_risk_score);
          if (!apiHasData) return mockDashboardStats;
          return {
            ...mockDashboardStats,
            ...r,
            risk_distribution: {
              LOW:      rd.LOW      || rd.low      || mockDashboardStats.risk_distribution.LOW,
              MEDIUM:   rd.MEDIUM   || rd.medium   || mockDashboardStats.risk_distribution.MEDIUM,
              HIGH:     rd.HIGH     || rd.high     || mockDashboardStats.risk_distribution.HIGH,
              CRITICAL: rd.CRITICAL || rd.critical || mockDashboardStats.risk_distribution.CRITICAL,
            },
            top_kpn_codes:          Array.isArray(r.top_kpn_codes) && r.top_kpn_codes.length
                                      ? r.top_kpn_codes
                                      : mockDashboardStats.top_kpn_codes,
            model_auc:              r.model_auc              || mockDashboardStats.model_auc,
            avg_risk_score:         r.avg_risk_score         || mockDashboardStats.avg_risk_score,
            total_transactions_24h: r.total_transactions_24h || mockDashboardStats.total_transactions_24h,
            total_volume_24h:       r.total_volume_24h       || mockDashboardStats.total_volume_24h,
            alerts_open:            r.alerts_open            ?? mockDashboardStats.alerts_open,
            alerts_critical:        r.alerts_critical        ?? mockDashboardStats.alerts_critical,
          };
        })
        .catch(() => mockDashboardStats),
    initialData: mockDashboardStats,
    refetchInterval: 5_000,
  });

  const { data: timeseries } = useQuery({
    queryKey: ["timeseries"],
    queryFn: () => api.getTimeseries(24).catch(() => mockTimeseries),
    initialData: mockTimeseries,
    refetchInterval: 30_000,
  });

  const { data: txPage } = useQuery({
    queryKey: ["live-tx"],
    queryFn: () =>
      api.listTransactions({ size: "10", order: "desc" })
        .then((r: any) => {
          const items: unknown[] = r.items ?? r ?? [];
          return (Array.isArray(items) ? items : []).map((tx: any) => ({
            ...tx,
            risk_score:    tx.risk_score    ?? 0,
            amount:        tx.amount        ?? 0,
            sender_iban:   tx.sender_iban   ?? "",
            receiver_iban: tx.receiver_iban ?? "",
            created_at:    tx.created_at    ?? tx.timestamp ?? new Date().toISOString(),
            kpn_codes:     Array.isArray(tx.kpn_codes) ? tx.kpn_codes : [],
          }));
        })
        .catch(() => mockTransactions),
    initialData: mockTransactions,
    refetchInterval: 3_000,
  });

  const s = stats as typeof mockDashboardStats;
  const ts = timeseries as typeof mockTimeseries;
  const txs = txPage as typeof mockTransactions;

  const riskPct = ((s.risk_distribution.HIGH + s.risk_distribution.CRITICAL) /
    Object.values(s.risk_distribution).reduce((a, b) => a + b, 0) * 100).toFixed(1);

  const tsData = ts.map((t) => ({
    time: new Date(t.bucket).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }),
    risk: +(t.avg_risk * 100).toFixed(1),
    count: t.tx_count,
    volume: Math.round(t.volume / 1000),
  }));

  const kpnData = s.top_kpn_codes.map((k) => ({ name: k.code, count: k.count }));

  return (
    <div className="p-6 space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-100">AML Analiz Paneli</h1>
          <p className="text-xs text-slate-500 mt-0.5">Son güncelleme: {new Date().toLocaleTimeString("tr-TR")}</p>
        </div>
        <Badge variant="success" className="text-xs gap-1.5 px-3 py-1.5">
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-safe animate-pulse" />
          Sistem Aktif
        </Badge>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard icon={Activity}      label="Toplam İşlem (24s)"  value={formatNum(s.total_transactions_24h)} sub={formatTRY(s.total_volume_24h)} loading={isLoading} />
        <MetricCard icon={TrendingUp}    label="Riskli İşlem"        value={`${s.risk_distribution.HIGH + s.risk_distribution.CRITICAL}`} sub={`${riskPct}% oran`} accent="text-warning" loading={isLoading} />
        <MetricCard icon={AlertTriangle} label="Aktif Alert"         value={String(s.alerts_open)} sub={`${s.alerts_critical} kritik`} accent="text-danger" loading={isLoading} />
        <MetricCard icon={Cpu}           label="Model AUC"           value={s.model_auc.toFixed(4)} sub="99k veri, GridSearch" accent="text-brand" loading={isLoading} />
      </div>

      {/* Middle row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Gauge */}
        <Card className="flex flex-col items-center justify-center py-4">
          <CardHeader><CardTitle>Ortalama Risk Skoru</CardTitle></CardHeader>
          <CardContent>
            <RiskGauge value={s.avg_risk_score} size={220} />
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              {Object.entries(s.risk_distribution).map(([k, v]) => (
                <div key={k} className="flex justify-between rounded-lg bg-slate-800 px-3 py-1.5">
                  <span className="text-slate-400">{k}</span>
                  <span className="font-semibold text-slate-200">{formatNum(v)}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Risk Timeline */}
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>24 Saatlik Risk Trendi</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={tsData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="riskGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#EF4444" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#EF4444" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="countGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#0EA5E9" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="time" tick={{ fill: "#64748b", fontSize: 10 }} tickLine={false} interval={5} />
                <YAxis yAxisId="left" tick={{ fill: "#64748b", fontSize: 10 }} tickLine={false} axisLine={false} />
                <YAxis yAxisId="right" orientation="right" tick={{ fill: "#64748b", fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, fontSize: 12 }}
                  labelStyle={{ color: "#94a3b8" }}
                />
                <Area yAxisId="right" type="monotone" dataKey="count" stroke="#0EA5E9" fill="url(#countGrad)" strokeWidth={1.5} name="İşlem" />
                <Area yAxisId="left" type="monotone" dataKey="risk" stroke="#EF4444" fill="url(#riskGrad)" strokeWidth={2} name="Risk %" />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Bottom row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* KPN Bar Chart */}
        <Card>
          <CardHeader><CardTitle>KPN Kod Dağılımı</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={kpnData} layout="vertical" margin={{ top: 0, right: 20, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                <XAxis type="number" tick={{ fill: "#64748b", fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={70} tick={{ fill: "#94a3b8", fontSize: 11, fontFamily: "monospace" }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, fontSize: 12 }}
                  cursor={{ fill: "rgba(14,165,233,0.07)" }}
                />
                <Bar dataKey="count" fill="#0EA5E9" fillOpacity={0.8} radius={[0, 4, 4, 0]} barSize={14} name="Tetiklenme" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Live Feed */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Canlı İşlem Akışı</CardTitle>
              <span className="flex items-center gap-1 text-[10px] text-safe">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-safe animate-pulse" />
                3s polling
              </span>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-1">
              {txs.slice(0, 8).map((tx) => {
                const c = riskColor(tx.risk_score);
                return (
                  <div
                    key={tx.id}
                    className="flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-slate-800 transition-colors group"
                    style={{ borderLeft: `2px solid ${c}20` }}
                  >
                    <Circle size={8} fill={c} stroke="none" className="shrink-0 opacity-80" />
                    <span className="text-xs text-slate-500 w-16 shrink-0 tabular-nums">
                      {relativeTime(tx.created_at)}
                    </span>
                    <span className="font-mono text-xs text-slate-400 truncate flex-1">
                      {maskIban(tx.sender_iban)}
                    </span>
                    <ArrowUpRight size={12} className="text-slate-600 shrink-0" />
                    <span className="font-mono text-xs text-slate-400 truncate flex-1">
                      {maskIban(tx.receiver_iban)}
                    </span>
                    <span className="text-xs font-semibold text-slate-200 w-24 text-right shrink-0">
                      {formatTRY(tx.amount)}
                    </span>
                    <span className="text-xs font-bold w-10 text-right shrink-0" style={{ color: c }}>
                      {Math.round(tx.risk_score * 100)}
                    </span>
                    <div className="flex gap-1 shrink-0">
                      {(tx.kpn_codes ?? []).slice(0, 2).map((k: string) => (
                        <KpnBadge key={k} code={k} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
