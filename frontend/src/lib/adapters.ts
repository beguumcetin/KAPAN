/**
 * API sözleşmesi → ekran biçimi dönüşümleri.
 *
 * Bu dosya olmadan sayfalar backend yanıtını kendi bekledikleri şekle "cast"
 * ediyordu; alan adları tutmadığı için canlı veride sessizce undefined
 * üretiyordu (ör. AccountProfileResponse.account.risk_score ↔ p.risk_score).
 */

import type {
  AccountProfileResponse,
  AlertListResponse,
  DashboardStats,
  NetworkResponse,
  TimeSeriesPoint,
  TransactionListResponse,
} from "@/types/api";
import type {
  AccountProfileView,
  AlertView,
  DashboardView,
  NetworkGraphView,
  TimeseriesPointView,
  TransactionView,
} from "@/types/view";
import { riskLabel } from "@/lib/utils";

export function toTransactionViews(res: TransactionListResponse): TransactionView[] {
  return res.items.map((tx) => ({
    id: tx.id,
    sender_iban: tx.sender_iban,
    receiver_iban: tx.receiver_iban,
    amount: tx.amount,
    channel: tx.channel,
    risk_score: tx.risk_score,
    kpn_codes: tx.kpn_codes ?? [],
    // Backend TransactionRead'de severity yok — risk skorundan türetiyoruz.
    severity: riskLabel(tx.risk_score),
    created_at: tx.created_at ?? tx.timestamp,
  }));
}

export function toAlertViews(res: AlertListResponse): AlertView[] {
  return res.items.map((a) => ({
    id: a.id,
    transaction_id: a.transaction_id,
    kpn_code: a.kpn_code,
    kpn_description: a.kpn_description,
    severity: a.severity,
    status: a.status,
    // Backend join ile gönderiyor — burada türetme yok.
    risk_score: a.risk_score,
    account_iban: a.account_iban,
    shap_values: a.shap_values,
    explanation: a.explanation,
    analyst_note: a.analyst_note,
    assigned_to: a.assigned_to,
    created_at: a.created_at,
  }));
}

export function toDashboardView(
  res: DashboardStats,
  presentation: Pick<DashboardView, "model_auc">,
): DashboardView {
  const rd = res.risk_distribution ?? {};
  return {
    total_transactions_24h: res.total_transactions_24h,
    total_volume_24h: res.total_volume_24h,
    avg_risk_score: res.avg_risk_score,
    alerts_total: res.alerts_total,
    alerts_open: res.alerts_open,
    alerts_critical: res.alerts_critical,
    // Backend dashboard'ı INVESTIGATING saymıyor — /alerts/stats'ta var.
    alerts_investigating: 0,
    flagged_accounts: res.flagged_accounts,
    risk_distribution: {
      LOW: rd.low ?? rd.LOW ?? 0,
      MEDIUM: rd.medium ?? rd.MEDIUM ?? 0,
      HIGH: rd.high ?? rd.HIGH ?? 0,
      CRITICAL: rd.critical ?? rd.CRITICAL ?? 0,
    },
    top_kpn_codes: res.top_kpn_codes ?? [],
    // Canlı endpoint AUC döndürmez; offline eğitim metriğinden gelir.
    model_auc: presentation.model_auc,
  };
}

export function toTimeseriesViews(res: TimeSeriesPoint[]): TimeseriesPointView[] {
  return res.map((p) => ({
    bucket: p.timestamp,
    tx_count: p.transaction_count,
    flagged_count: p.flagged_count,
    avg_risk: p.avg_risk,
    max_risk: p.max_risk,
    volume: p.total_volume,
  }));
}

export function toAccountProfileView(
  res: AccountProfileResponse,
  recentTransactions: TransactionView[] = [],
): AccountProfileView {
  const bl = res.baseline_profile ?? {};
  return {
    iban: res.account.iban,
    risk_score: res.account.risk_score,
    is_flagged: res.account.is_flagged,
    flagged_at: res.account.flagged_at,
    flag_reason: res.account.flag_reason,
    baseline_profile: {
      avg_tx_amount: bl.avg_tx_amount ?? 0,
      avg_daily_tx_count: bl.avg_daily_tx_count ?? 0,
      primary_channel: bl.primary_channel ?? "—",
      known_receivers: bl.known_receivers ?? [],
    },
    total_alerts: res.alert_count,
    open_alerts: res.open_alert_count,
    risk_history: res.risk_history.map((h) => ({
      // Bu veri günlük seri değil, son 30 işlem riskidir; tam zaman damgasını koru.
      date: h.timestamp,
      risk_score: h.risk_score,
    })),
    recent_transactions: recentTransactions,
  };
}

export function toNetworkGraphView(res: NetworkResponse): NetworkGraphView {
  // ADIM 1'den sonra backend zaten bileşenin beklediği alanları gönderiyor.
  return { nodes: res.nodes, links: res.links };
}
