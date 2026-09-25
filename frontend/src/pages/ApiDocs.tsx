import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Play, Copy, Check, ExternalLink } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";

const BASE = "http://localhost:8000";

interface Endpoint {
  method: "GET" | "POST" | "PATCH";
  path: string;
  summary: string;
  description: string;
  request?: object;
  response: object;
  tags?: string[];
  tryable?: boolean;
}

const ENDPOINTS: { group: string; color: string; items: Endpoint[] }[] = [
  {
    group: "İşlem Analizi",
    color: "text-brand",
    items: [
      {
        method: "POST", path: "/api/v1/transactions/analyze",
        summary: "İşlem AML Analizi",
        description: "İşlemi alındığı anda analiz eder. ML modeli, 25 graph özelliği, KPN kuralları ve varsa SHAP açıklamasını döner.",
        tags: ["core", "ml", "shap"],
        tryable: true,
        request: {
          sender_iban: "TR330006200519786457841326",
          receiver_iban: "TR820001700489064145470056",
          amount: 49500,
          channel: "EFT",
          timestamp: new Date().toISOString(),
        },
        response: {
          transaction_id: "c766...",
          risk_score: 0.9926,
          risk_label: "CRITICAL",
          kpn_codes: ["KPN-999", "KPN-104", "KPN-101"],
          severity: "CRITICAL",
          explanation: "Risk skoru: 0.993. fan_out_score=+4.664...",
          shap_values: { fan_out_score: 4.664, fan_in_score: 2.362 },
          alert_created: true,
          alert_id: "c21a...",
        },
      },
      {
        method: "GET", path: "/api/v1/transactions/?size=20",
        summary: "İşlem Listesi",
        description: "Sayfalanmış işlem listesi. sender_iban, receiver_iban, account_iban, min_risk ve tarih filtreleri desteklenir.",
        response: { items: [{ id: "...", risk_score: 0.94, severity: "CRITICAL" }], total: 1247, page: 1, size: 20 },
      },
    ],
  },
  {
    group: "Alert Yönetimi",
    color: "text-warning",
    items: [
      {
        method: "GET", path: "/api/v1/alerts/?status=OPEN&severity=CRITICAL",
        summary: "Alert Listesi",
        description: "Durum, şiddet, KPN kodu ve tarih aralığına göre filtreler. Kanban görünümü için kullanılır.",
        response: { items: [{ id: "...", kpn_code: "KPN-104", severity: "CRITICAL", status: "OPEN" }], total: 1, page: 1, size: 20 },
      },
      {
        method: "GET", path: "/api/v1/alerts/stats",
        summary: "Alert İstatistikleri",
        description: "Dashboard'un üst metrik kartları için özet sayılar.",
        response: { total: 1, open: 1, investigating: 0, escalated: 0, closed: 0, false_positive: 0, by_severity: { CRITICAL: 1 }, by_kpn: { "KPN-104": 1 } },
      },
      {
        method: "PATCH", path: "/api/v1/alerts/{id}/status",
        summary: "Alert Durumu Güncelle",
        description: "Analist kararını kaydeder: INVESTIGATING → ESCALATED → CLOSED | FALSE_POSITIVE",
        request: { status: "INVESTIGATING", analyst_note: "Hesap sahibi ile irtibat kuruldu." },
        response: { id: "...", status: "INVESTIGATING", analyst_note: "Hesap sahibi ile irtibat kuruldu." },
      },
    ],
  },
  {
    group: "Hesap Profili",
    color: "text-safe",
    items: [
      {
        method: "GET", path: "/api/v1/accounts/{iban}/profile",
        summary: "Hesap Profili",
        description: "Hesabın risk geçmişi, baseline profili, alert sayıları ve işlem özeti.",
        response: { iban: "TR33...", risk_score: 0.89, is_flagged: true, total_alerts: 4, risk_history: [] },
      },
      {
        method: "GET", path: "/api/v1/accounts/{iban}/graph?radius=2",
        summary: "Network Grafiği",
        description: "Hesap çevresindeki işlem ağını D3.js formatında döner. radius=1..3 ile derinlik ayarlanır.",
        response: { nodes: [{ id: "TR33...", pagerank: 0.18, risk_score: 0.89, type: "station" }], links: [] },
      },
      {
        method: "POST", path: "/api/v1/accounts/{iban}/cases",
        summary: "Case Aç",
        description: "Hesap için resmi soruşturma case'i oluşturur. MASAK bildirimi bu case'e bağlanır.",
        request: { summary: "Smurfing şüphesi — analist incelemesi.", analyst_id: "analyst_01" },
        response: { id: "case-...", status: "OPEN", created_at: "2026-..." },
      },
    ],
  },
  {
    group: "Analitik",
    color: "text-purple-400",
    items: [
      {
        method: "GET", path: "/api/v1/analytics/dashboard",
        summary: "Dashboard İstatistikleri",
        description: "Ana dashboard için 24 saatlik özet: işlem sayısı, risk dağılımı, top KPN kodları.",
        response: { total_transactions_24h: 0, avg_risk_score: 0, alerts_open: 0, risk_distribution: { low: 0, medium: 0, high: 0, critical: 0 } },
      },
      {
        method: "GET", path: "/api/v1/analytics/shadow-comparison",
        summary: "Shadow Mode Karşılaştırması",
        description: "KAPAN ile legacy kural sistemini yan yana karşılaştırır. Satın alma kararı için kanıt.",
        response: { kapan_precision: 0.936, legacy_precision: 0.652, kapan_false_positives: 3, legacy_false_positives: 31 },
      },
    ],
  },
  {
    group: "Simülasyon",
    color: "text-orange-400",
    items: [
      {
        method: "POST", path: "/api/v1/simulation/run",
        summary: "İşlem Simülasyonu",
        description: "Demo için gerçekçi işlem akışı üretir. n_transactions: 10-10000, scenario: mixed|smurfing|star|station",
        tryable: true,
        request: { n_transactions: 100, fraud_ratio: 0.1, scenario: "smurfing" },
        response: { transactions_created: 100, alerts_created: 8, flagged_accounts: 3, avg_risk_score: 0.31, duration_seconds: 1.2 },
      },
      {
        method: "POST", path: "/api/v1/simulation/demo",
        summary: "Jüri Demo Senaryosu",
        description: "8 adımlı dolandırıcılık tespiti senaryosunu başlatır. İlerleme ws://localhost:8000/ws/demo'dan izlenir.",
        response: { status: "started", message: "Demo başlatıldı — WebSocket'i dinleyin" },
      },
    ],
  },
];

const METHOD_COLOR: Record<string, string> = {
  GET:   "bg-safe/15 text-safe border-safe/30",
  POST:  "bg-brand/15 text-brand border-brand/30",
  PATCH: "bg-warning/15 text-warning border-warning/30",
};

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
      className="p-1.5 rounded text-slate-500 hover:text-slate-300 hover:bg-slate-700 transition-colors"
    >
      {copied ? <Check size={12} className="text-safe" /> : <Copy size={12} />}
    </button>
  );
}

function EndpointRow({ ep }: { ep: Endpoint }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const curl = `curl -X ${ep.method} "${BASE}${ep.path.replace(/\{[^}]+\}/, "TR330006200519786457841326")}" \\
  -H "Content-Type: application/json"${ep.request ? ` \\\n  -d '${JSON.stringify(ep.request, null, 2)}'` : ""}`;

  const tryIt = async () => {
    setLoading(true);
    setResult(null);
    try {
      const url = ep.path.replace(/\{[^}]+\}/, "TR330006200519786457841326").replace(/\?.*/, "");
      const res = await fetch(`${BASE}${url}`, {
        method: ep.method,
        headers: { "Content-Type": "application/json" },
        body: ep.request ? JSON.stringify(ep.request) : undefined,
      });
      const data = await res.json();
      setResult(JSON.stringify(data, null, 2));
    } catch (e: unknown) {
      setResult(`Hata: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="border border-slate-800 rounded-xl overflow-hidden">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-slate-800/50 transition-colors"
      >
        <span className={`text-xs font-bold border rounded px-2 py-0.5 font-mono shrink-0 ${METHOD_COLOR[ep.method]}`}>
          {ep.method}
        </span>
        <span className="font-mono text-sm text-slate-300 flex-1 text-left truncate">{ep.path}</span>
        <span className="text-xs text-slate-500 hidden md:block">{ep.summary}</span>
        {open ? <ChevronDown size={14} className="text-slate-500 shrink-0" /> : <ChevronRight size={14} className="text-slate-500 shrink-0" />}
      </button>

      {open && (
        <div className="border-t border-slate-800 bg-slate-900/50 p-4 space-y-4 animate-fade-in">
          <div className="flex flex-wrap gap-2 items-center">
            <p className="text-sm text-slate-300 flex-1">{ep.description}</p>
            {ep.tags?.map((t) => <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>)}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {/* Request */}
            {ep.request && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Request Body</p>
                  <CopyButton text={JSON.stringify(ep.request, null, 2)} />
                </div>
                <pre className="text-xs text-slate-300 bg-slate-950 rounded-lg p-3 overflow-auto max-h-48 border border-slate-800">
                  {JSON.stringify(ep.request, null, 2)}
                </pre>
              </div>
            )}

            {/* Response */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">
                  {result ? "Gerçek Yanıt" : "Örnek Yanıt"}
                </p>
                <CopyButton text={result ?? JSON.stringify(ep.response, null, 2)} />
              </div>
              <pre className={`text-xs rounded-lg p-3 overflow-auto max-h-48 border ${result ? "text-safe bg-safe/5 border-safe/20" : "text-slate-300 bg-slate-950 border-slate-800"}`}>
                {result ?? JSON.stringify(ep.response, null, 2)}
              </pre>
            </div>
          </div>

          {/* cURL */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">cURL</p>
              <CopyButton text={curl} />
            </div>
            <pre className="text-xs text-brand bg-slate-950 rounded-lg p-3 overflow-auto border border-slate-800 whitespace-pre-wrap">
              {curl}
            </pre>
          </div>

          {/* Try button */}
          {ep.tryable && (
            <Button
              variant="primary"
              size="sm"
              onClick={tryIt}
              disabled={loading}
              className="w-full"
            >
              <Play size={14} />
              {loading ? "Çağırılıyor…" : "API'yı Dene — Gerçek İstek Gönder"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function ApiDocs() {
  // Eşik sabit yazılmıyor: canlı alarm kapısının kullandığı değer API'den okunuyor.
  const { data: metrics } = useQuery({
    queryKey: ["model-metrics"],
    queryFn: () => api.getModelMetrics(),
    retry: false,
  });
  const threshold = metrics ? metrics.model_threshold.toFixed(2) : null;
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set(["İşlem Analizi"]));

  const toggle = (g: string) => setOpenGroups((s) => {
    const n = new Set(s);
    n.has(g) ? n.delete(g) : n.add(g);
    return n;
  });

  return (
    <div className="p-6 space-y-6 animate-fade-in max-w-5xl">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-100">API Dokümantasyonu</h1>
          <p className="text-xs text-slate-500 mt-1">
            KAPAN REST API — <span className="font-mono text-brand">http://localhost:8000</span>
            {" "}· Swagger: <a href={`${BASE}/docs`} target="_blank" rel="noreferrer" className="underline hover:text-brand">
              {BASE}/docs <ExternalLink size={10} className="inline" />
            </a>
          </p>
        </div>
        <div className="flex gap-2">
          <Badge variant="success">v1.0.0</Badge>
          <Badge variant="neutral">Geliştirici ekranı · sentetik örnekler</Badge>
          <Badge variant="info">REST + WebSocket</Badge>
        </div>
      </div>

      {/* Integration guide */}
      <Card>
        <CardHeader><CardTitle>Banka Entegrasyon Kılavuzu</CardTitle></CardHeader>
        <CardContent>
          <div className="grid md:grid-cols-3 gap-4 text-sm">
            {[
              { step: "1", title: "İşlem Gönder", code: "POST /api/v1/transactions/analyze", desc: "Her işlemi gerçek zamanlı analiz için gönderin." },
              { step: "2", title: "Risk Skoru Al", code: "risk_score: 0-1, severity: LOW..CRITICAL", desc: `Skor ${threshold ?? "üretim eşiğini"}${threshold ? " eşiğini" : ""} aşıp en az bir KPN kuralı tetiklendiğinde alert oluşur ve analist paneline düşer. İzleme listesi eşleşmesi (KPN-110) skordan bağımsız KRİTİK alert açar.` },
              { step: "3", title: "Demo Kanalı (WebSocket)", code: "ws://host:8000/ws/demo", desc: "Yalnızca jüri demosunun adımlarını yayınlar; üretimde (ENVIRONMENT=production) kapalıdır. Banka entegrasyonu için gerçek zamanlı olay akışı sağlamaz — alert'ler REST ile (GET /api/v1/alerts) okunur." },
            ].map(({ step, title, code, desc }) => (
              <div key={step} className="rounded-xl bg-slate-800 p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-brand text-white text-xs font-bold flex items-center justify-center shrink-0">{step}</span>
                  <span className="font-semibold text-slate-200">{title}</span>
                </div>
                <code className="text-xs text-brand block">{code}</code>
                <p className="text-xs text-slate-400">{desc}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Endpoints */}
      {ENDPOINTS.map(({ group, color, items }) => (
        <div key={group}>
          <button
            onClick={() => toggle(group)}
            className="flex items-center gap-2 mb-3 w-full text-left group"
          >
            {openGroups.has(group) ? <ChevronDown size={16} className="text-slate-500" /> : <ChevronRight size={16} className="text-slate-500" />}
            <h2 className={`text-sm font-bold ${color}`}>{group}</h2>
            <Badge variant="outline" className="text-[10px]">{items.length} endpoint</Badge>
          </button>
          {openGroups.has(group) && (
            <div className="space-y-2 pl-5">
              {items.map((ep) => <EndpointRow key={ep.path + ep.method} ep={ep} />)}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
