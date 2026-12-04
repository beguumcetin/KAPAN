/**
 * Backend sözleşmesinin TypeScript karşılığı.
 *
 * Buradaki tipler `backend/app/schemas/*.py` ve route dosyalarındaki Pydantic
 * şemalarını birebir yansıtır — API'nin TELDEN NE GÖNDERDİĞİ budur.
 * Ekranların kullandığı biçim için `types/view.ts`, dönüşüm için
 * `lib/adapters.ts` dosyalarına bakın.
 */

// ── Enum'lar (backend'deki str Enum'lar) ──────────────────────────────────────

export type AlertSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type AlertStatus =
  | "OPEN"
  | "INVESTIGATING"
  | "ESCALATED"
  | "CLOSED"
  | "FALSE_POSITIVE";

export type TransactionChannel =
  | "EFT"
  | "FAST"
  | "ATM"
  | "POS"
  | "MOBILE"
  | "INTERNET"
  | "BRANCH";

export type RiskLabel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

// ── Transaction ───────────────────────────────────────────────────────────────

export interface TransactionRead {
  id: string;
  sender_iban: string;
  receiver_iban: string;
  amount: number;
  currency: string;
  channel: TransactionChannel;
  description: string | null;
  timestamp: string;
  risk_score: number;
  kpn_codes: string[] | null;
  feature_vector: Record<string, unknown> | null;
  created_at: string;
}

export interface TransactionScoreResponse {
  transaction_id: string;
  risk_score: number;
  kpn_codes: string[];
  severity: string;
  explanation: string;
  shap_values: Record<string, number>;
  alert_created: boolean;
  alert_id: string | null;
}

export interface TransactionListResponse {
  items: TransactionRead[];
  total: number;
  page: number;
  size: number;
}

// ── Alert & Case ──────────────────────────────────────────────────────────────

export interface AlertRead {
  id: string;
  transaction_id: string;
  /** Alerts tablosunda yok — backend ilgili işlemden join ile doldurur. */
  account_iban: string;
  /** İlgili işlemin risk skoru. Frontend bunu ASLA türetmez. */
  risk_score: number;
  kpn_code: string;
  kpn_description: string | null;
  severity: AlertSeverity;
  shap_values: Record<string, number> | null;
  explanation: string | null;
  analyst_note: string | null;
  status: AlertStatus;
  assigned_to: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

export interface AlertUpdate {
  status?: AlertStatus;
  analyst_note?: string;
  assigned_to?: string;
}

export interface AlertListResponse {
  items: AlertRead[];
  total: number;
  page: number;
  size: number;
}

export interface AlertStatsResponse {
  total: number;
  open: number;
  investigating: number;
  escalated: number;
  closed: number;
  false_positive: number;
  by_severity: Record<string, number>;
  by_kpn: Record<string, number>;
}

export interface CaseNote {
  text: string;
  author: string;
  timestamp: string;
}

export interface CaseCreate {
  account_id: string;
  analyst_id?: string | null;
  summary?: string | null;
}

export interface CaseRead {
  id: string;
  account_id: string;
  analyst_id: string | null;
  status: string;
  notes: CaseNote[];
  summary: string | null;
  created_at: string;
  updated_at: string;
}

// ── Account ───────────────────────────────────────────────────────────────────

export interface AccountRead {
  id: string;
  iban: string;
  owner_name: string | null;
  bank_code: string | null;
  risk_score: number;
  is_flagged: boolean;
  flagged_at: string | null;
  flag_reason: string | null;
  created_at: string;
}

export interface AccountListResponse {
  items: AccountRead[];
  total: number;
  page: number;
  size: number;
}

/** Backend'in baseline_profile JSON kolonunda tuttuğu alanlar — hepsi opsiyonel. */
export interface BaselineProfile {
  avg_tx_amount?: number;
  avg_daily_tx_count?: number;
  primary_channel?: string;
  known_receivers?: string[];
}

export interface AccountRiskHistoryPoint {
  timestamp: string;
  risk_score: number;
}

export interface AccountProfileResponse {
  account: AccountRead;
  baseline_profile: BaselineProfile | null;
  total_sent: number;
  total_received: number;
  tx_count: number;
  alert_count: number;
  open_alert_count: number;
  risk_history: AccountRiskHistoryPoint[];
}

// ── Graf ──────────────────────────────────────────────────────────────────────

export type GraphNodeType =
  | "suspicious"
  | "station"
  | "high_risk"
  | "fan_out"
  | "normal";

/**
 * D3 force simulation düğümü. `x/y/fx/fy` alanlarını d3 çalışma anında yazar.
 * `risk_score` ve `type` backend tarafından doldurulur (bkz. ADIM 1).
 */
export interface GraphNode {
  id: string;
  label: string;
  pagerank: number;
  betweenness: number;
  community: number;
  risk_score: number;
  type: GraphNodeType;
  /** Yalnızca API yanıtında bulunur; d3 bunu kullanmaz. */
  index?: number;
  x?: number;
  y?: number;
  fx?: number | null;
  fy?: number | null;
}

/**
 * `source`/`target` API'den id string olarak gelir; d3.forceLink() bunları
 * simülasyon sırasında GraphNode nesnesine dönüştürür. `*_index` alanları
 * konumsal erişim isteyen çağıranlar için korunur.
 */
export interface GraphLink {
  source: string | GraphNode;
  target: string | GraphNode;
  weight: number;
  count: number;
  age_hours: number;
  source_index?: number;
  target_index?: number;
}

export interface NetworkResponse {
  account_iban: string;
  radius: number;
  nodes: GraphNode[];
  links: GraphLink[];
}

// ── KPN kural kataloğu ────────────────────────────────────────────────────────

export interface KpnRuleRead {
  code: string;
  name: string;
  description: string;
  severity: AlertSeverity;
  threshold: number;
  trigger_summary: string;
  analyst_action: string;
}

export interface KpnRulesResponse {
  items: KpnRuleRead[];
  total: number;
  source: string;
}

// ── Vaka toplayıcı ────────────────────────────────────────────────────────────

export interface KpnCodeDetail {
  code: string;
  name: string;
  description: string;
  severity: AlertSeverity;
  triggered_at: string | null;
}

export interface ShapReason {
  feature: string;
  label: string;
  shap: number;
  value: number;
  /** "increases" = riski artırır, "decreases" = riski azaltır. */
  direction: "increases" | "decreases";
  sentence: string;
}

export interface TimelineEntry {
  timestamp: string;
  counterparty_iban: string;
  amount: number;
  currency: string;
  direction: "in" | "out";
  channel: string;
  flagged: boolean;
  risk_score: number;
}

export interface AnalystNote {
  author: string | null;
  timestamp: string | null;
  verdict: string | null;
  text: string;
}

export interface SanctionsMatch {
  iban: string;
  list_name: string;
  reason: string | null;
  /** Vakanın hesabından uzaklık (adım); 0 = hesabın kendisi. */
  hops: number | null;
  relation: string;
  added_at: string | null;
}

/** "hit": vakanın hesabı listede · "review": vaka ağında listeli hesap var. */
export interface SanctionsScreening {
  status: "clean" | "hit" | "review";
  checked_lists: string[];
  matches: SanctionsMatch[];
}

export interface HealthResponse {
  status: string;
  version: string;
  environment: string;
  model: {
    loaded: boolean;
    feature_count: number;
    expected_features: number;
    artifact_found?: boolean;
    metrics_found?: boolean;
  };
  database?: string;
}

export interface WatchlistEntry {
  iban: string;
  list_name: string;
  reason: string | null;
  added_by: string | null;
  created_at: string;
}

export interface WatchlistResponse {
  items: WatchlistEntry[];
  total: number;
}

export interface WatchlistCreate {
  iban: string;
  list_name?: string;
  reason?: string | null;
  added_by?: string | null;
}

export interface CaseSubgraph {
  account_iban: string;
  hops: number;
  nodes: GraphNode[];
  links: GraphLink[];
}

export interface CaseDetail {
  case_id: string;
  account_iban: string;
  status: string;
  analyst_id: string | null;
  summary: string | null;
  created_at: string;
  /** Hesap düzeyi EMA — ikincil bilgi, rozet olarak kullanılmaz. */
  account_risk_score: number;
  account_risk_level: RiskLabel;
  /** Rozet bunlardan okunur. */
  max_alert_risk_score: number;
  max_alert_severity: AlertSeverity | null;
  open_alert_count: number;
  kpn_codes: KpnCodeDetail[];
  /** Riski artıran en büyük katkı; hiç pozitif katkı yoksa null. */
  primary_reason: string | null;
  shap_reasons: ShapReason[];
  subgraph: CaseSubgraph;
  transaction_timeline: TimelineEntry[];
  alerts: AlertRead[];
  analyst_notes: AnalystNote[];
  sanctions_screening: SanctionsScreening;
  str_export_ready: boolean;
}

export interface CaseListItem {
  case_id: string;
  account_iban: string;
  status: string;
  analyst_id: string | null;
  summary: string | null;
  account_risk_score: number;
  account_risk_level: RiskLabel;
  max_alert_risk_score: number;
  max_alert_severity: AlertSeverity | null;
  open_alert_count: number;
  created_at: string;
  updated_at: string;
}

export interface CaseListResponse {
  items: CaseListItem[];
  total: number;
  page: number;
  size: number;
}

export interface CaseUpdate {
  status?: string;
  analyst_id?: string;
  summary?: string;
  verdict?: string;
  note?: string;
}

// ── Analytics ─────────────────────────────────────────────────────────────────

export interface DashboardStats {
  total_transactions_24h: number;
  total_volume_24h: number;
  alerts_total: number;
  alerts_open: number;
  alerts_critical: number;
  flagged_accounts: number;
  avg_risk_score: number;
  top_kpn_codes: { code: string; count: number }[];
  /** Backend küçük harf anahtar döndürür: low / medium / high / critical. */
  risk_distribution: Record<string, number>;
}

export interface TimeSeriesPoint {
  timestamp: string;
  transaction_count: number;
  flagged_count: number;
  total_volume: number;
  avg_risk: number;
  /** O saat içindeki en yüksek tekil işlem risk skoru. */
  max_risk: number;
}

export interface ThresholdMetric {
  threshold: number;
  precision: number;
  recall: number;
  f1: number;
  /** FP/(FP+TN) — yalnızca kendi `threshold` değeriyle birlikte anlamlı. */
  false_positive_rate: number;
  true_positive_count: number;
  false_positive_count: number;
  false_negative_count: number;
  true_negative_count: number | null;
  alerts_per_10k_transactions: number;
  /** train.py'nin validation üzerinde seçtiği eşik mi? */
  selected: boolean | null;
}

export interface ThresholdCurvePoint {
  threshold: number;
  precision: number;
  recall: number;
  f1: number;
  alerts_per_10k: number;
}

/** Eşik seçimi — yalnız validation katında, test'e bakılmadan yapılır. */
export interface ThresholdSelection {
  criterion: string;
  min_precision: number | null;
  selected_on: string;
  n_val: number;
  selected: ThresholdCurvePoint;
  curve: ThresholdCurvePoint[];
}

export interface EvaluationSet {
  n_samples: number;
  positive_rate: number;
  /** false = dengelenmemiş, gerçek sınıf dağılımı. */
  smote_applied: boolean | null;
  split_before_resampling: boolean | null;
  evaluated_at: string;
  note: string | null;
}

export interface PreviousEvaluation {
  roc_auc: number;
  avg_precision: number;
  note: string;
  evaluated_at: string | null;
}

export interface ModelMetrics {
  mode: string | null;
  roc_auc: number;
  avg_precision: number;
  cv_avg_precision: number | null;
  /** Canlı alarm kapısının eşiği (settings.MODEL_THRESHOLD). */
  model_threshold: number;
  cv_avg_precision_std: number | null;
  /** ör. "TimeSeriesSplit(n_splits=5)" */
  cv_strategy: string | null;
  cv_fold_scores: number[] | null;
  n_train: number;
  n_val: number;
  positive_rate_train: number | null;
  best_params: Record<string, unknown>;
  elapsed_sec: number | null;
  trained_at: string;
  source_file: string;
  /** `python -m model.evaluate` çalıştırılmadıysa null. */
  roc_curve: { fpr: number[]; tpr: number[] } | null;
  pr_curve: { precision: number[]; recall: number[] } | null;
  threshold_metrics: ThresholdMetric[] | null;
  threshold_selection: ThresholdSelection | null;
  evaluation_set: EvaluationSet | null;
  primary_metric: string | null;
  roc_auc_note: string | null;
  previous_evaluation: PreviousEvaluation | null;
}

export interface ShadowComparison {
  total_compared: number;
  agreement_rate: number;
  ml_only_flagged: number;
  rule_only_flagged: number;
  both_flagged: number;
  neither_flagged: number;
  discrepancies: Record<string, unknown>[];
}

// ── Simülasyon ────────────────────────────────────────────────────────────────

export interface SimulationRequest {
  n_transactions: number;
  fraud_ratio: number;
  scenario: string;
}

export interface SimulationResult {
  transactions_created: number;
  alerts_created: number;
  flagged_accounts: number;
  avg_risk_score: number;
  scenario: string;
  duration_seconds: number;
}
