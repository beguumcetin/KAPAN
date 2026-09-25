import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ChevronRight, Filter } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, KpnBadge, SeverityBadge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import ShapWaterfall from "@/components/ShapWaterfall";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { fetchWithFallback } from "@/lib/fetchWithFallback";
import { toTransactionViews, toAlertViews } from "@/lib/adapters";
import type { TransactionView } from "@/types/view";
import { maskIban, formatTRY, formatExactDateTime } from "@/lib/utils";
import { RISK_LABEL_TR, riskColor, riskLevel } from "@/lib/riskPalette";

const CHANNELS = [
  { value: "", label: "Tüm Kanallar" },
  { value: "EFT", label: "EFT" },
  { value: "FAST", label: "FAST" },
  { value: "ATM", label: "ATM" },
  { value: "MOBILE", label: "Mobil" },
  { value: "INTERNET", label: "İnternet" },
];

export default function Live() {
  const navigate = useNavigate();
  const [minRisk, setMinRisk] = useState(0);
  const [channel, setChannel] = useState("");
  const [selectedTx, setSelectedTx] = useState<TransactionView | null>(null);

  const { data: txPage } = useQuery({
    queryKey: ["live-tx-full"],
    queryFn: () =>
      fetchWithFallback(
        "transactions",
        async () =>
          toTransactionViews(await api.listTransactions({ size: "50", order: "desc" })),
        // Uydurma yedek yok: API'ye ulaşılamazsa hata gösterilir.
        { fallback: [], emptyValue: [] },
      ),
    refetchInterval: 3_000,
  });

  const txs = (txPage?.data ?? []).filter(
    (tx) => tx.risk_score >= minRisk && (!channel || tx.channel === channel)
  );

  // Seçili işlemin SHAP'ı: alerts endpoint'i shap_values taşıyor, oradan gelir.
  // Eşik altındaki işlemler için alert üretilmediğinden SHAP da saklanmaz.
  const { data: alertResult, isLoading: alertLoading } = useQuery({
    queryKey: ["tx-alert", selectedTx?.id],
    queryFn: () =>
      fetchWithFallback(
        "alerts",
        async () =>
          toAlertViews(
            await api.listAlerts({ transaction_id: selectedTx!.id, size: "1" }),
          ),
        { fallback: [], emptyValue: [] },
      ),
    enabled: !!selectedTx,
  });

  const txAlert = alertResult?.data[0] ?? null;

  return (
    <div className="flex h-full">
      {/* Main table */}
      <div className="flex-1 flex flex-col min-w-0 p-6 space-y-4">
        {/* Header + filters */}
        <div className="flex items-center gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-100">Canlı İzleme</h1>
            <p className="text-xs text-slate-500">{txs.length} işlem · 3s yenileme</p>
          </div>
          <div className="flex items-center gap-3 ml-auto">
            <Filter size={14} className="text-slate-500" />
            {/* Risk slider — simple select */}
            <Select
              label=""
              options={[
                { value: "0", label: "Tüm Riskler" },
                { value: "0.3", label: "≥ ORTA (30)" },
                { value: "0.6", label: "≥ YÜKSEK (60)" },
                { value: "0.85", label: "≥ KRİTİK (85)" },
              ]}
              value={String(minRisk)}
              onChange={(e) => setMinRisk(Number(e.target.value))}
            />
            <Select
              label=""
              options={CHANNELS}
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
            />
          </div>
        </div>

        {/* Table */}
        {txPage?.source === "mock" ? (
          <ErrorState
            title="İşlem akışı yüklenemedi"
            detail={txPage.error ?? "API'ye ulaşılamadı."}
            className="flex-1"
          />
        ) : txPage?.isEmpty ? (
          <EmptyState
            title="Henüz işlem yok"
            hint="API çalışıyor ancak veritabanında kayıt yok. Demo senaryosunu başlatın veya simülasyon çalıştırın."
            className="flex-1"
          />
        ) : (
        <Card className="flex-1 overflow-hidden">
          <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-180px)]">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-900 border-b border-slate-800 z-10">
                <tr>
                  {["Zaman", "Gönderen", "Alıcı", "Tutar", "Risk Skoru", "KPN Kodları", "Kanal", ""].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {txs.map((tx) => {
                  const color = riskColor(tx.risk_score);
                  const isSelected = selectedTx?.id === tx.id;
                  return (
                    <tr
                      key={tx.id}
                      onClick={() => setSelectedTx(isSelected ? null : tx)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-brand/10 border-l-2 border-brand"
                          : "hover:bg-slate-800/50"
                      }`}
                    >
                      <td className="px-4 py-3 text-slate-500 text-xs whitespace-nowrap" title={formatExactDateTime(tx.created_at)}>
                        {formatExactDateTime(tx.created_at)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-300">
                        {maskIban(tx.sender_iban)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-300">
                        {maskIban(tx.receiver_iban)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-200 tabular-nums whitespace-nowrap">
                        {formatTRY(tx.amount)}
                      </td>
                      <td className="px-4 py-3 w-36">
                        <div className="flex items-center gap-2">
                          <Progress value={tx.risk_score} colorByRisk className="flex-1" />
                          <span className="w-8 text-right text-xs font-bold" style={{ color }}>
                            {Math.round(tx.risk_score * 100)}
                          </span>
                          <span className="w-12 text-right text-[10px] font-semibold" style={{ color }}>
                            {RISK_LABEL_TR[riskLevel(tx.risk_score)]}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {tx.kpn_codes.map((k) => <KpnBadge key={k} code={k} />)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className="text-xs">{tx.channel}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <ChevronRight size={14} className={`text-slate-600 transition-transform ${isSelected ? "rotate-90 text-brand" : ""}`} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
        )}
      </div>

      {/* Detail side panel */}
      <div className={`transition-all duration-300 border-l border-slate-800 bg-slate-950 overflow-hidden ${selectedTx ? "w-80" : "w-0"}`}>
        {selectedTx && (
          <div className="p-5 space-y-5 overflow-y-auto h-full animate-slide-in">
            {/* Risk score header */}
            <div>
              <p className="text-xs text-slate-500 mb-1">Risk Skoru</p>
              <div style={{ color: riskColor(selectedTx.risk_score) }}>
                <div className="text-5xl font-black leading-none">
                  {Math.round(selectedTx.risk_score * 100)}
                </div>
                <div className="mt-1 text-xs font-semibold">
                  {RISK_LABEL_TR[riskLevel(selectedTx.risk_score)]}
                </div>
              </div>
              <SeverityBadge severity={selectedTx.severity} />
            </div>

            {/* Details */}
            <div className="space-y-2 text-sm">
              {[
                ["Gönderen", maskIban(selectedTx.sender_iban)],
                ["Alıcı",    maskIban(selectedTx.receiver_iban)],
                ["Tutar",    formatTRY(selectedTx.amount)],
                ["Kanal",    selectedTx.channel],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between">
                  <span className="text-slate-500">{k}</span>
                  <span className="font-mono text-slate-200 text-xs">{v}</span>
                </div>
              ))}
            </div>

            {/* KPN */}
            {selectedTx.kpn_codes.length > 0 && (
              <div>
                <p className="text-xs text-slate-500 mb-2">KPN Kodları</p>
                <div className="flex flex-wrap gap-1">
                  {selectedTx.kpn_codes.map((k) => <KpnBadge key={k} code={k} />)}
                </div>
              </div>
            )}

            {/* SHAP */}
            <div>
              <p className="text-xs text-slate-500 mb-3">SHAP Özellik Etkisi</p>
              {alertLoading ? (
                <Skeleton className="h-32 rounded-xl" />
              ) : txAlert?.shap_values ? (
                <ShapWaterfall shapValues={txAlert.shap_values} topN={6} />
              ) : (
                <EmptyState
                  title="SHAP açıklaması yok"
                  hint="Bu işlem uyarı eşiğinin altında — SHAP açıklaması yalnızca uyarı üretilen işlemler için saklanıyor."
                  className="border-0 bg-transparent p-4"
                />
              )}
            </div>

            {/* Links */}
            <div className="space-y-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => navigate(`/graph/${selectedTx.sender_iban}`)}
              >
                Network Grafiğinde Gör
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => navigate(`/accounts/${selectedTx.sender_iban}`)}
              >
                Hesap Profilini Aç
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
