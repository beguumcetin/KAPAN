import { useState, useEffect, useRef, useCallback } from "react";
import {
  Shield, CheckCircle, AlertTriangle, Moon,
  ArrowRightLeft, Zap, BellRing, XCircle, Play, X,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface DemoStep {
  step: number;
  total_steps: number;
  title: string;
  description: string;
  type: "setup" | "warning" | "alert" | "critical" | "detection" | "alert_created" | "closed" | "complete";
  icon?: string;
  kpn?: string;
  risk_score?: number;
  elapsed_ms?: number;
  data?: Record<string, unknown>;
}

const STEP_ICONS: Record<string, React.ElementType> = {
  "user-check":       CheckCircle,
  "alert-triangle":   AlertTriangle,
  "zap":              Zap,
  "moon":             Moon,
  "arrow-right-left": ArrowRightLeft,
  "shield-alert":     Shield,
  "bell-ring":        BellRing,
  "check-circle":     CheckCircle,
  "x-circle":         XCircle,
};

const TYPE_STYLES: Record<string, { border: string; bg: string; icon: string; dot: string }> = {
  setup:         { border: "border-brand/40",      bg: "bg-slate-800", icon: "text-brand",      dot: "bg-brand"      },
  warning:       { border: "border-warning/40",    bg: "bg-slate-800", icon: "text-warning",    dot: "bg-warning"    },
  alert:         { border: "border-warning/60",    bg: "bg-slate-800", icon: "text-warning",    dot: "bg-warning"    },
  critical:      { border: "border-danger/50",     bg: "bg-slate-800", icon: "text-danger",     dot: "bg-danger"     },
  detection:     { border: "border-danger/70",     bg: "bg-slate-800", icon: "text-danger",     dot: "bg-danger"     },
  alert_created: { border: "border-orange-500/50", bg: "bg-slate-800", icon: "text-orange-400", dot: "bg-orange-500" },
  closed:        { border: "border-safe/40",       bg: "bg-slate-800", icon: "text-safe",       dot: "bg-safe"       },
  complete:      { border: "border-safe/50",       bg: "bg-slate-800", icon: "text-safe",       dot: "bg-safe"       },
};

const FALLBACK_STYLE = { border: "border-slate-700", bg: "bg-slate-800", icon: "text-slate-400", dot: "bg-slate-400" };

const LOCAL_STEPS: DemoStep[] = [
  { step: 1, total_steps: 8, type: "setup",         icon: "user-check",       title: "Normal Hesap Geçmişi",             description: "Ahmet Yılmaz — 3 aylık temiz geçmiş yüklendi. 42 işlem, ortalama 2.100 TL.",                   elapsed_ms: 0     },
  { step: 2, total_steps: 8, type: "warning",       icon: "alert-triangle",   title: "Dolandırıcı Ağı Kuruluyor",        description: "8 farklı hesap aynı gün küçük transferler başlatıyor. Her biri 9.000–9.900 TL.",                  elapsed_ms: 120   },
  { step: 3, total_steps: 8, type: "alert",         icon: "zap",              title: "KPN-104 Smurfing Tespiti",         description: "8 hesaptan 12 dakikada 76.000 TL. 50k eşiğinin altında bölünmüş.", kpn: "KPN-104", risk_score: 0.89, elapsed_ms: 420  },
  { step: 4, total_steps: 8, type: "critical",      icon: "moon",             title: "Gece 03:12 — Büyük Transfer",      description: "Offshore hesaptan 142.500 TL gece 03:12'de geldi. KPN-101 tetiklendi.", kpn: "KPN-101", risk_score: 0.96, elapsed_ms: 890  },
  { step: 5, total_steps: 8, type: "critical",      icon: "arrow-right-left", title: "KPN-103 İstasyon — 12dk'da Çıkış", description: "142.500 TL, 12 dakika sonra yabancı alıcıya EFT. Giriş/çıkış dengesi %4.", kpn: "KPN-103", risk_score: 0.97, elapsed_ms: 1200 },
  { step: 6, total_steps: 8, type: "detection",     icon: "shield-alert",     title: "KAPAN Tespiti — 0.3 Saniye",       description: "KPN-101 + KPN-103 + KPN-104 + KPN-999 eş zamanlı. Risk: 0.993 — KRİTİK.", kpn: "KPN-999", risk_score: 0.993, elapsed_ms: 312 },
  { step: 7, total_steps: 8, type: "alert_created", icon: "bell-ring",        title: "HIGH PRIORITY Alert Oluşturuldu",  description: "8→1→1 yıldız topolojisi tespit edildi (KPN-102). Analist dashboard'a iletildi.",               elapsed_ms: 1850  },
  { step: 8, total_steps: 8, type: "closed",        icon: "check-circle",     title: "Analist Kararı — MASAK'a Bildir",  description: "Analist onayı: Şüpheli — MASAK'a bildirim yapıldı. Case kapatıldı.",                           elapsed_ms: 47000 },
];

function StepCard({ step, active }: { step: DemoStep; active: boolean }) {
  const s = TYPE_STYLES[step.type] ?? FALLBACK_STYLE;
  const Icon = STEP_ICONS[step.icon ?? "zap"] ?? Zap;

  return (
    <div className={cn(
      "rounded-xl border p-4 transition-all duration-500",
      active ? `${s.border} ${s.bg}` : "border-slate-800 bg-slate-900/50 opacity-50",
    )}>
      <div className="flex items-start gap-3">
        <div className="mt-0.5 p-2 rounded-lg bg-slate-900">
          <Icon size={18} className={active ? s.icon : "text-slate-600"} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs text-slate-500">Adım {step.step}/{step.total_steps}</span>
            {step.kpn && (
              <span className="text-xs font-mono text-brand bg-brand/15 rounded px-1.5 py-0.5">{step.kpn}</span>
            )}
            {typeof step.risk_score === "number" && (
              <span className={cn("text-xs font-bold", step.risk_score > 0.85 ? "text-danger" : "text-warning")}>
                Risk: {Math.round(step.risk_score * 100)}
              </span>
            )}
          </div>
          <p className="text-sm font-semibold text-slate-100">{step.title}</p>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">{step.description}</p>
          {typeof step.elapsed_ms === "number" && active && (
            <p className="text-[10px] text-slate-600 mt-1">+{step.elapsed_ms}ms</p>
          )}
        </div>
        {active && <span className={cn("mt-1.5 w-2 h-2 rounded-full shrink-0 animate-pulse", s.dot)} />}
      </div>
    </div>
  );
}

interface DemoModalProps {
  onClose: () => void;
}

export default function DemoModal({ onClose }: DemoModalProps) {
  const [phase, setPhase]           = useState<"intro" | "running" | "done">("intro");
  const [steps, setSteps]           = useState<DemoStep[]>([]);
  const [activeStep, setActiveStep] = useState(0);
  const [detectionMs, setDetectionMs] = useState<number | null>(null);

  const wsRef      = useRef<WebSocket | null>(null);
  const scrollRef  = useRef<HTMLDivElement>(null);
  const startedRef = useRef(false);
  const timerIds   = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Cleanup on unmount — setState ÇAĞIRMIYORUZ (StrictMode crash'ini önler)
  useEffect(() => {
    return () => {
      console.log("[DemoModal] unmount — WS ve timer'lar temizleniyor");
      wsRef.current?.close();
      timerIds.current.forEach(clearTimeout);
    };
  }, []);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, []);

  const addStep = useCallback((step: DemoStep) => {
    console.log(`[DemoModal] addStep step=${step.step} type=${step.type}`);
    if (step.type === "complete") {
      const dms = typeof step.data?.detection_ms === "number" ? (step.data.detection_ms as number) : null;
      if (dms) setDetectionMs(dms);
      setPhase("done");
      return;
    }
    setSteps((prev) => {
      const exists = prev.find((s) => s.step === step.step);
      return exists ? prev.map((s) => (s.step === step.step ? step : s)) : [...prev, step];
    });
    setActiveStep(step.step);
    if (step.type === "detection") {
      const dms =
        typeof step.data?.detection_ms === "number"
          ? (step.data.detection_ms as number)
          : (step.elapsed_ms ?? 312);
      setDetectionMs(dms);
    }
    const id = setTimeout(scrollToBottom, 120);
    timerIds.current.push(id);
  }, [scrollToBottom]);

  const runLocalSimulation = useCallback(() => {
    if (startedRef.current) {
      console.log("[DemoModal] runLocalSimulation: guard — zaten başladı");
      return;
    }
    startedRef.current = true;
    console.log("[DemoModal] runLocalSimulation başlatıldı");
    LOCAL_STEPS.forEach((step, i) => {
      const id = setTimeout(() => {
        addStep(step);
        if (i === LOCAL_STEPS.length - 1) {
          setDetectionMs((prev) => prev ?? 312);
          setPhase("done");
        }
      }, (i + 1) * 1800);
      timerIds.current.push(id);
    });
  }, [addStep]);

  const startDemo = useCallback(async () => {
    console.log("[DemoModal] startDemo başladı");
    setPhase("running");
    setSteps([]);
    setActiveStep(0);
    setDetectionMs(null);
    startedRef.current = false;

    const wsUrl = `ws://${window.location.hostname}:8000/ws/demo`;
    console.log("[DemoModal] WS bağlanıyor:", wsUrl);

    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log("[DemoModal] WS onopen");
        startedRef.current = true;
      };

      ws.onmessage = (event) => {
        try {
          const step: DemoStep = JSON.parse(event.data as string);
          console.log("[DemoModal] WS mesaj:", step.step, step.type);
          addStep(step);
          if (step.type === "complete") ws.close();
        } catch (err) {
          console.error("[DemoModal] WS mesaj parse hatası:", err);
        }
      };

      ws.onerror = (ev) => {
        console.error("[DemoModal] WS onerror:", ev);
        runLocalSimulation();
      };

      ws.onclose = (ev) => {
        console.log("[DemoModal] WS onclose wasClean=", ev.wasClean, "code=", ev.code);
        if (!ev.wasClean) runLocalSimulation();
      };
    } catch (err) {
      console.error("[DemoModal] WS constructor hatası:", err);
      runLocalSimulation();
    }

    try {
      const res = await fetch("/api/v1/simulation/demo", { method: "POST" });
      console.log("[DemoModal] fetch status:", res.status);
    } catch (err) {
      console.error("[DemoModal] fetch hatası:", err);
      runLocalSimulation();
    }
  }, [addStep, runLocalSimulation]);

  const handleReplay = useCallback(() => {
    timerIds.current.forEach(clearTimeout);
    timerIds.current = [];
    wsRef.current?.close();
    wsRef.current = null;
    startedRef.current = false;
    setPhase("intro");
    setSteps([]);
    setActiveStep(0);
    setDetectionMs(null);
  }, []);

  const progress = Math.min((activeStep / LOCAL_STEPS.length) * 100, 100);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl bg-slate-950 border border-slate-700 rounded-2xl shadow-2xl flex flex-col max-h-[90vh]">

        {/* Başlık */}
        <div className="flex items-center gap-3 px-6 py-4 border-b border-slate-800 shrink-0">
          <div className="p-2 rounded-lg bg-brand/15 border border-brand/30">
            <Shield size={20} className="text-brand" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-100">KAPAN Demo Senaryosu</h2>
            <p className="text-xs text-slate-500">Bir Dolandırıcılık Ağının Gerçek Zamanlı Tespiti</p>
          </div>
          <button onClick={onClose} className="ml-auto text-slate-500 hover:text-slate-300 transition-colors p-1">
            <X size={18} />
          </button>
        </div>

        {/* İçerik */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 space-y-3 min-h-0">

          {phase === "intro" && (
            <div className="text-center space-y-6 py-8">
              <div className="text-5xl">🕵️</div>
              <div>
                <h3 className="text-lg font-bold text-slate-100 mb-2">8 Adımda Dolandırıcılık Tespiti</h3>
                <p className="text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
                  Gerçek bir AML senaryosu: smurfing, gece transferi ve istasyon hesap
                  kalıplarının KAPAN tarafından tespiti.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-3 text-sm">
                {[
                  { label: "KPN Kuralları", value: "4 Tetiklenecek" },
                  { label: "Hesap Sayısı",  value: "11 Hesap"       },
                  { label: "Tespit Süresi", value: "0.3 Saniye"     },
                ].map(({ label, value }) => (
                  <div key={label} className="rounded-xl bg-slate-900 border border-slate-800 p-3">
                    <p className="text-slate-500 text-xs">{label}</p>
                    <p className="text-slate-100 font-semibold mt-0.5">{value}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {steps.map((step) => (
            <StepCard key={step.step} step={step} active={step.step === activeStep} />
          ))}

          {phase === "done" && (
            <div className="rounded-xl border border-safe/40 bg-slate-800 p-5 text-center space-y-2 mt-3">
              <CheckCircle size={32} className="text-safe mx-auto" />
              <p className="text-base font-bold text-safe">Tespit Tamamlandı</p>
              {detectionMs !== null && detectionMs > 0 && (
                <p className="text-3xl font-black text-slate-100">{(detectionMs / 1000).toFixed(2)}s</p>
              )}
              <p className="text-xs text-slate-500">ML modeli + KPN kuralları + Graph analizi birlikte</p>
            </div>
          )}
        </div>

        {/* Alt bar */}
        <div className="px-6 py-4 border-t border-slate-800 flex items-center gap-3 shrink-0">
          {phase === "intro" && (
            <button
              onClick={startDemo}
              className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-brand text-white font-semibold py-3 hover:bg-sky-400 transition-colors"
            >
              <Play size={16} />
              Demo Başlat
            </button>
          )}

          {phase === "running" && (
            <div className="flex-1 flex items-center gap-3">
              <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-brand transition-all duration-700 ease-out"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <span className="text-xs text-slate-500 tabular-nums">{activeStep}/{LOCAL_STEPS.length}</span>
            </div>
          )}

          {phase === "done" && (
            <>
              <button onClick={handleReplay} className="flex-1 rounded-xl border border-slate-700 text-slate-300 font-semibold py-2.5 hover:bg-slate-800 transition-colors text-sm">
                Tekrar Oynat
              </button>
              <button onClick={onClose} className="flex-1 rounded-xl bg-safe text-white font-semibold py-2.5 hover:bg-emerald-400 transition-colors text-sm">
                Panele Dön
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
