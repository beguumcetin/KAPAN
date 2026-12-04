import { KpnBadge, SeverityBadge } from "@/components/ui/badge";
import { riskColor, severityBorder } from "@/lib/riskPalette";
import { alertPriority } from "@/lib/alertPriority";
import type { Alert } from "@/store/alertStore";

/**
 * Kanban kartı — sadeleştirildi: işlem kimliği, birincil sebep (tek satır) ve
 * risk rozeti. Uzun açıklama ve zaman damgası Vaka Dosyası ekranına taşındı.
 */
export default function AlertCard({
  alert,
  onOpen,
  moveTargets = [],
  onMove,
}: {
  alert: Alert;
  /** Karta tıklama artık modal değil, vaka dosyasına yönlendirme. */
  onOpen: () => void;
  /** Kartın taşınabileceği sütunlar — butonlar kartın ALT KENARINDA durur. */
  moveTargets?: { status: Alert["status"]; label: string }[];
  onMove?: (status: Alert["status"]) => void;
}) {
  const score = alert.risk_score ?? 0.5;
  const color = riskColor(score);
  const priority = alertPriority(alert);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      aria-label={`${alert.kpn_code} uyarısı, risk ${Math.round(score * 100)}, vaka dosyasını aç`}
      className={`cursor-pointer overflow-hidden rounded-xl border border-edge bg-surface-1 transition-colors hover:border-edge-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 border-l-2 ${severityBorder(alert.severity)}`}
    >
      <div className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <KpnBadge code={alert.kpn_code} />
        <div className="flex flex-col items-end gap-1">
          <SeverityBadge severity={alert.severity} />
          <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-fg-muted">
            Öncelik {priority.score}/100
          </span>
        </div>
      </div>

      {/* Birincil sebep — tek satır. */}
      <p className="line-clamp-1 text-xs text-fg-muted">
        {alert.kpn_description ?? "Gerekçe kaydı yok"}
      </p>
      <p className="line-clamp-1 text-[10px] text-fg-subtle" title={priority.reasons.join(" · ")}>
        {priority.reasons.join(" · ")}
      </p>

      {/* Seviye etiketi sağ üstteki rozette — burada yalnızca skor. */}
      <div className="flex items-center justify-between text-xs">
        <span className="font-mono text-[11px] text-fg-subtle">
          {alert.transaction_id.slice(0, 8)}
        </span>
        <span className="font-bold" style={{ color }}>
          {Math.round(score * 100)}
        </span>
      </div>
      </div>

      {/* Taşıma butonları kartın alt kenarında — hangi karta ait olduğu net. */}
      {moveTargets.length > 0 && onMove && (
        <div className="flex divide-x divide-edge border-t border-edge bg-surface-2/60">
          {moveTargets.map((t) => (
            <button
              key={t.status}
              onClick={(e) => {
                e.stopPropagation();
                onMove(t.status);
              }}
              onKeyDown={(e) => e.stopPropagation()}
              className="flex-1 px-2 py-2 text-[11px] text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
            >
              → {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
