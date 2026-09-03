import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Clock, User, Network, AlertCircle } from "lucide-react";
import { useAlertStore, type Alert } from "@/store/alertStore";
import { Card, CardContent } from "@/components/ui/card";
import { Badge, KpnBadge, SeverityBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import ShapWaterfall from "@/components/ShapWaterfall";
import { maskIban, relativeTime, riskColor } from "@/lib/utils";

const COLUMNS: { status: Alert["status"]; label: string; color: string }[] = [
  { status: "OPEN",          label: "Açık",       color: "border-danger/40"  },
  { status: "INVESTIGATING", label: "İnceleniyor", color: "border-warning/40" },
  { status: "CLOSED",        label: "Kapatıldı",  color: "border-safe/40"    },
];

const SEVERITY_BORDER: Record<string, string> = {
  CRITICAL: "border-l-danger",
  HIGH:     "border-l-warning",
  MEDIUM:   "border-l-brand",
  LOW:      "border-l-slate-600",
};

function AlertCard({ alert, onClick }: { alert: Alert; onClick: () => void }) {
  const color = riskColor(alert.risk_score ?? 0.5);
  return (
    <div
      onClick={onClick}
      className={`cursor-pointer rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3 hover:border-slate-700 transition-colors border-l-2 ${SEVERITY_BORDER[alert.severity]}`}
    >
      <div className="flex items-start justify-between gap-2">
        <KpnBadge code={alert.kpn_code} />
        <SeverityBadge severity={alert.severity} />
      </div>
      <p className="text-xs text-slate-400 line-clamp-2">{alert.kpn_description}</p>
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span className="font-mono">{maskIban(alert.account_iban ?? "TR???")}</span>
        <span className="font-bold" style={{ color }}>{Math.round((alert.risk_score ?? 0.5) * 100)}</span>
      </div>
      <div className="flex items-center gap-2 text-[10px] text-slate-600">
        <Clock size={10} />
        {relativeTime(alert.created_at)}
        {alert.assigned_to && (
          <>
            <User size={10} className="ml-1" />
            {alert.assigned_to}
          </>
        )}
      </div>
    </div>
  );
}

function AlertModal({ alert, onClose }: { alert: Alert; onClose: () => void }) {
  const { updateAlert } = useAlertStore();
  const navigate = useNavigate();
  const [note, setNote] = useState(alert.analyst_note ?? "");
  const [status, setStatus] = useState(alert.status);

  const save = () => {
    updateAlert(alert.id, { status, analyst_note: note });
    onClose();
  };

  return (
    <DialogContent title={`Alert — ${alert.kpn_code}`}>
      <div className="space-y-5">
        {/* Risk + KPN */}
        <div className="flex items-center gap-4 p-4 rounded-xl bg-slate-800">
          <div className="text-4xl font-black" style={{ color: riskColor(alert.risk_score ?? 0.5) }}>
            {Math.round((alert.risk_score ?? 0.5) * 100)}
          </div>
          <div>
            <div className="flex gap-2 mb-1">
              <SeverityBadge severity={alert.severity} />
              <KpnBadge code={alert.kpn_code} />
            </div>
            <p className="text-xs text-slate-400">{alert.kpn_description}</p>
          </div>
        </div>

        {/* SHAP Waterfall */}
        {alert.shap_values && Object.keys(alert.shap_values).length > 0 && (
          <div>
            <p className="text-xs text-slate-500 mb-3 uppercase tracking-wide font-semibold">SHAP Özellik Etkisi</p>
            <ShapWaterfall shapValues={alert.shap_values} topN={8} />
          </div>
        )}

        {/* Explanation */}
        {alert.explanation && (
          <div className="rounded-lg bg-slate-800 p-3 text-xs text-slate-300">
            {alert.explanation}
          </div>
        )}

        {/* Analyst section */}
        <div className="space-y-3">
          <Select
            label="Durum"
            value={status}
            onChange={(e) => setStatus(e.target.value as Alert["status"])}
            options={[
              { value: "OPEN",          label: "Açık"          },
              { value: "INVESTIGATING", label: "İnceleniyor"   },
              { value: "ESCALATED",     label: "Eskalasyon"    },
              { value: "CLOSED",        label: "Kapatıldı"     },
              { value: "FALSE_POSITIVE",label: "Yanlış Pozitif"},
            ]}
          />
          <div>
            <label className="text-xs text-slate-400 mb-1 block">Analist Notu</label>
            <Textarea
              rows={3}
              placeholder="Notunuzu buraya girin…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-3">
          <Button variant="primary" onClick={save} className="flex-1">Kaydet</Button>
          <Button
            variant="outline"
            onClick={() => navigate(`/graph/${alert.account_iban}`)}
            className="flex items-center gap-1"
          >
            <Network size={14} />
            Graf
          </Button>
          <Button variant="secondary" onClick={onClose}>İptal</Button>
        </div>
      </div>
    </DialogContent>
  );
}

export default function AlertsPage() {
  const { alerts, updateAlert } = useAlertStore();
  const [activeAlert, setActiveAlert] = useState<Alert | null>(null);

  const byStatus = (status: Alert["status"]) =>
    alerts.filter((a) => a.status === status);

  const moveAlert = (id: string, newStatus: Alert["status"]) => {
    updateAlert(id, { status: newStatus });
  };

  return (
    <div className="p-6 space-y-6 animate-fade-in">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold text-slate-100">Alert Yönetimi</h1>
        <Badge variant="danger">{alerts.filter((a) => a.status === "OPEN").length} Açık</Badge>
        <Badge variant="warning">{alerts.filter((a) => a.status === "INVESTIGATING").length} İnceleniyor</Badge>
      </div>

      {/* Kanban */}
      <div className="grid grid-cols-3 gap-5" style={{ minHeight: "calc(100vh - 180px)" }}>
        {COLUMNS.map(({ status, label, color }) => {
          const col = byStatus(status);
          return (
            <div key={status} className={`flex flex-col rounded-xl border ${color} bg-slate-900/50`}>
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
                <h2 className="text-sm font-semibold text-slate-300">{label}</h2>
                <Badge variant="outline">{col.length}</Badge>
              </div>
              <div className="flex-1 p-3 space-y-3 overflow-y-auto">
                {col.map((alert) => (
                  <div key={alert.id}>
                    <AlertCard alert={alert} onClick={() => setActiveAlert(alert)} />
                    {/* Quick move buttons */}
                    <div className="flex gap-1 mt-1 px-1">
                      {COLUMNS.filter((c) => c.status !== status).map((c) => (
                        <button
                          key={c.status}
                          onClick={() => moveAlert(alert.id, c.status)}
                          className="text-[10px] text-slate-600 hover:text-slate-400 transition-colors"
                        >
                          → {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                {col.length === 0 && (
                  <div className="flex flex-col items-center justify-center h-32 text-slate-700 text-sm">
                    <AlertCircle size={24} className="mb-2 opacity-30" />
                    <span>Alert yok</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Detail modal */}
      <Dialog open={!!activeAlert} onOpenChange={(open) => !open && setActiveAlert(null)}>
        {activeAlert && (
          <AlertModal alert={activeAlert} onClose={() => setActiveAlert(null)} />
        )}
      </Dialog>
    </div>
  );
}
