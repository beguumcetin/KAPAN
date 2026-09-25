import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { AlertCircle } from "lucide-react";
import { useAlertStore, type Alert } from "@/store/alertStore";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import AlertCard from "@/components/AlertCard";
import AlertModal from "@/components/AlertModal";
import { ErrorState } from "@/components/ui/error-state";
import { alertPriority } from "@/lib/alertPriority";

/**
 * Sütunlar iş akışı durumudur, risk seviyesi değil — nötr kenarlık taşırlar.
 *
 * Şemadaki BEŞ durumun tamamı burada karşılık bulmalı: eskiden yalnızca üç
 * sütun vardı ve ESCALATED / FALSE_POSITIVE durumuna geçen alert'ler hiçbir
 * sütuna düşmediği için ekrandan kayboluyordu. Vaka dosyasındaki analist
 * kararı (TP → ESCALATED) bu durumu demoda tetikliyor.
 */
const COLUMNS: { status: Alert["status"]; label: string }[] = [
  { status: "OPEN",           label: "Açık"           },
  { status: "INVESTIGATING",  label: "İnceleniyor"    },
  { status: "ESCALATED",      label: "Eskalasyon"     },
  { status: "CLOSED",         label: "Kapatıldı"      },
  { status: "FALSE_POSITIVE", label: "Yanlış Pozitif" },
];

/**
 * Uyarı ile vaka arasında doğrudan bir bağ yok (Alert.transaction_id taşır,
 * Case.account_id). Kart açılırken hesabın açık vakası aranır, yoksa açılır.
 */
async function resolveCaseId(accountIban: string): Promise<string> {
  const existing = await api.listCases({ size: "200" });
  const match =
    existing.items.find((c) => c.account_iban === accountIban && c.status !== "CLOSED") ??
    existing.items.find((c) => c.account_iban === accountIban);
  if (match) return match.case_id;

  const account = await api.getAccount(accountIban);
  const created = await api.createCase(accountIban, {
    account_id: account.id,
    summary: "Uyarı panelinden açıldı",
  });
  return created.id;
}

export default function AlertsPage() {
  const { alerts, updateAlert, fetchAlerts, error, clearError } = useAlertStore();
  const [activeAlert, setActiveAlert] = useState<Alert | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const navigate = useNavigate();

  const openCase = async (alert: Alert) => {
    if (!alert.account_iban) {
      setOpenError("Uyarıda hesap bilgisi yok, vaka açılamıyor.");
      return;
    }
    setOpening(alert.id);
    setOpenError(null);
    try {
      navigate(`/cases/${await resolveCaseId(alert.account_iban)}`);
    } catch (err) {
      setOpenError(err instanceof Error ? err.message : String(err));
    } finally {
      setOpening(null);
    }
  };

  // Store artik demo verisiyle baslamiyor — listeyi API'den cek.
  useEffect(() => {
    void fetchAlerts({ size: "50" });
  }, [fetchAlerts]);

  const byStatus = (status: Alert["status"]) =>
    alerts
      .filter((a) => a.status === status)
      .sort((a, b) => alertPriority(b).score - alertPriority(a).score);

  const highestPriority = [...alerts]
    .filter((a) => a.status === "OPEN" || a.status === "INVESTIGATING")
    .sort((a, b) => alertPriority(b).score - alertPriority(a).score)[0];

  const moveAlert = (id: string, newStatus: Alert["status"]) => {
    updateAlert(id, { status: newStatus });
  };

  return (
    <div className="p-6 space-y-6 animate-fade-in">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold text-fg">Alert Yönetimi</h1>
        <Badge variant="danger">{alerts.filter((a) => a.status === "OPEN").length} Açık</Badge>
        <Badge variant="warning">{alerts.filter((a) => a.status === "INVESTIGATING").length} İnceleniyor</Badge>
        <Badge variant="outline">{alerts.length} toplam</Badge>
      </div>
      <p className="-mt-3 text-xs text-fg-subtle">
        Alarm kartları kanıta göre önceliklendirilir; durum değişimi analist iş akışını ve denetim izini günceller.
      </p>

      {highestPriority && (
        <div className="rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-fg-muted">
          <span className="font-semibold text-warning">Önce incele:</span>{" "}
          <span className="font-mono text-fg">{highestPriority.kpn_code}</span> · Öncelik {alertPriority(highestPriority).score}/100
          <span className="text-fg-subtle"> — {alertPriority(highestPriority).reasons.join(", ")}</span>
        </div>
      )}

      {(openError || opening) && (
        <div className="flex items-center gap-3 rounded-lg border border-edge bg-surface-1 px-4 py-2 text-xs text-fg-muted">
          {opening ? "Vaka dosyası açılıyor…" : `Vaka açılamadı: ${openError}`}
        </div>
      )}

      {error && alerts.length === 0 ? (
        <ErrorState
          title="Alert verisi yüklenemedi"
          detail={error}
          onRetry={() => void fetchAlerts({ size: "50" })}
        />
      ) : (
      <>
      {error && (
        <div className="flex items-center gap-3 rounded-lg border border-danger/30 bg-danger/5 px-4 py-2 text-xs text-danger">
          <AlertCircle size={13} className="shrink-0" />
          <span className="font-mono">{error}</span>
          <button onClick={clearError} className="ml-auto text-danger/70 hover:text-danger">
            Kapat
          </button>
        </div>
      )}

      {/* Kanban */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5" style={{ minHeight: "calc(100vh - 180px)" }}>
        {COLUMNS.map(({ status, label }) => {
          const col = byStatus(status);
          return (
            <div key={status} className="flex flex-col rounded-xl border border-edge bg-surface-1/50">
              <div className="flex items-center justify-between border-b border-edge px-4 py-3">
                <h2 className="text-sm font-semibold text-fg">{label}</h2>
                <Badge variant="outline">{col.length}</Badge>
              </div>
              <div className="flex-1 p-3 space-y-3 overflow-y-auto">
                {col.map((alert) => (
                  <AlertCard
                    key={alert.id}
                    alert={alert}
                    onOpen={() => void openCase(alert)}
                    moveTargets={COLUMNS.filter((c) => c.status !== status)}
                    onMove={(next) => moveAlert(alert.id, next)}
                  />
                ))}
                {col.length === 0 && (
                  <div className="flex h-32 flex-col items-center justify-center text-sm text-fg-subtle">
                    <AlertCircle size={24} className="mb-2 opacity-30" />
                    <span>Alert yok</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      </>
      )}

      {/* Detail modal */}
      <Dialog open={!!activeAlert} onOpenChange={(open) => !open && setActiveAlert(null)}>
        {activeAlert && (
          <AlertModal alert={activeAlert} onClose={() => setActiveAlert(null)} />
        )}
      </Dialog>
    </div>
  );
}
