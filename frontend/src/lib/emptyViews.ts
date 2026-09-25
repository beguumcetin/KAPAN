/**
 * "Veri yok" durumunun temsili. Demo yedeğinden (lib/mockData.ts) farklıdır:
 * bunlar API canlıyken ve gerçekten kayıt yokken gösterilir.
 */
import type {
  AccountProfileView,
  DashboardView,
  NetworkGraphView,
} from "@/types/view";

export const emptyDashboardView: DashboardView = {
  total_transactions_24h: 0,
  total_volume_24h: 0,
  avg_risk_score: 0,
  alerts_total: 0,
  alerts_open: 0,
  alerts_critical: 0,
  alerts_investigating: 0,
  flagged_accounts: 0,
  risk_distribution: { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 },
  top_kpn_codes: [],
  model_auc: 0,
};

export const emptyNetworkGraphView: NetworkGraphView = { nodes: [], links: [] };

export function emptyAccountProfileView(iban: string): AccountProfileView {
  return {
    iban,
    risk_score: 0,
    is_flagged: false,
    flagged_at: null,
    flag_reason: null,
    baseline_profile: {
      avg_tx_amount: 0,
      avg_daily_tx_count: 0,
      primary_channel: "—",
      known_receivers: [],
    },
    total_alerts: 0,
    open_alerts: 0,
    risk_history: [],
    recent_transactions: [],
  };
}
