import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Network } from "lucide-react";
import { useAlertStore, type Alert } from "@/store/alertStore";
import { KpnBadge, SeverityBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import ShapWaterfall from "@/components/ShapWaterfall";
import { RISK_LABEL_TR, riskColor, riskLevel } from "@/lib/riskPalette";

/**
 * AlertsPage.tsx'ten taşındı — davranış değişmedi.
 * Kanban kartı artık /cases/:caseId'ye yönlendiriyor; bu modal kullanımda
 * olmasa da silinmedi (alert detayına hızlı bakış için duruyor).
 */
export default function AlertModal({ alert, onClose }: { alert: Alert; onClose: () => void }) {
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
        <div className="flex items-center gap-4 rounded-xl bg-surface-2 p-4">
          <div style={{ color: riskColor(alert.risk_score ?? 0.5) }}>
            <div className="text-4xl font-black leading-none">
              {Math.round((alert.risk_score ?? 0.5) * 100)}
            </div>
            <div className="mt-1 text-[10px] font-semibold">
              {RISK_LABEL_TR[riskLevel(alert.risk_score ?? 0.5)]}
            </div>
          </div>
          <div>
            <div className="flex gap-2 mb-1">
              <SeverityBadge severity={alert.severity} />
              <KpnBadge code={alert.kpn_code} />
            </div>
            <p className="text-xs text-fg-muted">{alert.kpn_description}</p>
          </div>
        </div>

        {/* SHAP Waterfall */}
        {alert.shap_values && Object.keys(alert.shap_values).length > 0 && (
          <div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-fg-subtle">SHAP Özellik Etkisi</p>
            <ShapWaterfall shapValues={alert.shap_values} topN={8} />
          </div>
        )}

        {/* Explanation */}
        {alert.explanation && (
          <div className="rounded-lg bg-surface-2 p-3 text-xs text-fg-muted">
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
            <label className="mb-1 block text-xs text-fg-muted">Analist Notu</label>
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
