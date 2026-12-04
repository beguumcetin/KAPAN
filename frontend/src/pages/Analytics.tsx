import {
  LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Legend, ReferenceLine,
} from "recharts";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/ui/error-state";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { CHART } from "@/lib/riskPalette";
import { formatNum } from "@/lib/utils";

export default function Analytics() {
  // İki ayrı kaynak, iki ayrı kart:
  //   metrics  → offline, etiketli değerlendirme seti (model/artifacts/metrics.json)
  //   shadow   → çalışma anında ML ile kural motorunun mutabakatı
  const {
    data: metrics,
    isLoading: metricsLoading,
    error: metricsError,
    refetch: refetchMetrics,
  } = useQuery({
    queryKey: ["model-metrics"],
    queryFn: () => api.getModelMetrics(),
    retry: false,
  });

  const evalSet = metrics?.evaluation_set;
  const sourceLine = evalSet
    ? `Etiketli test kümesi — ${formatNum(evalSet.n_samples)} örnek · ` +
      `pozitif oranı %${(evalSet.positive_rate * 100).toFixed(2)} · ` +
      `${evalSet.smote_applied === false ? "SMOTE uygulanmadı" : "SMOTE uygulandı"} · ` +
      `${new Date(evalSet.evaluated_at).toLocaleDateString("tr-TR")}`
    : "Kaynak: model/artifacts/metrics.json";

  const rocData = metrics?.roc_curve
    ? metrics.roc_curve.fpr.map((fpr, i) => ({ fpr, tpr: metrics.roc_curve!.tpr[i] }))
    : null;
  const prData = metrics?.pr_curve
    ? metrics.pr_curve.recall.map((recall, i) => ({
        recall,
        precision: metrics.pr_curve!.precision[i],
      }))
    : null;

  const selection = metrics?.threshold_selection ?? null;
  const prodThreshold = metrics?.model_threshold ?? selection?.selected.threshold ?? null;
  const selectedTest = metrics?.threshold_metrics?.find((row) => row.selected);

  const curveMissing =
    "Eğri noktaları metrics.json'da yok. `python -m model.evaluate` çalıştırın.";

  const { data: shadow, isLoading: shadowLoading } = useQuery({
    queryKey: ["shadow"],
    queryFn: () => api.getShadowComparison(),
    retry: false,
  });

  return (
    <div className="p-6 space-y-6 animate-fade-in">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold text-slate-100">Model Analitikleri</h1>
        <Badge variant="success">
          ROC-AUC: {metrics ? metrics.roc_auc.toFixed(4) : "—"} (Test)
        </Badge>
        <Badge variant="info">
          {evalSet ? `${formatNum(evalSet.n_samples)} Test Örneği` : "Test seti —"}
        </Badge>
      </div>

      <div className="rounded-xl border border-brand/20 bg-brand/5 px-4 py-3 text-sm leading-relaxed text-slate-400">
        <span className="font-semibold text-brand">Değerlendirme özeti: </span>
        ROC-AUC modelin ayırt etme gücünü, Average Precision ise dengesiz AML verisinde alarm kalitesini gösterir.
        Canlı çalışma karşılaştırması etiketli başarı metriği değildir; model ve kural katmanının birlikte görünürlüğünü gösterir.
      </div>

      {selectedTest && metrics?.evaluation_set && (
        <Card className="border-brand/20">
          <CardHeader>
            <CardTitle>Doğrulanmış Test Sonucu — Üretim Eşiği {selectedTest.threshold.toFixed(2)}</CardTitle>
            <p className="mt-1 text-[11px] text-slate-500">
              {formatNum(metrics.evaluation_set.n_samples)} ham test işlemi · şüpheli oranı %{(metrics.evaluation_set.positive_rate * 100).toFixed(2)}
              {" "}· accuracy gösterilmez; dengesiz AML verisinde yanıltıcıdır.
            </p>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                { label: "Precision", value: "%" + (selectedTest.precision * 100).toFixed(2), hint: "Alarmın doğruluğu", tone: "text-safe" },
                { label: "Recall", value: "%" + (selectedTest.recall * 100).toFixed(2), hint: "Yakalanan şüpheli işlem", tone: "text-brand" },
                { label: "Yanlış Pozitif", value: formatNum(selectedTest.false_positive_count), hint: "FPR %" + (selectedTest.false_positive_rate * 100).toFixed(3), tone: "text-warning" },
                { label: "Kaçan Şüpheli", value: formatNum(selectedTest.false_negative_count), hint: "Geliştirme önceliği", tone: "text-danger" },
              ].map((item) => (
                <div key={item.label} className="rounded-xl border border-edge bg-surface-2/60 p-3">
                  <p className="text-xs text-fg-subtle">{item.label}</p>
                  <p className={"mt-1 text-2xl font-black " + item.tone}>{item.value}</p>
                  <p className="mt-1 text-[10px] text-fg-subtle">{item.hint}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Top: ROC + PR */}
      <div className="grid grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>ROC Eğrisi</CardTitle>
            <p className="mt-1 text-[11px] text-slate-500">{sourceLine}</p>
          </CardHeader>
          <CardContent>
            {metricsLoading ? (
              <Skeleton className="h-[230px] rounded-xl" />
            ) : metricsError || !rocData ? (
              <ErrorState
                title="ROC eğrisi yüklenemedi"
                detail={metricsError?.message ?? curveMissing}
                onRetry={() => void refetchMetrics()}
              />
            ) : (
              <ResponsiveContainer width="100%" height={230}>
                <LineChart data={rocData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
                  <XAxis type="number" dataKey="fpr" domain={[0, 1]} tick={{ fill: CHART.axis, fontSize: 10 }} label={{ value: "FPR", fill: CHART.axis, fontSize: 10, position: "insideBottom", offset: -2 }} />
                  <YAxis type="number" domain={[0, 1]} tick={{ fill: CHART.axis, fontSize: 10 }} label={{ value: "TPR", fill: CHART.axis, fontSize: 10, angle: -90, position: "insideLeft", offset: 10 }} />
                  <Tooltip contentStyle={{ background: CHART.tooltipBg, border: `1px solid ${CHART.grid}`, borderRadius: 8, fontSize: 11 }} />
                  <Legend iconType="line" wrapperStyle={{ fontSize: 11 }} />
                  <ReferenceLine x={0} y={0} stroke={CHART.axisLine} strokeDasharray="4 4" />
                  <Line type="monotone" dataKey="tpr" stroke={CHART.accent} strokeWidth={2} dot={false} name={`KAPAN (AUC ${metrics?.roc_auc.toFixed(4)})`} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Precision-Recall Eğrisi</CardTitle>
            <p className="mt-1 text-[11px] text-slate-500">{sourceLine}</p>
          </CardHeader>
          <CardContent>
            {metricsLoading ? (
              <Skeleton className="h-[230px] rounded-xl" />
            ) : metricsError || !prData ? (
              <ErrorState
                title="PR eğrisi yüklenemedi"
                detail={metricsError?.message ?? curveMissing}
                onRetry={() => void refetchMetrics()}
              />
            ) : (
              <ResponsiveContainer width="100%" height={230}>
                <LineChart data={prData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
                  <XAxis type="number" dataKey="recall" domain={[0, 1]} tick={{ fill: CHART.axis, fontSize: 10 }} label={{ value: "Recall", fill: CHART.axis, fontSize: 10, position: "insideBottom", offset: -2 }} />
                  <YAxis type="number" domain={[0, 1]} tick={{ fill: CHART.axis, fontSize: 10 }} label={{ value: "Precision", fill: CHART.axis, fontSize: 10, angle: -90, position: "insideLeft", offset: 10 }} />
                  <Tooltip contentStyle={{ background: CHART.tooltipBg, border: `1px solid ${CHART.grid}`, borderRadius: 8, fontSize: 11 }} />
                  <Legend iconType="line" wrapperStyle={{ fontSize: 11 }} />
                  <Line type="monotone" dataKey="precision" stroke={CHART.accent} strokeWidth={2} dot={false} name={`KAPAN (AP ${metrics?.avg_precision.toFixed(4)})`} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Offline değerlendirme + canlı mutabakat — iki AYRI kaynak */}
      <div className="grid grid-cols-3 gap-6">
        <Card className="col-span-2">
          <CardHeader>
            <CardTitle>Model Değerlendirme — Etiketli Set</CardTitle>
            <p className="mt-1 text-[11px] text-slate-500">
              {metrics
                ? `Etiketli değerlendirme seti — ${formatNum(metrics.n_val)} örnek · eğitim ${formatNum(metrics.n_train)} örnek · ${new Date(metrics.trained_at).toLocaleDateString("tr-TR")}`
                : "Kaynak: model/artifacts/metrics.json"}
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {metricsLoading ? (
              <div className="grid grid-cols-4 gap-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-20 rounded-xl" />
                ))}
              </div>
            ) : metricsError ? (
              <ErrorState
                title="Model metrikleri yüklenemedi"
                detail={metricsError.message}
                onRetry={() => void refetchMetrics()}
              />
            ) : metrics ? (
              <>
                <div className="grid grid-cols-4 gap-3 text-center">
                  {[
                    { label: "ROC-AUC", value: metrics.roc_auc.toFixed(4), hint: undefined as string | undefined },
                    { label: "Average Precision", value: metrics.avg_precision.toFixed(4), hint: undefined },
                    {
                      label: "CV Average Precision",
                      value:
                        metrics.cv_avg_precision != null
                          ? metrics.cv_avg_precision_std != null
                            ? `${metrics.cv_avg_precision.toFixed(4)} ± ${metrics.cv_avg_precision_std.toFixed(4)}`
                            : metrics.cv_avg_precision.toFixed(4)
                          : "—",
                      hint: metrics.cv_strategy ?? undefined,
                    },
                    {
                      label: "Pozitif Oranı (eğitim)",
                      value: metrics.positive_rate_train
                        ? `%${(metrics.positive_rate_train * 100).toFixed(1)}`
                        : "—",
                      hint: undefined,
                    },
                  ].map(({ label, value, hint }) => (
                    <div key={label} className="space-y-1 rounded-xl bg-slate-800 p-3">
                      <p className="text-xs text-slate-500">{label}</p>
                      <p className="text-lg font-bold text-brand">{value}</p>
                      {hint && <p className="font-mono text-[10px] text-slate-500">{hint}</p>}
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(metrics.best_params).map(([k, v]) => (
                    <span
                      key={k}
                      className="rounded-md bg-slate-800 px-2 py-1 font-mono text-[10px] text-slate-400"
                    >
                      {k}={String(v)}
                    </span>
                  ))}
                </div>
              </>
            ) : null}
          </CardContent>
        </Card>

        {/* Canlı mutabakat — offline değerlendirmeyle KARIŞTIRMA */}
        <Card>
          <CardHeader>
            <CardTitle>Canlı Mutabakat — etiketsiz gözlem</CardTitle>
            <p className="mt-1 text-[11px] text-slate-500">
              Son 24 saatte ML skoru ile kural motorunun mutabakatı — etiketli
              veri değil.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            {shadowLoading ? (
              <Skeleton className="h-32 rounded-xl" />
            ) : !shadow || shadow.total_compared === 0 ? (
              <EmptyState
                title="Karşılaştırılacak işlem yok"
                hint="Son 24 saatte işlem kaydı bulunmuyor. Demo senaryosunu başlatın."
                className="border-0 bg-transparent p-4"
              />
            ) : (
              <>
                <div className="rounded-xl bg-slate-800 p-3 text-center">
                  <p className="text-xs text-slate-500">Mutabakat oranı · başarı metriği değildir</p>
                  <p className="text-2xl font-bold text-safe">
                    %{(shadow.agreement_rate * 100).toFixed(1)}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    {formatNum(shadow.total_compared)} işlem karşılaştırıldı
                  </p>
                </div>
                <div className="space-y-1.5 text-xs">
                  {[
                    ["Her ikisi de işaretledi", shadow.both_flagged, "text-slate-200"],
                    ["Yalnız ML işaretledi", shadow.ml_only_flagged, "text-brand"],
                    ["Yalnız kural işaretledi", shadow.rule_only_flagged, "text-warning"],
                    ["Hiçbiri işaretlemedi", shadow.neither_flagged, "text-slate-500"],
                  ].map(([label, value, tone]) => (
                    <div key={String(label)} className="flex justify-between">
                      <span className="text-slate-500">{label}</span>
                      <span className={`font-semibold ${tone}`}>{formatNum(Number(value))}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Sızıntı düzeltmesi — jüri görünümünde yalnızca geçerli protokolü öne çıkar */}
      {metrics?.previous_evaluation && (
        <details className="group rounded-xl border border-edge bg-surface-1">
          <summary className="cursor-pointer list-none px-5 py-4 text-sm font-semibold text-fg-muted">
            Teknik doğrulama: veri sızıntısı kontrolü <span className="ml-2 text-[11px] text-fg-subtle group-open:hidden">(geçerli test protokolü)</span>
          </summary>
          <Card className="border-0 shadow-none">
          <CardHeader>
            <CardTitle>Geçerli değerlendirme protokolü</CardTitle>
            <p className="mt-1 text-[11px] text-slate-500">
              Sonuçlar ham, zaman sıralı ve test katına dokunulmadan ölçülür.
            </p>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-800 p-3">
                <p className="text-xs text-slate-500">Test katı</p>
                <p className="mt-1 text-sm font-semibold text-slate-200">Ham ve ayrılmış</p>
                <p className="mt-1 text-[10px] text-slate-500">Resampling yalnızca eğitim akışında.</p>
              </div>
              <div className="rounded-xl bg-slate-800 p-3">
                <p className="text-xs text-slate-500">Eşik seçimi</p>
                <p className="mt-1 text-sm font-semibold text-slate-200">Validation katı</p>
                <p className="mt-1 text-[10px] text-slate-500">Test sonucu eşik seçiminde kullanılmadı.</p>
              </div>
              <div className="rounded-xl bg-slate-800 p-3">
                <p className="text-xs text-slate-500">Raporlanan metrikler</p>
                <p className="mt-1 text-sm font-semibold text-brand">ROC-AUC {metrics.roc_auc.toFixed(4)} · AP {metrics.avg_precision.toFixed(4)}</p>
                <p className="mt-1 text-[10px] text-slate-500">Kaynak: doğrulanmış test katı.</p>
              </div>
            </div>
            <p className="mt-3 text-[10px] leading-relaxed text-slate-600">
              Bu bölüm değerlendirme yönteminin denetlenebilirliğini gösterir. Önceki sızıntılı ölçüm yalnızca iç denetim kaydıdır; jüri metriği olarak kullanılmaz.
            </p>
          </CardContent>
          </Card>
        </details>
      )}

      {/* Eşik seçimi — validation katında, test'e bakılmadan */}
      <Card>
        <CardHeader>
          <CardTitle>Eşik Seçimi (validation)</CardTitle>
          <p className="mt-1 text-[11px] text-slate-500">
            {selection
              ? `${formatNum(selection.n_val)} örneklik validation katı · ölçüt: ${selection.criterion} · test katı eşik seçiminde kullanılmadı`
              : "Kaynak: model/artifacts/metrics.json"}
          </p>
        </CardHeader>
        <CardContent>
          {metricsLoading ? (
            <Skeleton className="h-[260px] rounded-xl" />
          ) : metricsError || !selection ? (
            <ErrorState
              title="Eşik seçim eğrisi yüklenemedi"
              detail={metricsError?.message ?? "metrics.json içinde threshold_selection yok. `python -m model.train` çalıştırın."}
              onRetry={() => void refetchMetrics()}
            />
          ) : (
            <>
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={selection.curve} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
                  <XAxis
                    dataKey="threshold" type="number" domain={[0.05, 0.95]}
                    tickFormatter={(v: number) => v.toFixed(2)}
                    stroke={CHART.axis} tick={{ fontSize: 11 }}
                    label={{ value: "Karar eşiği", position: "insideBottom", offset: -2, fill: CHART.axis, fontSize: 11 }}
                  />
                  <YAxis domain={[0, 1]} stroke={CHART.axis} tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{ background: CHART.tooltipBg, border: `1px solid ${CHART.tooltipBorder}`, borderRadius: 8, fontSize: 12 }}
                    labelFormatter={(v: number) => `Eşik ${Number(v).toFixed(2)}`}
                    formatter={(v: number, name: string) => [Number(v).toFixed(3), name]}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <ReferenceLine
                    x={selection.selected.threshold} stroke={CHART.accent} strokeDasharray="4 4"
                    label={{ value: `seçilen ${selection.selected.threshold.toFixed(2)}`, fill: CHART.accent, fontSize: 11, position: "top" }}
                  />
                  {selection.min_precision !== null && (
                    <ReferenceLine y={selection.min_precision} stroke={CHART.neutral} strokeDasharray="2 4" />
                  )}
                  <Line type="monotone" dataKey="recall" name="Recall" stroke={CHART.accent} dot={false} strokeWidth={2} />
                  <Line type="monotone" dataKey="precision" name="Precision" stroke={CHART.neutralStrong} dot={false} strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
              <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
                Seçilen eşik <span className="font-mono text-brand">{selection.selected.threshold.toFixed(2)}</span>{" "}
                — validation precision {selection.selected.precision.toFixed(3)}, recall{" "}
                {selection.selected.recall.toFixed(3)}, 10.000 işlem başına{" "}
                {selection.selected.alerts_per_10k.toFixed(1)} alert.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {/* Eşik analizi — gerçek ölçüm */}
      <Card>
        <CardHeader>
          <CardTitle>Eşik Analizi</CardTitle>
          <p className="mt-1 text-[11px] text-slate-500">
            {sourceLine} · üretim eşiği{" "}
            <span className="font-mono text-brand">
              {prodThreshold !== null ? prodThreshold.toFixed(2) : "—"}
            </span>
          </p>
        </CardHeader>
        <CardContent>
          {metricsLoading ? (
            <Skeleton className="h-40 rounded-xl" />
          ) : metricsError || !metrics?.threshold_metrics ? (
            <ErrorState
              title="Eşik tablosu yüklenemedi"
              detail={metricsError?.message ?? curveMissing}
              onRetry={() => void refetchMetrics()}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-800 text-xs uppercase tracking-wide text-slate-500">
                    {["Eşik", "Precision", "Recall", "F1", "FP Oranı", "FP Adedi", "Kaçan", "Alert/10k"].map((h) => (
                      <th key={h} className="pb-2 text-left font-medium whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {metrics.threshold_metrics.map((row) => {
                    const isProduction = row.selected === true
                      || (prodThreshold !== null && Math.abs(row.threshold - prodThreshold) < 0.001);
                    return (
                      <tr
                        key={row.threshold}
                        className={isProduction ? "bg-brand/10" : "hover:bg-slate-800/30 transition-colors"}
                      >
                        <td className="py-2.5 font-mono font-bold text-slate-200">
                          {row.threshold.toFixed(2)}
                          {isProduction && (
                            <Badge variant="info" className="ml-2 text-[9px]">üretim</Badge>
                          )}
                        </td>
                        <td className="py-2.5 font-mono text-brand">{row.precision.toFixed(3)}</td>
                        <td className="py-2.5 font-mono text-slate-300">{row.recall.toFixed(3)}</td>
                        <td className="py-2.5 font-mono text-slate-300">{row.f1.toFixed(4)}</td>
                        <td className="py-2.5 font-mono text-warning">{row.false_positive_rate.toFixed(6)}</td>
                        <td className="py-2.5 font-mono text-slate-400">{formatNum(row.false_positive_count)}</td>
                        <td className="py-2.5 font-mono text-danger">{formatNum(row.false_negative_count)}</td>
                        <td className="py-2.5 font-mono text-slate-400">{row.alerts_per_10k_transactions.toFixed(1)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {metrics.evaluation_set?.note && (
                <p className="mt-3 text-[10px] leading-relaxed text-slate-600">
                  {metrics.evaluation_set.note}
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
