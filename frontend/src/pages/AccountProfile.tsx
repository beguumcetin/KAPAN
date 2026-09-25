import { useParams, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, AlertTriangle, Network, ShieldBan } from "lucide-react";
import {
  ComposedChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from "recharts";
import { api, ApiError } from "@/lib/api";
import { fetchWithFallback } from "@/lib/fetchWithFallback";
import {
  toAccountProfileView,
  toAlertViews,
  toNetworkGraphView,
  toTransactionViews,
} from "@/lib/adapters";
import { emptyAccountProfileView, emptyNetworkGraphView } from "@/lib/emptyViews";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, KpnBadge, SeverityBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import ShapWaterfall from "@/components/ShapWaterfall";
import NetworkGraph from "@/components/NetworkGraph";
import { maskIban, formatTRY, formatExactDateTime, formatExactTime } from "@/lib/utils";
import { CHART, RISK_LABEL_TR, riskColor, riskLevel } from "@/lib/riskPalette";

function WatchlistToggle({ iban }: { iban: string }) {
  const queryClient = useQueryClient();
  const entry = useQuery({
    queryKey: ["watchlist", iban],
    // 404 = listede değil; hata değil.
    queryFn: () =>
      api.getWatchlistEntry(iban).catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }),
    retry: false,
  });
  const toggle = useMutation({
    mutationFn: async (): Promise<void> => {
      if (entry.data) await api.removeFromWatchlist(iban);
      else await api.addToWatchlist({ iban, reason: "Hesap profilinden eklendi", added_by: "analist" });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["watchlist"] });
      void queryClient.invalidateQueries({ queryKey: ["case"] });
    },
  });
  if (entry.isLoading || entry.isError) return null;
  const listed = Boolean(entry.data);
  return (
    <Button
      variant={listed ? "danger" : "outline"}
      size="sm"
      onClick={() => toggle.mutate()}
      disabled={toggle.isPending}
    >
      <ShieldBan size={14} />
      {listed ? "İzleme listesinden çıkar" : "İzleme listesine ekle"}
    </Button>
  );
}

export default function AccountProfile() {
  const { iban } = useParams<{ iban: string }>();
  const navigate = useNavigate();

  const { data: profile } = useQuery({
    queryKey: ["account-profile", iban],
    queryFn: () =>
      fetchWithFallback(
        "accounts/profile",
        async () => toAccountProfileView(await api.getAccountProfile(iban!)),
        // Uydurma yedek yok: API'ye ulaşılamazsa hata gösterilir.
        { fallback: emptyAccountProfileView(iban ?? ""), emptyValue: emptyAccountProfileView(iban ?? "") },
      ),
    enabled: !!iban,
  });

  // Hesaba göre filtrelenmiş canlı veri; API'ye ulaşılamazsa hata gösterilir.
  const { data: txResult } = useQuery({
    queryKey: ["account-transactions", iban],
    queryFn: () =>
      fetchWithFallback(
        "transactions",
        async () =>
          toTransactionViews(await api.listTransactions({ account_iban: iban!, size: "6" })),
        // Uydurma yedek yok: API'ye ulaşılamazsa hata gösterilir.
        { fallback: [], emptyValue: [] },
      ),
    enabled: !!iban,
  });

  const { data: alertResult } = useQuery({
    queryKey: ["account-alerts", iban],
    queryFn: () =>
      fetchWithFallback(
        "alerts",
        async () => toAlertViews(await api.listAlerts({ account_iban: iban!, size: "4" })),
        { fallback: [], emptyValue: [] },
      ),
    enabled: !!iban,
  });

  // Mini graf: ADIM 1'de düzeltilen to_d3 sözleşmesini doğrudan kullanır.
  const {
    data: graphResult,
    isLoading: graphLoading,
    refetch: refetchGraph,
  } = useQuery({
    queryKey: ["account-graph-mini", iban],
    queryFn: () =>
      fetchWithFallback(
        "accounts/graph",
        async () => toNetworkGraphView(await api.getAccountGraph(iban!, 2, 24)),
        { fallback: emptyNetworkGraphView, emptyValue: emptyNetworkGraphView },
      ),
    enabled: !!iban,
  });

  const p = profile?.data ?? emptyAccountProfileView(iban ?? "");
  const transactions = txResult?.data ?? [];
  const alerts = alertResult?.data ?? [];
  const profileDown = profile?.source === "mock";
  const alertsDown = alertResult?.source === "mock";
  const shapAlert = alerts[0];

  const color = riskColor(p.risk_score);
  const label = RISK_LABEL_TR[riskLevel(p.risk_score)];

  const riskHistory = [...p.risk_history].reverse().map((r, index) => ({
    index,
    date: r.date,
    time: formatExactTime(r.date),
    risk: +(r.risk_score * 100).toFixed(1),
  }));

  return (
    <div className="p-6 space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
          <ArrowLeft size={14} />
        </Button>
        <div>
          <h1 className="text-xl font-bold text-slate-100 font-mono">{maskIban(iban ?? "")}</h1>
          <p className="text-xs text-slate-500 font-mono mt-0.5">{iban}</p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {p.is_flagged && (
            <Badge variant="danger" className="gap-1.5">
              <AlertTriangle size={11} />
              Flagged
            </Badge>
          )}
          <Button variant="outline" size="sm" onClick={() => navigate(`/graph/${iban}`)}>
            <Network size={14} />
            Network Grafiği
          </Button>
          {iban && <WatchlistToggle iban={iban} />}
          <Badge variant="neutral" title="KAPAN otomatik blokaj yapmaz; nihai karar analistindir.">
            Otomatik blokaj yok
          </Badge>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-6">
        {/* Left: Account info */}
        <div className="space-y-4">
          {/* Risk score card */}
          <Card>
            <CardContent className="pt-5 text-center">
              {profileDown ? (
                <ErrorState title="Hesap verisi yüklenemedi" detail={profile?.error ?? "API'ye ulaşılamadı."} />
              ) : riskHistory.length === 0 ? (
                <EmptyState
                  title="Risk geçmişi yok"
                  hint="Bu hesap için gösterilecek işlem risk kaydı bulunmuyor."
                  className="border-0 bg-transparent p-4"
                />
              ) : (
              <>
              <div className="text-6xl font-black mb-1" style={{ color }}>
                {Math.round(p.risk_score * 100)}
              </div>
              <p className="text-sm font-semibold mb-3" style={{ color }}>{label}</p>
              <Progress value={p.risk_score} colorByRisk className="mb-4" />
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-slate-800 px-3 py-2">
                  <p className="text-slate-500">Toplam Alert</p>
                  <p className="text-xl font-bold text-slate-200 mt-0.5">{p.total_alerts}</p>
                </div>
                <div className="rounded-lg bg-slate-800 px-3 py-2">
                  <p className="text-slate-500">Açık Alert</p>
                  <p className="text-xl font-bold text-danger mt-0.5">{p.open_alerts}</p>
                </div>
              </div>
              </>
              )}
            </CardContent>
          </Card>

          {/* Baseline profile */}
          <Card>
            <CardHeader><CardTitle>Baseline Profil</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              {profileDown ? (
                <ErrorState title="Profil yüklenemedi" detail={profile?.error ?? "API'ye ulaşılamadı."} />
              ) : (
              [
                ["Ort. İşlem", formatTRY(p.baseline_profile.avg_tx_amount)],
                ["Günlük İşlem", p.baseline_profile.avg_daily_tx_count.toFixed(1)],
                ["Birincil Kanal", p.baseline_profile.primary_channel],
                ["Bilinen Alıcı", String(p.baseline_profile.known_receivers.length)],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between">
                  <span className="text-slate-500">{k}</span>
                  <span className="text-slate-200 font-mono text-xs">{v}</span>
                </div>
              )))}
            </CardContent>
          </Card>

          {/* Alerts */}
          <Card>
            <CardHeader><CardTitle>Son Alertler</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {alertsDown ? (
                <ErrorState title="Alertler yüklenemedi" detail={alertResult?.error ?? "API'ye ulaşılamadı."} />
              ) : alerts.length === 0 ? (
                <EmptyState
                  title="Alert yok"
                  hint="Bu hesap için henüz uyarı üretilmedi."
                  className="border-0 bg-transparent p-4"
                />
              ) : (
                alerts.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-xs">
                    <KpnBadge code={a.kpn_code} />
                    <SeverityBadge severity={a.severity} />
                    <span className="text-slate-600" title={formatExactDateTime(a.created_at)}>{formatExactDateTime(a.created_at)}</span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: Charts */}
        <div className="col-span-2 space-y-4">
          {/* Risk timeline */}
          <Card>
            <CardHeader>
              <CardTitle>İşlem Risk Geçmişi</CardTitle>
              <p className="text-[11px] text-slate-500">Son 30 işlem; kırmızı noktalar eşik üzerindeki risk skorlarını gösterir.</p>
            </CardHeader>
            <CardContent>
              {profileDown ? (
                <ErrorState title="Risk geçmişi yüklenemedi" detail={profile?.error ?? "API'ye ulaşılamadı."} />
              ) : (
              <ResponsiveContainer width="100%" height={160}>
                <ComposedChart data={riskHistory} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
                  <XAxis
                    dataKey="index"
                    tick={{ fill: CHART.axis, fontSize: 9 }}
                    tickLine={false}
                    interval="preserveStartEnd"
                    tickFormatter={(value: number) => riskHistory[value]?.time ?? ""}
                  />
                  <YAxis domain={[0, 100]} tick={{ fill: CHART.axis, fontSize: 9 }} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{ background: CHART.tooltipBg, border: `1px solid ${CHART.grid}`, borderRadius: 8, fontSize: 11 }}
                    labelStyle={{ color: CHART.tooltipLabel }}
                    labelFormatter={(value) => riskHistory[Number(value)]?.date ? formatExactDateTime(riskHistory[Number(value)].date) : ""}
                    formatter={(v: number) => [`${v}%`, "Risk"]}
                  />
                  <Line
                    type="monotone" dataKey="risk" stroke={color}
                    strokeWidth={2}
                    dot={(props: { cx?: number; cy?: number; payload?: { risk: number } }) => (
                      <circle
                        cx={props.cx}
                        cy={props.cy}
                        r={props.payload && props.payload.risk >= 55 ? 4 : 2.5}
                        fill={props.payload && props.payload.risk >= 55 ? riskColor(props.payload.risk / 100) : color}
                        stroke={CHART.tooltipBg}
                        strokeWidth={1.5}
                      />
                    )}
                    activeDot={{ r: 4, fill: color }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* Transactions */}
          <Card>
            <CardHeader><CardTitle>Son İşlemler</CardTitle></CardHeader>
            <CardContent>
              {txResult?.source === "mock" ? (
                <ErrorState
                  title="İşlemler yüklenemedi"
                  detail={txResult.error ?? "API'ye ulaşılamadı."}
                />
              ) : transactions.length === 0 ? (
                <EmptyState
                  title="İşlem yok"
                  hint="Bu hesaptan gönderilen kayıt bulunamadı. Demo senaryosunu başlatabilirsiniz."
                  className="border-0 bg-transparent p-4"
                />
              ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-500">
                    {["Zaman", "Karşı Taraf", "Tutar", "Risk", "KPN"].map((h) => (
                      <th key={h} className="pb-2 text-left font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-2 text-slate-500" title={formatExactDateTime(tx.created_at)}>{formatExactDateTime(tx.created_at)}</td>
                      <td className="py-2 font-mono text-slate-300">{maskIban(tx.sender_iban === iban ? tx.receiver_iban : tx.sender_iban)}</td>
                      <td className="py-2 text-right text-slate-200">{formatTRY(tx.amount)}</td>
                      <td className="py-2 text-right font-bold" style={{ color: riskColor(tx.risk_score) }}>
                        {Math.round(tx.risk_score * 100)}
                      </td>
                      <td className="py-2 pl-3">
                        <div className="flex gap-1">
                          {tx.kpn_codes.slice(0, 1).map((k) => <KpnBadge key={k} code={k} />)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              )}
            </CardContent>
          </Card>

          {/* SHAP + Mini graph */}
          <div className="grid grid-cols-2 gap-4">
            {shapAlert?.shap_values ? (
              <Card>
                <CardHeader><CardTitle>SHAP Özellik Etkisi</CardTitle></CardHeader>
                <CardContent>
                  <ShapWaterfall shapValues={shapAlert.shap_values} topN={6} />
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardHeader><CardTitle>SHAP Özellik Etkisi</CardTitle></CardHeader>
                <CardContent>
                  <EmptyState
                    title="Bu hesap için açıklama verisi yok"
                    hint="SHAP katkıları yalnızca uyarı üretilen işlemlerde saklanır."
                    className="border-0 bg-transparent p-4"
                  />
                </CardContent>
              </Card>
            )}
            <Card>
              <CardHeader><CardTitle>Yakın Çevre Ağı</CardTitle></CardHeader>
              <CardContent className="pt-0">
              <div style={{ height: 260 }}>
                {graphLoading ? (
                  <div className="p-4">
                    <Skeleton className="h-[168px] rounded-xl" />
                  </div>
                ) : graphResult?.source === "mock" ? (
                  <div className="p-3">
                    <ErrorState
                      title="Ağ yüklenemedi"
                      detail={graphResult.error}
                      onRetry={() => void refetchGraph()}
                      className="p-4"
                    />
                  </div>
                ) : graphResult?.isEmpty ? (
                  <div className="p-3">
                    <EmptyState
                      title="Bağlantı yok"
                      hint="Bu hesabın son işlemlerinde karşı taraf kaydı bulunamadı."
                      className="border-0 bg-transparent p-4"
                    />
                  </div>
                ) : (
                  <NetworkGraph
                    nodes={graphResult?.data.nodes ?? []}
                    links={graphResult?.data.links ?? []}
                    selectedId={iban}
                    showLegend={false}
                  />
                )}
              </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
