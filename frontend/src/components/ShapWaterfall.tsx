import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ReferenceLine, ResponsiveContainer, Cell,
} from "recharts";
import { CHART } from "@/lib/riskPalette";

interface ShapWaterfallProps {
  shapValues: Record<string, number>;
  topN?: number;
}

const FEATURE_LABELS: Record<string, string> = {
  fan_out_score: "Fan-Out Skoru",
  fan_in_score: "Fan-In Skoru",
  station_score: "İstasyon Skoru",
  structuring_score: "Yapılandırma",
  night_tx_ratio: "Gece İşlem Oranı",
  betweenness_centrality: "Arasındalık",
  closeness_centrality: "Yakınlık Mer.",
  pagerank: "PageRank",
  community_id: "Topluluk ID",
  degree_centrality: "Derece Merc.",
  incoming_ratio: "Giriş Oranı",
  outgoing_ratio: "Çıkış Oranı",
  log_amount: "Log Tutar",
  weekend_ratio: "Haftasonu Oran",
  inter_tx_variance: "Zamanlama Var.",
  amount_vs_baseline_ratio: "Tutar Baseline",
  new_counterparty_ratio: "Yeni Karşı Taraf",
  geo_dispersion_score: "Coğrafi Dağılım",
  cross_bank_flag: "Bankalararası",
  channel_encoded: "Kanal",
  clustering_coefficient: "Kümeleme Kat.",
  eigenvector_centrality: "Özv. Merc.",
  triangle_count: "Üçgen Sayısı",
};

const FEATURE_HELP: Record<string, string> = {
  closeness_centrality: "Hesabın ağdaki diğer hesaplara ne kadar yakın olduğunu gösterir.",
  station_score: "Paranın kısa süre durup başka hesaplara aktığı merkez sinyali.",
  channel_encoded: "İşlem kanalının model içindeki kodlanmış etkisi; tek başına kanıt değildir.",
  log_amount: "İşlem tutarının ölçeklenmiş etkisi.",
  eigenvector_centrality: "Güçlü/merkezi hesaplarla bağlantılı olma etkisi.",
  degree_centrality: "Hesabın toplam bağlantı yoğunluğu.",
  pagerank: "Ağın etkili düğümlerinden gelen merkezilik sinyali.",
};

export default function ShapWaterfall({ shapValues, topN = 10 }: ShapWaterfallProps) {
  const sorted = Object.entries(shapValues)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, topN)
    .map(([key, val]) => ({
      key,
      name: FEATURE_LABELS[key] ?? key,
      value: parseFloat(val.toFixed(3)),
    }));

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-3 text-[10px] text-slate-400">
        <span><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: CHART.accent }} />Sağa (+): riski artırır</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: CHART.neutral }} />Sola (−): riski azaltır</span>
        <span className="text-slate-500">SHAP katkısıdır; model skoru değildir.</span>
      </div>
      <ResponsiveContainer width="100%" height={topN * 32 + 20}>
      <BarChart
        data={sorted}
        layout="vertical"
        margin={{ top: 0, right: 40, left: 0, bottom: 0 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} horizontal={false} />
        <XAxis
          type="number"
          tick={{ fill: CHART.axis, fontSize: 11 }}
          axisLine={{ stroke: CHART.axisLine }}
          tickLine={false}
        />
        <YAxis
          type="category"
          dataKey="name"
          width={130}
          tick={{ fill: CHART.neutralStrong, fontSize: 11 }}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip
          cursor={{ fill: "rgba(148,163,184,0.06)" }}
          contentStyle={{ background: CHART.tooltipBg, border: `1px solid ${CHART.tooltipBorder}`, borderRadius: 8, fontSize: 12 }}
          labelStyle={{ color: CHART.fg }}
          formatter={(v: number) => [`${v >= 0 ? "+" : ""}${v.toFixed(4)}`, "Model riskine katkı"]}
        />
        <ReferenceLine x={0} stroke={CHART.axisLine} />
        {/* Yön renkle değil konumla (0 çizgisinin iki yanı) okunur; riski
            artıran katkı vurgu rengi, azaltan nötr gri. */}
        <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={16}>
          {sorted.map((entry, i) => (
            <Cell key={i} fill={entry.value >= 0 ? CHART.accent : CHART.neutral} fillOpacity={0.85} />
          ))}
        </Bar>
      </BarChart>
      </ResponsiveContainer>
      <div className="mt-3 space-y-1.5 border-t border-edge pt-3 text-[10px] text-fg-subtle">
        <p className="font-semibold uppercase tracking-wide text-fg-muted">Özellik sözlüğü</p>
        {sorted.slice(0, 6).map((entry) => (
          <p key={entry.key}><span className="font-medium text-fg-muted">{entry.name}: </span>{FEATURE_HELP[entry.key] ?? "Modelin bu işlem için kullandığı ağ/işlem sinyali."}</p>
        ))}
      </div>
    </div>
  );
}
