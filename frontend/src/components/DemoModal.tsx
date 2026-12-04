import { useState, useEffect, useRef, useCallback } from "react";
import {
  Shield, CheckCircle, AlertTriangle, Moon,
  ArrowRightLeft, Zap, BellRing, XCircle, Play, X,
  Activity, Network, ListChecks,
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
              <span className={cn(
                "text-xs font-bold rounded-full px-1.5 py-0.5",
                step.risk_score > 0.85 ? "text-danger bg-danger/10" : "text-warning bg-warning/10",
              )}>
                %{Math.round(step.risk_score * 100)} risk
              </span>
            )}
          </div>
          <p className="text-sm font-semibold text-slate-100">{step.title}</p>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">{step.description}</p>
          {typeof step.risk_score === "number" && active && (
            <div className="mt-3 h-1.5 rounded-full bg-slate-900 overflow-hidden">
              <div
                className={cn("h-full rounded-full transition-all duration-700", step.risk_score > 0.85 ? "bg-danger" : "bg-warning")}
                style={{ width: `${Math.max(4, Math.round(step.risk_score * 100))}%` }}
              />
            </div>
          )}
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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const wsRef      = useRef<WebSocket | null>(null);
  const scrollRef  = useRef<HTMLDivElement>(null);
  const startedRef = useRef(false);
  const receivedStepRef = useRef(false);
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
    receivedStepRef.current = true;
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
          : (step.elapsed_ms ?? null);
      setDetectionMs(dms);
    }
    const id = setTimeout(scrollToBottom, 120);
    timerIds.current.push(id);
  }, [scrollToBottom]);

  const showConnectionError = useCallback(() => {
    if (receivedStepRef.current) return;
    setErrorMessage("Canlı demo servisine bağlanılamadı. Uydurma sonuç gösterilmedi; backend bağlantısını kontrol edip tekrar deneyin.");
    setPhase("intro");
  }, []);

  const startDemo = useCallback(async () => {
    console.log("[DemoModal] startDemo başladı");
    setPhase("running");
    setSteps([]);
    setActiveStep(0);
    setDetectionMs(null);
    setErrorMessage(null);
    startedRef.current = false;
    receivedStepRef.current = false;

    const wsUrl = `ws://${window.location.host}/ws/demo`;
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
        showConnectionError();
      };

      ws.onclose = (ev) => {
        console.log("[DemoModal] WS onclose wasClean=", ev.wasClean, "code=", ev.code);
        if (!ev.wasClean) showConnectionError();
      };
    } catch (err) {
      console.error("[DemoModal] WS constructor hatası:", err);
      showConnectionError();
    }

    try {
      const res = await fetch("/api/v1/simulation/demo", { method: "POST" });
      console.log("[DemoModal] fetch status:", res.status);
    } catch (err) {
      console.error("[DemoModal] fetch hatası:", err);
      showConnectionError();
    }
  }, [addStep, showConnectionError]);

  const handleReplay = useCallback(() => {
    timerIds.current.forEach(clearTimeout);
    timerIds.current = [];
    wsRef.current?.close();
    wsRef.current = null;
    startedRef.current = false;
    receivedStepRef.current = false;
    setPhase("intro");
    setSteps([]);
    setActiveStep(0);
    setDetectionMs(null);
    setErrorMessage(null);
  }, []);

  const totalSteps = steps[0]?.total_steps ?? 8;
  const progress = Math.min((activeStep / totalSteps) * 100, 100);
  const currentStep = steps.find((step) => step.step === activeStep);
  const detectionStep = steps.find((step) => step.type === "detection");
  const alertStep = steps.find((step) => step.type === "alert_created");
  const detectedKpns = Array.isArray(detectionStep?.data?.kpn_codes)
    ? detectionStep.data.kpn_codes.filter((code): code is string => typeof code === "string")
    : [];
  const alertCount = typeof alertStep?.data?.alert_count === "number" ? alertStep.data.alert_count : null;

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
              <div className="mx-auto w-16 h-16 rounded-2xl bg-brand/15 border border-brand/30 flex items-center justify-center shadow-[0_0_35px_rgba(56,189,248,0.18)]">
                <Shield size={32} className="text-brand" />
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-[0.22em] text-brand mb-2">Canlı karar destek akışı</p>
                <h3 className="text-xl font-bold text-slate-100 mb-2">Bir şüpheli ağın izini sürün</h3>
                <p className="text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
                  KAPAN, aynı işlem akışında makine öğrenmesi skorunu, NetworkX ağ
                  sinyallerini ve açıklanabilir KPN kurallarını birleştirir.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-3 text-sm text-left">
                {[
                  { label: "İşlem akışı", value: "Gerçek zamanlı", icon: Activity },
                    { label: "Ağ sinyali", value: "Merkezilik + akış", icon: Network },
                    { label: "Analist çıktısı", value: "KPN gerekçesi", icon: ListChecks },
                  ].map(({ label, value, icon: Icon }) => (
                  <div key={label} className="rounded-xl bg-slate-900/80 border border-slate-800 p-3">
                    <Icon size={16} className="text-brand mb-2" />
                    <p className="text-slate-500 text-[11px]">{label}</p>
                    <p className="text-slate-100 font-semibold mt-0.5 text-xs">{value}</p>
                  </div>
                ))}
              </div>
              {errorMessage && (
                <p className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger">
                  {errorMessage}
                </p>
              )}
            </div>
          )}

          {steps.map((step) => (
            <StepCard key={step.step} step={step} active={step.step === activeStep} />
          ))}

          {phase === "running" && currentStep && (
            <div className="rounded-2xl border border-brand/30 bg-gradient-to-br from-brand/10 via-slate-900 to-slate-950 p-4 shadow-[0_0_28px_rgba(56,189,248,0.1)]">
              <div className="flex items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-2">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-brand opacity-70" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-brand" />
                  </span>
                  <span className="text-[11px] uppercase tracking-[0.18em] text-brand font-semibold">Canlı analiz</span>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">{activeStep}/{totalSteps}</span>
              </div>
              <p className="text-base font-bold text-slate-100">{currentStep.title}</p>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">{currentStep.description}</p>
              <div className="grid grid-cols-3 gap-2 mt-4">
                <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2.5">
                  <p className="text-[10px] text-slate-500 uppercase">Durum</p>
                  <p className="text-xs font-semibold text-safe mt-1">İşleniyor</p>
                </div>
                <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2.5">
                  <p className="text-[10px] text-slate-500 uppercase">KPN</p>
                  <p className="text-xs font-semibold text-brand mt-1">{currentStep.kpn ?? "—"}</p>
                </div>
                <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2.5">
                  <p className="text-[10px] text-slate-500 uppercase">Ölçüm</p>
                  <p className="text-xs font-semibold text-slate-200 mt-1">{currentStep.elapsed_ms ? `${currentStep.elapsed_ms} ms` : "…"}</p>
                </div>
              </div>
            </div>
          )}

          {phase === "done" && (
            <div className="rounded-xl border border-safe/40 bg-slate-800 p-5 text-center space-y-2 mt-3">
              <CheckCircle size={32} className="text-safe mx-auto" />
              <p className="text-base font-bold text-safe">Tespit Tamamlandı</p>
              {detectionMs !== null && detectionMs > 0 && (
                <p className="text-3xl font-black text-slate-100">{(detectionMs / 1000).toFixed(2)}s</p>
              )}
              <p className="text-xs text-slate-500">ML modeli + KPN kuralları + Graph analizi birlikte</p>
              <div className="grid grid-cols-2 gap-2 mt-4 text-left">
                <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3">
                  <p className="text-[10px] text-slate-500 uppercase">Tetiklenen KPN</p>
                  <p className="text-lg font-black text-brand mt-1">{detectedKpns.length || "—"}</p>
                  {detectedKpns.length > 0 && <p className="text-[10px] text-slate-500 mt-1">{detectedKpns.join(" · ")}</p>}
                </div>
                <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3">
                  <p className="text-[10px] text-slate-500 uppercase">Oluşturulan alert</p>
                  <p className="text-lg font-black text-danger mt-1">{alertCount ?? "—"}</p>
                  <p className="text-[10px] text-slate-500 mt-1">Analist incelemesine hazır</p>
                </div>
              </div>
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
              <div className="hidden sm:flex items-center gap-1 text-[10px] text-slate-600 uppercase tracking-wider">
                <span className="text-brand">İşlem</span><span>→</span><span className="text-brand">Ağ</span><span>→</span><span className="text-brand">KPN</span><span>→</span><span className="text-brand">Alert</span>
              </div>
              <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-brand transition-all duration-700 ease-out"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <span className="text-xs text-slate-500 tabular-nums">{activeStep}/{totalSteps}</span>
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
