import { useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, ArrowDownLeft, ArrowUpRight, Download, Flag,
} from "lucide-react";
import { api } from "@/lib/api";
import NetworkGraph from "@/components/NetworkGraph";
import ShapWaterfall from "@/components/ShapWaterfall";
import NodePanel from "@/components/NodePanel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, KpnBadge, SeverityBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/tooltip";
import { Skeleton, SkeletonTable } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { EmptyState } from "@/components/ui/empty-state";
import { maskIban, formatTRY, relativeTime } from "@/lib/utils";
import { RISK_LABEL_TR, riskColor, riskLevel } from "@/lib/riskPalette";
import type {
  CaseDetail as CaseDetailType, GraphNode, SanctionsScreening, ShapReason,
} from "@/types/api";

const VERDICTS = [
  { value: "", label: "Karar seçin…" },
  { value: "TRUE_POSITIVE", label: "Gerçek Pozitif" },
  { value: "FALSE_POSITIVE", label: "Yanlış Pozitif" },
  { value: "INVESTIGATING", label: "İnceleniyor" },
  { value: "RESTRICTION_RECOMMENDED", label: "Geçici Kısıtlama Öner" },
];

/** Karar → vaka durumu eşlemesi. */
const STATUS_BY_VERDICT: Record<string, string> = {
  TRUE_POSITIVE: "ESCALATED",
  FALSE_POSITIVE: "CLOSED",
  INVESTIGATING: "INVESTIGATING",
  RESTRICTION_RECOMMENDED: "ESCALATED",
};

const STATUSES = [
  { value: "OPEN", label: "Açık" },
  { value: "INVESTIGATING", label: "İnceleniyor" },
  { value: "ESCALATED", label: "Eskalasyon" },
  { value: "CLOSED", label: "Kapatıldı" },
];

function downloadCaseSummary(data: CaseDetailType) {
  const lines = [
    "# KAPAN — Vaka Özeti",
    "",
    `- Hesap: ${data.account_iban}`,
    `- Vaka durumu: ${data.status}`,
    `- En yüksek alarm riski: %${Math.round(data.max_alert_risk_score * 100)}`,
    `- Açık alarm: ${data.open_alert_count}`,
    `- KPN kodları: ${data.kpn_codes.map((k) => k.code).join(", ") || "—"}`,
    `- Birincil sebep: ${data.primary_reason || "—"}`,
    "",
    "## Analist notları",
    ...(data.analyst_notes.length
      ? data.analyst_notes.map((n) => `- ${n.timestamp}: ${n.text}`)
      : ["- Henüz not yok."]),
    "",
    "Bu özet karar destek çıktısıdır; otomatik blokaj talimatı değildir.",
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `kapan-vaka-${data.account_iban.slice(-4)}.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function ShapReasonRow({
  reason,
  maxAbsShap,
}: {
  reason: ShapReason;
  maxAbsShap: number;
}) {
  const increases = reason.direction === "increases";
  const width = maxAbsShap > 0 ? (Math.abs(reason.shap) / maxAbsShap) * 100 : 0;

  return (
    // Riski azaltanlar görsel olarak geri çekilir — analistin önce bakması
    // gereken artıranlar.
    <li className={`py-3 ${increases ? "" : "opacity-60"}`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-semibold text-fg">{reason.label}</span>
        {/* Yön metinle yazılı; renk yalnızca destekleyici. */}
        <span
          className={`shrink-0 text-xs font-semibold ${
            increases ? "text-risk-critical" : "text-risk-low"
          }`}
        >
          {increases ? "riski artırıyor" : "riski azaltıyor"}
        </span>
      </div>

      <p className="mt-1 text-xs leading-relaxed text-fg-muted">{reason.sentence}</p>

      <div className="mt-2 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
          <div
            className={`h-full rounded-full ${
              increases ? "bg-risk-critical" : "bg-risk-low"
            }`}
            style={{ width: `${width}%` }}
          />
        </div>
        <span className="w-16 shrink-0 text-right font-mono text-[10px] text-fg-subtle">
          {reason.shap > 0 ? "+" : ""}{reason.shap.toFixed(2)}
        </span>
      </div>
    </li>
  );
}

/** İzleme listesi taraması — KPN-110 ile aynı kaynak (watchlist tablosu). */
function ScreeningStrip({ screening, hops }: { screening: SanctionsScreening; hops: number }) {
  const lists = screening.checked_lists.length ? screening.checked_lists.join(", ") : "İç izleme listesi";
  if (screening.status === "clean") {
    return (
      <p className="mt-3 border-t border-edge pt-3 text-sm text-fg-subtle">
        İzleme listesi: <span className="font-semibold text-fg">temiz</span> — {hops} adımlık ağda
        listeli hesap yok · taranan: {lists}
      </p>
    );
  }
  const hit = screening.status === "hit";
  return (
    <div
      className={`mt-3 rounded-lg border px-3 py-2 text-sm ${
        hit ? "border-danger/40 bg-danger/10 text-danger" : "border-warning/40 bg-warning/10 text-warning"
      }`}
    >
      <p className="font-semibold">
        İzleme listesi: {hit ? "EŞLEŞME — bu hesap listede (KPN-110)" : "İNCELE — vaka ağında listeli hesap var"}
      </p>
      <ul className="mt-1 space-y-0.5 text-fg">
        {screening.matches.map((m) => (
          <li key={m.iban} className="font-mono text-xs">
            {maskIban(m.iban)} · {m.relation} · {m.list_name}
            {m.reason ? ` · ${m.reason}` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function CaseDetail() {
  const { caseId } = useParams<{ caseId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [hops, setHops] = useState(2);
  const [maxAge, setMaxAge] = useState<number | null>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [verdict, setVerdict] = useState("");
  const [note, setNote] = useState("");
  const [shapOpen, setShapOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["case", caseId, hops],
    queryFn: () => api.getCase(caseId!, hops),
    enabled: !!caseId,
    retry: false,
  });

  const decide = useMutation({
    mutationFn: (body: { status?: string; verdict?: string; note?: string }) =>
      api.updateCase(caseId!, body),
    onSuccess: (updated: CaseDetailType) => {
      setActionError(null);
      setNote("");
      setVerdict("");
      queryClient.setQueryData(["case", caseId, hops], updated);
      void queryClient.invalidateQueries({ queryKey: ["cases"] });
    },
    onError: (err: Error) => {
      // Optimistic güncelleme yok; sunucu reddettiyse form durumu korunur.
      setActionError(err.message);
    },
  });

  /**
   * Kaydırıcı aralığı verinin KENDİ aralığına oturur. 0'dan başlatmak,
   * kenarların hepsi 21–27 saat bandındayken kaydırıcının ilk %80'ini boş
   * bırakıyordu — smurfing'in kronolojik açılışı görünmüyordu.
   */
  const ageRange = useMemo(() => {
    const ages = (data?.subgraph.links ?? []).map((l) => l.age_hours);
    if (!ages.length) return { min: 0, max: 1, step: 0.1 };
    const min = Math.max(0, Math.floor(Math.min(...ages) * 10) / 10);
    const max = Math.ceil(Math.max(...ages) * 10) / 10;
    const span = Math.max(max - min, 0.1);
    return { min, max, step: Math.max(span / 120, 0.01) };
  }, [data]);

  // Önce riski artıranlar, sonra |SHAP| büyüklüğü.
  const sortedReasons = useMemo(() => {
    const reasons = data?.shap_reasons ?? [];
    return [...reasons].sort((a, b) => {
      if (a.direction !== b.direction) return a.direction === "increases" ? -1 : 1;
      return Math.abs(b.shap) - Math.abs(a.shap);
    });
  }, [data]);

  // Katkı barı ölçeği: en büyük |SHAP| %100.
  const maxAbsShap = useMemo(
    () => Math.max(0, ...(data?.shap_reasons ?? []).map((r) => Math.abs(r.shap))),
    [data],
  );

  if (isLoading) {
    return (
      <div className="space-y-6 p-6">
        <Skeleton className="h-20 rounded-xl" />
        <div className="grid grid-cols-3 gap-6">
          <Skeleton className="col-span-2 h-[420px] rounded-xl" />
          <Skeleton className="h-[420px] rounded-xl" />
        </div>
        <SkeletonTable rows={6} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6">
        <ErrorState
          title="Vaka dosyası yüklenemedi"
          detail={error?.message ?? "Vaka bulunamadı."}
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  const badgeSeverity = data.max_alert_severity;
  const visibleEdgeCount =
    maxAge === null
      ? data.subgraph.links.length
      : data.subgraph.links.filter((l) => l.age_hours <= maxAge).length;

  return (
    <div className="animate-fade-in space-y-6 p-6">
      {/* ── 1. Başlık şeridi ──────────────────────────────────────────── */}
      <div className="rounded-xl border border-edge bg-surface-1 p-4">
        <div className="flex flex-wrap items-start gap-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(-1)}
            aria-label="Geri dön"
          >
            <ArrowLeft size={14} />
          </Button>

          <div className="min-w-0">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-brand">Vaka dosyası · analist incelemesi</p>
            <h1 className="font-mono text-xl font-bold text-fg">
              {maskIban(data.account_iban)}
            </h1>
            <p className="mt-0.5 font-mono text-xs text-fg-subtle">{data.account_iban}</p>
            {/* İkincil ama okunur: rozet baskın kalsın diye daha küçük, ancak
                projeksiyonda seçilebilsin diye 14px tabanında. */}
            <p className="mt-1 text-sm text-fg-muted">
              Hesap ortalaması{" "}
              <span className="font-semibold text-fg">
                {Math.round(data.account_risk_score * 100)}
              </span>{" "}
              <span className="font-semibold">
                {RISK_LABEL_TR[data.account_risk_level]}
              </span>
            </p>
          </div>

          {/* Rozet max_alert_severity'den — EMA'dan değil. */}
          <div className="flex items-center gap-2">
            {badgeSeverity ? (
              <SeverityBadge severity={badgeSeverity} />
            ) : (
              <Badge variant="outline">Alert yok</Badge>
            )}
            <span
              className="text-4xl font-black leading-none"
              style={{ color: riskColor(data.max_alert_risk_score) }}
            >
              {Math.round(data.max_alert_risk_score * 100)}
            </span>
            <Badge variant="outline">{data.open_alert_count} açık alert</Badge>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {data.kpn_codes.map((k) => (
              <KpnBadge key={k.code} code={k.code} />
            ))}
          </div>

          <div className="ml-auto flex items-center gap-3">
            <Select
              label=""
              aria-label="Vaka durumu"
              value={data.status}
              onChange={(e) => decide.mutate({ status: e.target.value })}
              options={STATUSES}
            />
            <Tooltip content="Analist incelemesi için Markdown vaka özeti indirir; STR/MASAK bildirimi değildir.">
              <Button variant="primary" size="sm" onClick={() => downloadCaseSummary(data)}>
                <Download size={14} />
                Vaka özetini indir
              </Button>
            </Tooltip>
          </div>
        </div>

        {data.primary_reason && (
          <p className="mt-3 border-t border-edge pt-3 text-sm text-fg">
            <span className="text-fg-subtle">Birincil sebep: </span>
            <span className="font-semibold">{data.primary_reason}</span>
          </p>
        )}

        <ScreeningStrip screening={data.sanctions_screening} hops={hops} />
      </div>

      {/* ── 2. Graf + gerekçeler ──────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle>İşlem Ağı</CardTitle>
              <div className="flex items-center gap-4 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-fg-subtle">Derinlik:</span>
                  {[1, 2, 3].map((h) => (
                    <button
                      key={h}
                      onClick={() => setHops(h)}
                      aria-pressed={hops === h}
                      className={`rounded-lg px-2.5 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                        hops === h
                          ? "bg-brand text-white"
                          : "bg-surface-2 text-fg-muted hover:bg-edge-strong"
                      }`}
                    >
                      {h}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2">
                  <span className="text-fg-subtle">Zaman:</span>
                  <input
                    type="range"
                    min={ageRange.min}
                    max={ageRange.max}
                    step={ageRange.step}
                    value={maxAge ?? ageRange.max}
                    onChange={(e) => setMaxAge(Number(e.target.value))}
                    className="w-40 accent-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    aria-label="Kenarları yaşa göre filtrele"
                  />
                  <span className="w-24 font-mono text-fg-muted">
                    {maxAge === null ? "tümü" : `≤ ${maxAge.toFixed(1)} sa`}
                  </span>
                  <span className="text-fg-subtle">
                    {visibleEdgeCount}/{data.subgraph.links.length} kenar
                  </span>
                  {maxAge !== null && (
                    <button
                      onClick={() => setMaxAge(null)}
                      className="text-fg-subtle underline hover:text-fg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      sıfırla
                    </button>
                  )}
                </label>
              </div>
            </div>
          </CardHeader>
          <div className="flex" style={{ height: 460 }}>
            <div className="min-w-0 flex-1">
              {data.subgraph.nodes.length === 0 ? (
                <div className="flex h-full items-center justify-center p-6">
                  <EmptyState
                    title="Ağ verisi yok"
                    hint="Bu hesabın son işlemlerinde karşı taraf kaydı bulunamadı."
                  />
                </div>
              ) : (
                <NetworkGraph
                  nodes={data.subgraph.nodes}
                  links={data.subgraph.links}
                  sizeBy="betweenness"
                  focusId={data.account_iban}
                  visibleMaxAgeHours={maxAge}
                  selectedId={selectedNode?.id ?? data.account_iban}
                  onNodeClick={setSelectedNode}
                />
              )}
            </div>
            {selectedNode && (
              <div className="w-64 shrink-0">
                <NodePanel node={selectedNode} onClose={() => setSelectedNode(null)} />
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Neden Uyarı Üretildi</CardTitle>
            <p className="mt-1 text-xs leading-relaxed text-fg-muted">
              Modelin bu skoru neden verdiğini gösteren ilk {sortedReasons.length} etken.
              Önce riski artıranlar listelenir.
            </p>
          </CardHeader>
          <CardContent>
            {sortedReasons.length === 0 ? (
              <EmptyState
                title="SHAP açıklaması yok"
                hint="Bu vakaya bağlı alert bulunamadı; açıklama yalnızca uyarı üretilen işlemler için saklanıyor."
                className="border-0 bg-transparent p-4"
              />
            ) : (
              <>
                <ul className="max-h-[420px] divide-y divide-edge overflow-y-auto pr-1">
                  {sortedReasons.map((r) => (
                    <ShapReasonRow key={r.feature} reason={r} maxAbsShap={maxAbsShap} />
                  ))}
                </ul>
                <button
                  onClick={() => setShapOpen((v) => !v)}
                  aria-expanded={shapOpen}
                  className="mt-3 w-full rounded-lg border border-edge px-3 py-2 text-xs text-fg-muted transition-colors hover:border-edge-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {shapOpen ? "Katkı grafiğini gizle" : "Katkı grafiğini göster"}
                </button>
                {shapOpen && data.alerts[0]?.shap_values && (
                  <div className="mt-3">
                    <ShapWaterfall shapValues={data.alerts[0].shap_values} topN={8} />
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── 3. İşlem zaman çizelgesi ──────────────────────────────────── */}
      <Card>
        <CardHeader><CardTitle>İşlem Zaman Çizelgesi</CardTitle></CardHeader>
        <CardContent>
          {data.transaction_timeline.length === 0 ? (
            <EmptyState
              title="İşlem yok"
              hint="Bu hesaba ait kayıt bulunamadı."
              className="border-0 bg-transparent p-4"
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-edge text-xs uppercase tracking-wide text-fg-subtle">
                    {["Zaman", "Yön", "Karşı Taraf", "Tutar", "Kanal", "Risk", "Durum"].map((h) => (
                      <th key={h} className="whitespace-nowrap pb-2 text-left font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-edge/60">
                  {data.transaction_timeline.map((tx, i) => (
                    <tr
                      key={`${tx.timestamp}-${i}`}
                      className={tx.flagged ? "bg-risk-critical/5" : undefined}
                    >
                      <td className="whitespace-nowrap py-2.5 text-fg-subtle">
                        {new Date(tx.timestamp).toLocaleString("tr-TR")}
                      </td>
                      <td className="py-2.5">
                        <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
                          {tx.direction === "in" ? (
                            <ArrowDownLeft size={13} className="text-risk-low" />
                          ) : (
                            <ArrowUpRight size={13} className="text-risk-high" />
                          )}
                          {tx.direction === "in" ? "Gelen" : "Giden"}
                        </span>
                      </td>
                      <td className="py-2.5 font-mono text-xs text-fg-muted">
                        {maskIban(tx.counterparty_iban)}
                      </td>
                      <td className="py-2.5 text-right font-semibold text-fg">
                        {formatTRY(tx.amount)}
                      </td>
                      <td className="py-2.5">
                        <Badge variant="outline" className="text-[10px]">{tx.channel}</Badge>
                      </td>
                      <td
                        className="py-2.5 text-right font-bold"
                        style={{ color: riskColor(tx.risk_score) }}
                      >
                        {Math.round(tx.risk_score * 100)}{" "}
                        <span className="text-[10px] font-semibold">
                          {RISK_LABEL_TR[riskLevel(tx.risk_score)]}
                        </span>
                      </td>
                      <td className="py-2.5">
                        {tx.flagged ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-risk-critical">
                            <Flag size={11} />
                            Uyarı üretildi
                          </span>
                        ) : (
                          <span className="text-xs text-fg-subtle">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── 4. Analist kararı ─────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>Analist Kararı</CardTitle>
          <p className="mt-1 text-xs leading-relaxed text-fg-muted">
            KAPAN karar destek sistemidir; işlemi otomatik bloke etmez. Gerçek pozitif kararından sonra
            uyum birimi, kurum politikası uyarınca eskalasyon, geçici kısıtlama veya MASAK bildirimi değerlendirir.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {actionError && (
            <div className="rounded-lg border border-risk-critical/30 bg-risk-critical/5 px-4 py-2 text-xs text-risk-critical">
              Karar kaydedilemedi: {actionError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Select
              label="Karar"
              value={verdict}
              onChange={(e) => setVerdict(e.target.value)}
              options={VERDICTS}
            />
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs text-fg-muted" htmlFor="case-note">
                Not
              </label>
              <Textarea
                id="case-note"
                rows={3}
                placeholder="Gerekçenizi yazın…"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button
              variant="primary"
              disabled={!verdict || decide.isPending}
              onClick={() =>
                decide.mutate({
                  verdict,
                  note: note || undefined,
                  status: STATUS_BY_VERDICT[verdict],
                })
              }
            >
              {decide.isPending ? "Kaydediliyor…" : "Kararı kaydet"}
            </Button>
            <span className="text-xs text-fg-subtle">
              Karar vaka durumunu ve denetim notunu günceller; kısıtlama yalnız yetkili uyum ekibi tarafından uygulanır.
            </span>
          </div>

          {data.analyst_notes.length > 0 && (
            <div className="space-y-2 border-t border-edge pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">
                Geçmiş notlar
              </p>
              {data.analyst_notes.map((n, i) => (
                <div key={i} className="rounded-lg bg-surface-2 p-3 text-xs">
                  <div className="mb-1 flex items-center gap-2 text-fg-subtle">
                    <span className="font-semibold text-fg-muted">{n.author ?? "—"}</span>
                    {n.verdict && <Badge variant="outline" className="text-[10px]">{n.verdict}</Badge>}
                    <span>{relativeTime(n.timestamp)}</span>
                  </div>
                  <p className="text-fg-muted">{n.text}</p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
