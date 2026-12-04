import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  ComposedChart, Line, BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from "recharts";
import {
  Activity, AlertTriangle, TrendingUp, Cpu,
  ArrowUpRight, Circle, Clock3,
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
import { formatTRY, formatNum, maskIban, riskColor, formatExactDateTime } from "@/lib/utils";
import { alertPriority } from "@/lib/alertPriority";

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
    // Demo akışında yeni skorlar ve alarm işaretleri en fazla birkaç saniye
    // içinde görünmeli; bu endpoint canlı karar akışının görsel yansımasıdır.
    refetchInterval: 5_000,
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

  const { data: alertPage } = useQuery({
    queryKey: ["dashboard-alert-priority"],
    queryFn: () => api.listAlerts({ size: "50" }),
    refetchInterval: 5_000,
    retry: false,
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
  // API sözleşmesi son 24 saat + başlangıç dilimi (25 nokta) döndürür.
  // Eski çalışan backend sürümü daha geniş seri döndürürse ekranı 48 saatlik
  // görünüm gibi göstermemek için burada da sözleşmeyi koruyoruz.
  const ts = [...(timeseries?.data ?? [])]
    .sort((a, b) => a.bucket.localeCompare(b.bucket))
    .slice(-25);
  const tsEmpty = ts.every((t) => t.tx_count === 0);
  const txs = txPage?.data ?? [];
  const txsEmpty = txPage?.isEmpty ?? false;
  const topAlert = alertPage?.items
    .filter((alert) => alert.status === "OPEN" || alert.status === "INVESTIGATING")
    .sort((a, b) => alertPriority(b).score - alertPriority(a).score)[0];

  const riskTotal = Object.values(s.risk_distribution).reduce((a, b) => a + b, 0);
  const riskPct = riskTotal
    ? ((s.risk_distribution.HIGH + s.risk_distribution.CRITICAL) / riskTotal * 100).toFixed(1)
    : "0.0";

  // Boş saatleri koruyoruz: x ekseni gerçek bir 24 saatlik pencereyi temsil
  // eder, risk çizgisi de aradaki zamanları yanlışlıkla sıkıştırmaz.
  const tsData = ts.map((t) => {
    const bucketDate = new Date(t.bucket);
    const hour = bucketDate.getHours();
    return {
      time: bucketDate.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }),
      avgRisk: +((t.avg_risk ?? 0) * 100).toFixed(1),
      // İşlemsiz saatlerde kırmızı nokta çizme; yalnızca gerçek bir risk sinyali
      // olduğunda tepe skoru vurgula.
      maxRisk: t.max_risk > 0 ? +((t.max_risk ?? 0) * 100).toFixed(1) : null,
      count: t.tx_count,
      flaggedCount: t.flagged_count ?? 0,
      volume: Math.round(t.volume / 1000),
      // KPN-101'in gece anomalisi 02:00–05:00 UTC aralığına bakar. Grafik bu
      // saatleri ayrıca renklendirerek gece işlemlerinin kaybolmasını önler.
      isNight: hour >= 2 && hour < 5,
    };
  });

  const nightTransactionCount = tsData
    .filter((point) => point.isNight)
    .reduce((sum, point) => sum + point.count, 0);
  const emptyHourCount = tsData.filter((point) => point.count === 0).length;

  const peakHourlyRisk = Math.max(...tsData.map((point) => point.maxRisk ?? 0), 0);
  // %100'e sabit ölçek, düşük riskli yoğun demo trafiğinde çizgiyi tabana
  // sıkıştırıyordu. Minimum %15, sinyallerin hem dürüst hem okunur kalmasını sağlar.
  const riskAxisMax = Math.max(15, Math.ceil(peakHourlyRisk / 5) * 5);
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

      {!statsDown && !isLoading && (
        <div className="grid gap-3 lg:grid-cols-3">
          <div className="lg:col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-brand/20 bg-brand/5 px-4 py-3 text-sm">
            <span className="font-semibold text-brand">Operasyon özeti</span>
            <span className="text-slate-400">
              Son 24 saatte <span className="font-semibold text-slate-100">{formatNum(s.total_transactions_24h)} işlem</span> tarandı;
              {" "}<span className="font-semibold text-warning">{s.risk_distribution.HIGH + s.risk_distribution.CRITICAL} yüksek öncelikli işlem</span>
              {" "}analist incelemesine yönlendirildi.
            </span>
          </div>
          {topAlert && (
            <Link
              to="/alerts"
              className="group rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 transition-colors hover:border-warning/60"
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide text-warning">Öncelikli analist aksiyonu</p>
              <p className="mt-1 text-sm font-semibold text-slate-100">
                {topAlert.kpn_code} · %{Math.round(topAlert.risk_score * 100)} risk
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Öncelik {alertPriority(topAlert).score}/100 · Alert Yönetimi'ne git →
              </p>
            </Link>
          )}
        </div>
      )}

      {/* Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard icon={Activity}      label="Toplam İşlem (24s)"  value={statsDown ? "—" : formatNum(s.total_transactions_24h)} sub={statsDown ? "API'ye ulaşılamadı" : formatTRY(s.total_volume_24h)} loading={isLoading} />
        <MetricCard icon={TrendingUp}    label="Riskli İşlem"        value={statsDown ? "—" : `${s.risk_distribution.HIGH + s.risk_distribution.CRITICAL}`} sub={statsDown ? "API'ye ulaşılamadı" : `${riskPct}% oran`} accent="text-warning" loading={isLoading} />
        <MetricCard icon={AlertTriangle} label="Toplam Alert"        value={statsDown ? "—" : String(s.alerts_total)} sub={statsDown ? "API'ye ulaşılamadı" : `${s.alerts_open} açık · ${s.alerts_critical} kritik`} accent="text-danger" loading={isLoading} />
        <MetricCard icon={Cpu}           label="Model AUC"           value={modelAuc?.toFixed(4) ?? "—"} sub={modelMetrics ? `Offline etiketli test · ${formatNum(modelMetrics.evaluation_set?.n_samples ?? modelMetrics.n_val)} örnek` : "metrics.json okunamadı"} accent="text-brand" loading={isLoading} />
      </div>

      {/* Middle row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Gauge */}
        <Card className="flex flex-col items-center justify-center py-4">
          <CardHeader><CardTitle>Portföy Risk Özeti</CardTitle></CardHeader>
          <CardContent>
            {statsDown ? (
              <ErrorState title="Risk özeti yüklenemedi" detail={stats?.error ?? "API'ye ulaşılamadı."} />
            ) : (
            <>
            <RiskGauge value={s.avg_risk_score} size={220} precision={1} />
            <p className="mt-1 max-w-[300px] text-center text-[11px] leading-relaxed text-slate-500">
              Bu ibre tüm portföyün ortalama riskini gösterir. İnceleme kuyruğu aşağıda ayrı raporlanır; tekil zirve grafikte işaretlenir.
            </p>
            <div className="mt-3 grid w-full max-w-[300px] grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-slate-800 px-3 py-2">
                <p className="text-slate-500">Portföy ortalaması</p>
                <p className="mt-0.5 font-semibold text-slate-200">%{(s.avg_risk_score * 100).toFixed(1)}</p>
              </div>
              <div className="rounded-lg bg-slate-800 px-3 py-2">
                <p className="text-slate-500">Zirve işlem skoru</p>
                <p className="mt-0.5 font-semibold text-risk-critical">%{peakHourlyRisk.toFixed(1)}</p>
              </div>
            </div>
            <div className="mt-3 w-full max-w-[300px] rounded-lg border border-warning/25 bg-warning/5 px-3 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-warning">İnceleme kuyruğu</p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-100">
                    {formatNum(s.risk_distribution.HIGH + s.risk_distribution.CRITICAL)} yüksek/kritik işlem
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-slate-500">Açık / kritik</p>
                  <p className="mt-0.5 text-sm font-semibold text-warning">{s.alerts_open} / {s.alerts_critical}</p>
                </div>
              </div>
              <p className="mt-1 text-[10px] text-slate-500">Toplam portföyün %{riskPct}'i analist önceliğinde.</p>
            </div>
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
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>24 Saatlik Risk ve İşlem Trendi</CardTitle>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <Badge
                  variant="info"
                  className="gap-1.5 normal-case tracking-normal"
                  title="Her yeni işlemde hesabın ve ağın son 24 saatlik hareketleri yeniden değerlendirilir."
                >
                  <Clock3 size={12} />
                  Model bağlamı: kayan 24 saat
                </Badge>
                <Badge
                  variant="warning"
                  className="normal-case tracking-normal"
                  title="KPN-101 gece anomalisi bu saat aralığını kontrol eder."
                >
                  Gece 02:00–05:00 · {formatNum(nightTransactionCount)} işlem
                </Badge>
              </div>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Çubuklar işlem adedini; mavi çizgi saatlik ortalama riski, kırmızı noktalar en yüksek skoru gösterir.
            </p>
            <p className="mt-1 text-[11px] text-slate-600">
              Kırmızı çubuklar eşik üzerindeki işlemleri, amber çubuklar gece penceresini gösterir; grafik gerçek saat bazlı son 24 saati korur. {emptyHourCount > 0 ? `${emptyHourCount} saat işlem yok olarak korunuyor.` : "Tüm saatlerde işlem var."}
            </p>
          </CardHeader>
          <CardContent>
            {timeseries?.source === "mock" ? (
              <ErrorState
                title="Risk trendi yüklenemedi"
                detail={timeseries.error ?? "API'ye ulaşılamadı."}
              />
            ) : tsEmpty ? (
              <EmptyState title="Son 24 saatte işlem yok" hint="Grafik yalnız gerçek işlemlerden çizilir." />
            ) : (
            <ResponsiveContainer width="100%" height={220}>
              <ComposedChart data={tsData} margin={{ top: 14, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
                <XAxis dataKey="time" interval={2} tick={{ fill: CHART.axis, fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis yAxisId="left" domain={[0, riskAxisMax]} tickCount={4} tick={{ fill: CHART.axis, fontSize: 10 }} tickLine={false} axisLine={false} unit="%" />
                <YAxis yAxisId="right" orientation="right" allowDecimals={false} tick={{ fill: CHART.axis, fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{ background: CHART.tooltipBg, border: `1px solid ${CHART.grid}`, borderRadius: 8, fontSize: 12 }}
                  labelStyle={{ color: CHART.tooltipLabel }}
                  formatter={(value, name) => {
                    if (name === "Saatlik ortalama risk" || name === "En yüksek işlem riski") {
                      return [`%${Number(value).toFixed(1)}`, name];
                    }
                    return [formatNum(Number(value)), name];
                  }}
                />
                <Bar yAxisId="right" dataKey="count" fill={CHART.neutralStrong} fillOpacity={0.7} radius={[4, 4, 0, 0]} barSize={28} name="İşlem adedi">
                  {tsData.map((point, index) => (
                    <Cell key={`tx-${index}`} fill={point.isNight ? "var(--color-risk-medium)" : CHART.neutralStrong} fillOpacity={point.isNight ? 0.85 : 0.7} />
                  ))}
                </Bar>
                <Bar yAxisId="right" dataKey="flaggedCount" fill="var(--color-risk-critical)" fillOpacity={0.9} radius={[4, 4, 0, 0]} barSize={9} name="Riskli işlem" />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="avgRisk"
                  stroke={CHART.accent}
                  strokeWidth={4}
                  dot={{ r: 3, fill: CHART.accent, stroke: CHART.tooltipBg, strokeWidth: 2 }}
                  activeDot={{ r: 8, fill: CHART.accent, stroke: CHART.tooltipBg, strokeWidth: 3 }}
                  name="Saatlik ortalama risk"
                />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="maxRisk"
                  stroke="transparent"
                  strokeWidth={1}
                  dot={{ r: 5, fill: "var(--color-risk-critical)", stroke: CHART.tooltipBg, strokeWidth: 2 }}
                  activeDot={{ r: 7, fill: "var(--color-risk-critical)", stroke: CHART.tooltipBg, strokeWidth: 2 }}
                  name="En yüksek işlem riski"
                />
              </ComposedChart>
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
                    <span className="text-xs text-slate-500 w-28 shrink-0 tabular-nums">
                      <span title={formatExactDateTime(tx.created_at)}>{formatExactDateTime(tx.created_at)}</span>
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
