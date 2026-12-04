/**
 * Ekranların kullandığı biçim.
 *
 * Bazı yerlerde API sözleşmesinden ayrışır (ör. hesap profili birden fazla
 * backend alanını tek bir karta düzleştirir). `lib/mockData.ts` bu tipleri
 * kullanır, böylece canlı ve demo veri aynı sözleşmeye uymak zorundadır —
 * ikisi ayrışırsa tsc hata verir.
 */

import type { AlertSeverity, AlertStatus, GraphLink, GraphNode } from "./api";

export interface TransactionView {
  id: string;
  sender_iban: string;
  receiver_iban: string;
  amount: number;
  channel: string;
  risk_score: number;
  kpn_codes: string[];
  severity: AlertSeverity;
  created_at: string;
}

export interface AlertView {
  id: string;
  transaction_id: string;
  kpn_code: string;
  kpn_description: string | null;
  severity: AlertSeverity;
  status: AlertStatus;
  /** Backend AlertRead'de yok — ilgili işlemden türetilir. */
  risk_score: number;
  /** Backend AlertRead'de yok — ilgili işlemden türetilir. */
  account_iban: string;
  shap_values: Record<string, number> | null;
  explanation: string | null;
  analyst_note: string | null;
  assigned_to: string | null;
  created_at: string;
}

export interface DashboardView {
  total_transactions_24h: number;
  total_volume_24h: number;
  avg_risk_score: number;
  alerts_total: number;
  alerts_open: number;
  alerts_critical: number;
  alerts_investigating: number;
  flagged_accounts: number;
  /** Ekran büyük harf anahtar bekler; adapter backend'in küçük harflisini çevirir. */
  risk_distribution: { LOW: number; MEDIUM: number; HIGH: number; CRITICAL: number };
  top_kpn_codes: { code: string; name?: string; count: number }[];
  /** Offline eğitim çıktısı — canlı endpoint bunu döndürmez. */
  model_auc: number;
}

export interface TimeseriesPointView {
  bucket: string;
  tx_count: number;
  flagged_count: number;
  avg_risk: number;
  max_risk: number;
  volume: number;
}

export interface AccountProfileView {
  iban: string;
  risk_score: number;
  is_flagged: boolean;
  flagged_at: string | null;
  flag_reason: string | null;
  baseline_profile: {
    avg_tx_amount: number;
    avg_daily_tx_count: number;
    primary_channel: string;
    known_receivers: string[];
  };
  total_alerts: number;
  open_alerts: number;
  risk_history: { date: string; risk_score: number }[];
  recent_transactions: TransactionView[];
}

export interface NetworkGraphView {
  nodes: GraphNode[];
  links: GraphLink[];
}

/**
 * Shadow-mode karşılaştırma kartı. Kesinlik/duyarlılık ve kaçan alert sayıları
 * etiketli değerlendirme setinden gelir; canlı endpoint'te ground truth yok,
 * bu yüzden bu tip yalnızca offline değerlendirme verisiyle doldurulur.
 */
export interface ShadowComparisonView {
  total_transactions: number;
  kapan_alerts: number;
  legacy_alerts: number;
  kapan_false_positives: number;
  legacy_false_positives: number;
  kapan_missed: number;
  legacy_missed: number;
  kapan_precision: number;
  legacy_precision: number;
  kapan_recall: number;
  legacy_recall: number;
  kapan_f1: number;
  legacy_f1: number;
}
