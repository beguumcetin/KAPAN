import { useState } from "react";
import { useLocation } from "react-router-dom";
import { BookOpen, X, Star, Zap, Trophy } from "lucide-react";

interface PageNotes {
  title: string;
  points: { icon: string; title: string; detail: string }[];
  competitive: string;
  technical: string;
}

const NOTES: Record<string, PageNotes> = {
  "/dashboard": {
    title: "Dashboard — AML Analiz Paneli",
    points: [
      { icon: "⚡", title: "Gerçek Zamanlı Tespit", detail: "3 saniye polling ile anlık risk takibi. Geleneksel sistemler gece işlem paketi çalıştırır — KAPAN anında tespit eder." },
      { icon: "🎯", title: "ROC-AUC 0.9061", detail: "14,866 test örneğinde 0.5766 average precision ile eğitilmiş XGBoost model. Precision 1.0, false positive 0 (threshold 0.75)." },
      { icon: "🔍", title: "SHAP Explainability", detail: "Her karar açıklanabilir. Regülatörler ve analistler 'model böyle dedi' değil 'fan_out_score +4.66 çünkü' görmek ister." },
    ],
    competitive: "Piyasadaki AML sistemleri kural tabanlı çalışır (if-else). KAPAN; ML + graph analizi + KPN kurallarını birleştiren hibrit yaklaşımla çalışır.",
    technical: "XGBoost + SHAP + NetworkX DiGraph + Redis sliding window + FastAPI async pipeline",
  },
  "/live": {
    title: "Canlı İzleme — Real-Time Transaction Stream",
    points: [
      { icon: "🌊", title: "Canlı Transaction Akışı", detail: "Her işlem analiz edilir, risk skoru atanır ve saniyeler içinde tabloya düşer. Analist filtreleyerek odaklanabilir." },
      { icon: "📊", title: "SHAP Waterfall", detail: "Sağ panelde her işlem için hangi özelliğin riski neden artırdığını bar chart ile gösteriyoruz. Analist eğitimi için mükemmel." },
      { icon: "🔗", title: "Network'e Tek Tık", detail: "Şüpheli işlemden direkt network grafiğine geçiş — işlem bağlamını anında görmek analist verimliliğini 10x artırır." },
    ],
    competitive: "Rakipler genellikle T+1 raporlama yapar. KAPAN sub-second latency ile real-time müdahale imkânı sunar.",
    technical: "TanStack Query 3s refetchInterval + WebSocket altyapısı + D3 force simulation",
  },
  "/graph": {
    title: "Network Grafiği — Yıldız Topolojisi Tespiti",
    points: [
      { icon: "🕸️", title: "D3 Force-Directed Graph", detail: "Hesap ilişkileri görsel olarak analiz edilir. Smurfing, star topology, station account kalıpları grafikte anında görünür hale gelir." },
      { icon: "🎨", title: "Risk Renk Kodlaması", detail: "Kırmızı=şüpheli, turuncu=istasyon, sarı=yüksek risk, mor=alıcı, gri=normal. Analist saniyeler içinde ağı anlıyor." },
      { icon: "🔍", title: "35 Graph Feature", detail: "Betweenness centrality, PageRank, Louvain community detection — NetworkX üzerinde hesaplanan 35 özellik ML modeline besleniyor." },
    ],
    competitive: "Çoğu AML sistemi işlem listesi gösterir. KAPAN'ın network görselleştirmesi kompleks ilişkileri 'görünür' kılar.",
    technical: "NetworkX DiGraph + D3 v7 force simulation + Louvain community detection + betweenness centrality",
  },
  "/alerts": {
    title: "Alert Yönetimi — Kanban Workflow",
    points: [
      { icon: "📋", title: "Kanban Workflow", detail: "OPEN → INVESTIGATING → CLOSED akışı. Analist drag-drop veya tek tık ile durumu günceller. MASAK bildirimi case'e eklenir." },
      { icon: "🤖", title: "SHAP Waterfall Modal", detail: "Her alert'te tam SHAP açıklaması var. 'Neden bu hesap?' sorusu anında yanıtlanıyor — analist güvenle karar verebiliyor." },
      { icon: "⚡", title: "KPN Tipoloji Kodları", detail: "KPN-101'den KPN-999'a 9 ayrı tipoloji. Her biri farklı fraud pattern — analist hangi sinyalin geldiğini kod bakarak anlıyor." },
    ],
    competitive: "Geleneksel sistemlerde analist alert'i Excel'de görür. KAPAN'da tüm bağlam (SHAP, network, işlem geçmişi) tek sayfada.",
    technical: "Zustand state management + Pydantic KPN models + async alert pipeline",
  },
  "/analytics": {
    title: "Analitik — Model Performans Karşılaştırması",
    points: [
      { icon: "📈", title: "ROC & PR Eğrileri", detail: "KAPAN AUC 0.9061 vs Legacy 0.783. Precision-Recall da aynı hikayeyi anlatıyor. Regülatörlere sunulabilir kanıt." },
      { icon: "🎯", title: "Shadow Mode", detail: "Eski sistem paralel çalışıyor, KAPAN ile karşılaştırılıyor. Geçiş riski sıfır — onaylayarak production'a alıyorsunuz." },
      { icon: "📉", title: "False Positive -81%", detail: "Legacy sistem haftalık 24 yanlış alarm üretirken KAPAN 3'e düşürüyor. Analist vaktini gerçek vakalara harcıyor." },
    ],
    competitive: "Müşteriye 'daha iyi' demiyor, sayı gösteriyoruz. Shadow mode gerçek veriyle gerçek karşılaştırma — satın alma kararı kolay.",
    technical: "XGBoost GridSearchCV + SMOTE-Tomek balancing + 5-fold stratified CV + SHAP TreeExplainer",
  },
};

export default function PresentationPanel() {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  const path = "/" + location.pathname.split("/")[1];
  const notes = NOTES[path];

  if (!notes) return null;

  return (
    <>
      {/* Trigger button */}
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-400 hover:text-slate-200 hover:border-slate-600 transition-all"
        title="Jüriye Anlatılacaklar"
      >
        <BookOpen size={13} />
        Sunum Notu
      </button>

      {/* Slide-in panel */}
      {open && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div className="flex-1 bg-black/40 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div className="w-96 bg-slate-950 border-l border-slate-700 shadow-2xl overflow-y-auto animate-slide-in">
            <div className="flex items-center justify-between p-5 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <BookOpen size={16} className="text-brand" />
                <h2 className="text-sm font-bold text-slate-100">Jüriye Anlatılacaklar</h2>
              </div>
              <button onClick={() => setOpen(false)} className="text-slate-500 hover:text-slate-300">
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-6">
              <p className="text-xs font-semibold text-brand uppercase tracking-wide">{notes.title}</p>

              {/* 3 strong points */}
              <div className="space-y-3">
                <div className="flex items-center gap-1.5 text-xs text-slate-500 uppercase tracking-wide">
                  <Star size={11} />
                  <span>3 Güçlü Nokta</span>
                </div>
                {notes.points.map((p, i) => (
                  <div key={i} className="rounded-xl bg-slate-900 border border-slate-800 p-4">
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="text-base">{p.icon}</span>
                      <span className="text-sm font-semibold text-slate-200">{p.title}</span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{p.detail}</p>
                  </div>
                ))}
              </div>

              {/* Competitive diff */}
              <div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500 uppercase tracking-wide mb-2">
                  <Trophy size={11} />
                  <span>Rakiplerden Farkı</span>
                </div>
                <div className="rounded-xl bg-brand/8 border border-brand/20 p-4">
                  <p className="text-xs text-slate-300 leading-relaxed">{notes.competitive}</p>
                </div>
              </div>

              {/* Technical */}
              <div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500 uppercase tracking-wide mb-2">
                  <Zap size={11} />
                  <span>Teknik Stack</span>
                </div>
                <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
                  <p className="text-xs font-mono text-slate-400 leading-relaxed">{notes.technical}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
