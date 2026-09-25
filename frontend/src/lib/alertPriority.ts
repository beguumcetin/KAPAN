import type { AlertView } from "@/types/view";

/**
 * Analist kuyruğu için açıklanabilir öncelik. Bu bir ikinci ML modeli değildir:
 * operasyon sıralaması, mevcut alarm kanıtlarını görünür ağırlıklarla birleştirir.
 */
export function alertPriority(alert: Pick<AlertView, "risk_score" | "severity" | "kpn_code">) {
  const severity = { LOW: 5, MEDIUM: 12, HIGH: 22, CRITICAL: 32 }[alert.severity];
  const risk = Math.round((alert.risk_score ?? 0) * 40);
  const watchlist = alert.kpn_code === "KPN-110" ? 28 : 0;
  const criticalModel = alert.kpn_code === "KPN-999" ? 8 : 0;
  const score = Math.min(100, severity + risk + watchlist + criticalModel);
  const reasons = [
    `risk skoru %${Math.round((alert.risk_score ?? 0) * 100)}`,
    `${alert.severity.toLowerCase()} şiddet`,
    ...(watchlist ? ["izleme listesi eşleşmesi"] : []),
    ...(criticalModel ? ["kritik model eşiği"] : []),
  ];
  return { score, reasons };
}
