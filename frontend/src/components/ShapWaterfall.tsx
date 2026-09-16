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
  pagerank: "PageRank",
  community_id: "Topluluk ID",
  degree_centrality: "Derece Merc.",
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

export default function ShapWaterfall({ shapValues, topN = 10 }: ShapWaterfallProps) {
  const sorted = Object.entries(shapValues)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, topN)
    .map(([key, val]) => ({
      name: FEATURE_LABELS[key] ?? key,
      value: parseFloat(val.toFixed(3)),
    }));

  return (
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
          formatter={(v: number) => [v.toFixed(4), "SHAP"]}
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
  );
}
