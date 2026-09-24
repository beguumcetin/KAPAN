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
import { CHART, RISK_LABEL_TR, riskLevel } from "@/lib/riskPalette";
import { fetchWithFallback } from "@/lib/fetchWithFallback";
import { toDashboardView, toTimeseriesViews, toTransactionViews } from "@/lib/adapters";
import { emptyDashboardView } from "@/lib/emptyViews";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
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
  // Model AUC eğitim çıktısıdır, dashboard endpoint'i döndürmez —
  // gerçek kaynağından (metrics.json) alınır.
  const { data: modelMetrics } = useQuery({
    queryKey: ["model-metrics"],
    queryFn: () => api.getModelMetrics(),
    retry: false,
    staleTime: 5 * 60_000,
  });

  const { data: stats, isLoading } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () =>
      fetchWithFallback(
        "analytics/dashboard",
        async () =>
          toDashboardView(await api.getDashboard(), { model_auc: 0 }),
        // Uydurma yedek yok: API'ye ulaşılamazsa sayaçlar "—" gösterir.
        { fallback: emptyDashboardView },
      ),
    refetchInterval: 5_000,
  });

  // Rozet sağlık ucundan: API kapalıyken "Sistem Aktif" göstermek yanlış sinyaldi.
  const { data: healthData, isError: healthError, isLoading: healthLoading } = useQuery({
    queryKey: ["health"],
    queryFn: () => api.getHealth(),
    refetchInterval: 5_000,
    retry: false,
  });

  const { data: timeseries } = useQuery({
    queryKey: ["timeseries"],
    queryFn: () =>
      fetchWithFallback(
        "analytics/timeseries",
        async () => toTimeseriesViews(await api.getTimeseries(24)),
        // Uydurma yedek yok: API'ye ulaşılamazsa grafik hata gösterir.
        { fallback: [], emptyValue: [] },
      ),
    refetchInterval: 30_000,
  });

  const { data: txPage } = useQuery({
    queryKey: ["live-tx"],
    queryFn: () =>
      fetchWithFallback(
        "transactions",
        async () =>
          toTransactionViews(await api.listTransactions({ size: "10", order: "desc" })),
        { fallback: [], emptyValue: [] },
      ),
    refetchInterval: 3_000,
  });

  const health = healthError
    ? { label: "Çevrimdışı", variant: "danger" as const, dot: "bg-danger" }
    : healthLoading || !healthData
      ? { label: "Kontrol ediliyor…", variant: "neutral" as const, dot: "bg-slate-500" }
      : !healthData.model.loaded
        ? { label: "Model yüklenmedi", variant: "warning" as const, dot: "bg-warning" }
        : { label: "Sistem Aktif", variant: "success" as const, dot: "bg-safe animate-pulse" };

  const s = stats?.data ?? emptyDashboardView;
  // API'ye ulaşılamadıysa sıfır göstermek de yanıltıcı olur ("0 açık alarm").
  const statsDown = stats?.source === "mock";
  const txsDown = txPage?.source === "mock";
  const modelAuc = modelMetrics?.roc_auc ?? null;
  const ts = timeseries?.data ?? [];
  const tsEmpty = ts.every((t) => t.tx_count === 0);
  const txs = txPage?.data ?? [];
  const txsEmpty = txPage?.isEmpty ?? false;

  const riskTotal = Object.values(s.risk_distribution).reduce((a, b) => a + b, 0);
  const riskPct = riskTotal
    ? ((s.risk_distribution.HIGH + s.risk_distribution.CRITICAL) / riskTotal * 100).toFixed(1)
    : "0.0";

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
        <Badge variant={health.variant} className="text-xs gap-1.5 px-3 py-1.5">
          <span className={`inline-block w-1.5 h-1.5 rounded-full ${health.dot}`} />
          {health.label}
        </Badge>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard icon={Activity}      label="Toplam İşlem (24s)"  value={statsDown ? "—" : formatNum(s.total_transactions_24h)} sub={statsDown ? "API'ye ulaşılamadı" : formatTRY(s.total_volume_24h)} loading={isLoading} />
        <MetricCard icon={TrendingUp}    label="Riskli İşlem"        value={statsDown ? "—" : `${s.risk_distribution.HIGH + s.risk_distribution.CRITICAL}`} sub={statsDown ? "API'ye ulaşılamadı" : `${riskPct}% oran`} accent="text-warning" loading={isLoading} />
        <MetricCard icon={AlertTriangle} label="Aktif Alert"         value={statsDown ? "—" : String(s.alerts_open)} sub={statsDown ? "API'ye ulaşılamadı" : `${s.alerts_critical} kritik`} accent="text-danger" loading={isLoading} />
        <MetricCard icon={Cpu}           label="Model AUC"           value={modelAuc?.toFixed(4) ?? "—"} sub={modelMetrics ? `${formatNum(modelMetrics.evaluation_set?.n_samples ?? modelMetrics.n_val)} örnek değerlendirme` : "metrics.json okunamadı"} accent="text-brand" loading={isLoading} />
      </div>

      {/* Middle row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Gauge */}
        <Card className="flex flex-col items-center justify-center py-4">
          <CardHeader><CardTitle>Ortalama Risk Skoru</CardTitle></CardHeader>
          <CardContent>
            {statsDown ? (
              <ErrorState title="Risk özeti yüklenemedi" detail={stats?.error ?? "API'ye ulaşılamadı."} />
            ) : (
            <>
            <RiskGauge value={s.avg_risk_score} size={220} />
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              {Object.entries(s.risk_distribution).map(([k, v]) => (
                <div key={k} className="flex justify-between rounded-lg bg-slate-800 px-3 py-1.5">
                  <span className="text-slate-400">{k}</span>
                  <span className="font-semibold text-slate-200">{formatNum(v)}</span>
                </div>
              ))}
            </div>
            </>
            )}
          </CardContent>
        </Card>

        {/* Risk Timeline */}
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>24 Saatlik Risk Trendi</CardTitle></CardHeader>
          <CardContent>
            {timeseries?.source === "mock" ? (
              <ErrorState
                title="Risk trendi yüklenemedi"
                detail={timeseries.error ?? "API'ye ulaşılamadı."}
              />
            ) : tsEmpty ? (
              <EmptyState title="Son 24 saatte işlem yok" hint="Grafik yalnız gerçek işlemlerden çizilir." />
            ) : (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={tsData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="riskGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART.accent} stopOpacity={0.25} />
                    <stop offset="95%" stopColor={CHART.accent} stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="countGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART.neutral} stopOpacity={0.2} />
                    <stop offset="95%" stopColor={CHART.neutral} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
                <XAxis dataKey="time" tick={{ fill: CHART.axis, fontSize: 10 }} tickLine={false} interval={5} />
                <YAxis yAxisId="left" tick={{ fill: CHART.axis, fontSize: 10 }} tickLine={false} axisLine={false} />
                <YAxis yAxisId="right" orientation="right" tick={{ fill: CHART.axis, fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{ background: CHART.tooltipBg, border: `1px solid ${CHART.grid}`, borderRadius: 8, fontSize: 12 }}
                  labelStyle={{ color: CHART.tooltipLabel }}
                />
                <Area yAxisId="right" type="monotone" dataKey="count" stroke={CHART.neutral} fill="url(#countGrad)" strokeWidth={1.5} name="İşlem" />
                <Area yAxisId="left" type="monotone" dataKey="risk" stroke={CHART.accent} fill="url(#riskGrad)" strokeWidth={2} name="Risk %" />
              </AreaChart>
            </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bottom row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* KPN Bar Chart */}
        <Card>
          <CardHeader><CardTitle>KPN Kod Dağılımı</CardTitle></CardHeader>
          <CardContent>
            {statsDown ? (
              <ErrorState title="KPN dağılımı yüklenemedi" detail={stats?.error ?? "API'ye ulaşılamadı."} />
            ) : (
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={kpnData} layout="vertical" margin={{ top: 0, right: 20, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} horizontal={false} />
                <XAxis type="number" tick={{ fill: CHART.axis, fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={70} tick={{ fill: CHART.neutralStrong, fontSize: 11, fontFamily: "monospace" }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ background: CHART.tooltipBg, border: `1px solid ${CHART.grid}`, borderRadius: 8, fontSize: 12 }}
                  cursor={{ fill: "rgba(148,163,184,0.06)" }}
                />
                <Bar dataKey="count" fill={CHART.accent} fillOpacity={0.8} radius={[0, 4, 4, 0]} barSize={14} name="Tetiklenme" />
              </BarChart>
            </ResponsiveContainer>
            )}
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
            {txsDown ? (
              <ErrorState title="İşlem akışı yüklenemedi" detail={txPage?.error ?? "API'ye ulaşılamadı."} />
            ) : txsEmpty ? (
              <EmptyState
                title="Henüz işlem yok"
                hint="Sistem canlı ama veritabanında kayıt yok. Sol menüden demo senaryosunu başlatın ya da simülasyon çalıştırın."
              />
            ) : (
            <div className="space-y-1">
              {txs.slice(0, 8).map((tx) => {
                const c = riskColor(tx.risk_score);
                return (
                  <div
                    key={tx.id}
                    className="flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-slate-800 transition-colors group"
                    style={{ borderLeft: `2px solid ${c}`, borderLeftWidth: 2, opacity: 1 }}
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
                    <span className="w-10 shrink-0 text-right text-xs font-bold" style={{ color: c }}>
                      {Math.round(tx.risk_score * 100)}
                    </span>
                    <span className="w-12 shrink-0 text-right text-[10px] font-semibold" style={{ color: c }}>
                      {RISK_LABEL_TR[riskLevel(tx.risk_score)]}
                    </span>
                    <div className="flex gap-1 shrink-0">
                      {tx.kpn_codes.slice(0, 2).map((k) => (
                        <KpnBadge key={k} code={k} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
