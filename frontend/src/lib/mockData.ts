// Demo yedeği — API'ye ulaşılamadığında gösterilir.
// Tip anotasyonları types/view.ts'ten gelir: canlı veri ile demo verisi aynı
// sözleşmeye uymak zorunda, ayrışırlarsa tsc hata verir.

import type {
  AccountProfileView,
  AlertView,
  DashboardView,
  NetworkGraphView,
  ShadowComparisonView,
  TimeseriesPointView,
  TransactionView,
} from "@/types/view";

export const MOCK_IBANS = {
  STATION:  "TR330006200519786457841326",
  MULE_1:   "TR820001700489064145470056",
  MULE_2:   "TR45001200723101484008910",
  MULE_3:   "TR920046000567890123456789",
  MULE_4:   "TR110062000345678901234567",
  MULE_5:   "TR550111000456789012345678",
  MULE_6:   "TR33000610056789012345678",
  MULE_7:   "TR82004600067890123456789",
  MULE_8:   "TR45006200078901234567890",
  RECIPIENT_1: "TR92001700089012345678901",
  RECIPIENT_2: "TR11000600090123456789012",
  NORMAL_1: "TR55012000101234567890123",
  NORMAL_2: "TR33011100012345678901234",
};

function ago(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export const mockDashboardStats: DashboardView = {
  total_transactions_24h: 1_247,
  total_volume_24h: 45_670_000,
  avg_risk_score: 0.23,
  alerts_open: 47,
  alerts_critical: 12,
  alerts_investigating: 18,
  flagged_accounts: 23,
  risk_distribution: { LOW: 892, MEDIUM: 245, HIGH: 89, CRITICAL: 21 },
  top_kpn_codes: [
    { code: "KPN-104", name: "Smurfing Deseni", count: 34 },
    { code: "KPN-101", name: "Gece Yarısı Anomalisi", count: 28 },
    { code: "KPN-102", name: "Yıldız Topoloji Fan-In", count: 22 },
    { code: "KPN-103", name: "İstasyon Hesap", count: 19 },
    { code: "KPN-105", name: "Hız Patlaması", count: 15 },
  ],
  model_auc: 0.9966,
};

export const mockTimeseries: TimeseriesPointView[] = Array.from({ length: 24 }, (_, i) => ({
  bucket: new Date(Date.now() - (23 - i) * 3_600_000).toISOString(),
  tx_count: Math.floor(40 + Math.random() * 80),
  avg_risk: parseFloat((0.1 + Math.random() * 0.35).toFixed(3)),
  volume: Math.floor(1_000_000 + Math.random() * 4_000_000),
}));

export const mockTransactions: TransactionView[] = [
  { id: "tx-001", sender_iban: MOCK_IBANS.MULE_1, receiver_iban: MOCK_IBANS.STATION, amount: 48_500, channel: "EFT",    risk_score: 0.94, kpn_codes: ["KPN-104","KPN-101"], severity: "CRITICAL", created_at: ago(2)  },
  { id: "tx-002", sender_iban: MOCK_IBANS.MULE_2, receiver_iban: MOCK_IBANS.STATION, amount: 47_900, channel: "FAST",   risk_score: 0.88, kpn_codes: ["KPN-104"],           severity: "HIGH",     created_at: ago(5)  },
  { id: "tx-003", sender_iban: MOCK_IBANS.NORMAL_1, receiver_iban: MOCK_IBANS.NORMAL_2, amount: 1_200, channel: "MOBILE", risk_score: 0.04, kpn_codes: [],                severity: "LOW",      created_at: ago(7)  },
  { id: "tx-004", sender_iban: MOCK_IBANS.MULE_3, receiver_iban: MOCK_IBANS.STATION, amount: 49_200, channel: "EFT",    risk_score: 0.91, kpn_codes: ["KPN-104","KPN-105"], severity: "CRITICAL", created_at: ago(12) },
  { id: "tx-005", sender_iban: MOCK_IBANS.STATION, receiver_iban: MOCK_IBANS.RECIPIENT_1, amount: 140_000, channel: "EFT", risk_score: 0.82, kpn_codes: ["KPN-103"], severity: "HIGH", created_at: ago(15) },
  { id: "tx-006", sender_iban: MOCK_IBANS.MULE_4, receiver_iban: MOCK_IBANS.STATION, amount: 46_800, channel: "FAST",   risk_score: 0.79, kpn_codes: ["KPN-104"],           severity: "HIGH",     created_at: ago(20) },
  { id: "tx-007", sender_iban: MOCK_IBANS.NORMAL_2, receiver_iban: MOCK_IBANS.RECIPIENT_2, amount: 3_500, channel: "POS", risk_score: 0.08, kpn_codes: [],               severity: "LOW",      created_at: ago(25) },
  { id: "tx-008", sender_iban: MOCK_IBANS.MULE_5, receiver_iban: MOCK_IBANS.STATION, amount: 49_800, channel: "EFT",    risk_score: 0.96, kpn_codes: ["KPN-104","KPN-101","KPN-999"], severity: "CRITICAL", created_at: ago(30) },
  { id: "tx-009", sender_iban: MOCK_IBANS.MULE_6, receiver_iban: MOCK_IBANS.STATION, amount: 48_000, channel: "INTERNET", risk_score: 0.87, kpn_codes: ["KPN-104"],      severity: "HIGH",     created_at: ago(38) },
  { id: "tx-010", sender_iban: MOCK_IBANS.MULE_7, receiver_iban: MOCK_IBANS.STATION, amount: 47_500, channel: "EFT",    risk_score: 0.85, kpn_codes: ["KPN-104","KPN-106"], severity: "HIGH",   created_at: ago(45) },
];

export const mockAlerts: AlertView[] = [
  {
    id: "alert-001", transaction_id: "tx-001", kpn_code: "KPN-104",
    kpn_description: "Smurfing deseni tespit edildi — 50.000 TL eşiğinin altında bölünmüş işlemler",
    severity: "CRITICAL", status: "OPEN", risk_score: 0.94,
    account_iban: MOCK_IBANS.MULE_1,
    explanation: "Risk skoru: 0.940. Öne çıkan özellikler: fan_out_score=+4.66, fan_in_score=+2.36.",
    shap_values: { fan_out_score: 4.66, fan_in_score: 2.36, community_id: -0.93, log_amount: -0.78, weekend_ratio: 0.61 } as Record<string, number>,
    analyst_note: null, assigned_to: null, created_at: ago(2),
  },
  {
    id: "alert-002", transaction_id: "tx-004", kpn_code: "KPN-101",
    kpn_description: "Gece yarısı anomalisi — 02:00-05:00 arası yüksek işlem yoğunluğu",
    severity: "HIGH", status: "INVESTIGATING", risk_score: 0.88,
    account_iban: MOCK_IBANS.MULE_3,
    explanation: "Risk skoru: 0.880. Gece saatlerinde tekrarlayan yüksek tutarlı işlemler.",
    shap_values: { night_tx_ratio: 3.12, fan_out_score: 1.45, structuring_score: 0.98, log_amount: 0.72, inter_tx_variance: -0.55 } as Record<string, number>,
    analyst_note: "Hesap sahibi ile irtibat kuruldu, yanıt bekleniyor.", assigned_to: "analyst_ayse",
    created_at: ago(12),
  },
  {
    id: "alert-003", transaction_id: "tx-008", kpn_code: "KPN-999",
    kpn_description: "Kritik risk skoru — otomatik eskalasyon",
    severity: "CRITICAL", status: "OPEN", risk_score: 0.96,
    account_iban: MOCK_IBANS.MULE_5,
    explanation: "Risk skoru: 0.960. KPN-104, KPN-101, KPN-999 eş zamanlı tetiklendi.",
    shap_values: { fan_out_score: 5.12, structuring_score: 2.34, night_tx_ratio: 1.87, pagerank: 0.92, log_amount: -0.44 } as Record<string, number>,
    analyst_note: null, assigned_to: null, created_at: ago(30),
  },
  {
    id: "alert-004", transaction_id: "tx-005", kpn_code: "KPN-103",
    kpn_description: "İstasyon hesap — para giriş çıkış farkı %15 altında",
    severity: "HIGH", status: "OPEN", risk_score: 0.82,
    account_iban: MOCK_IBANS.STATION,
    explanation: "Risk skoru: 0.820. İstasyon hesap kalıbı — 8 farklı hesaptan para toplanıyor.",
    shap_values: { station_score: 4.11, fan_in_score: 3.22, betweenness_centrality: 1.44, degree_centrality: 0.98, net_flow: -0.67 } as Record<string, number>,
    analyst_note: null, assigned_to: null, created_at: ago(15),
  },
  {
    id: "alert-005", transaction_id: "tx-010", kpn_code: "KPN-106",
    kpn_description: "Davranışsal sapma — baseline profilden belirgin farklılık",
    severity: "MEDIUM", status: "INVESTIGATING", risk_score: 0.65,
    account_iban: MOCK_IBANS.MULE_7,
    explanation: "Risk skoru: 0.650. Ortalama işlem tutarı baseline'ın 8.3 katı.",
    shap_values: { amount_vs_baseline_ratio: 2.44, new_counterparty_ratio: 1.22, geo_dispersion_score: 0.88, fan_out_score: 0.55, log_amount: -0.33 } as Record<string, number>,
    analyst_note: "Hesap 3 ay önce açılmış, hızlı işlem artışı.", assigned_to: "analyst_mehmet",
    created_at: ago(45),
  },
  {
    id: "alert-006", transaction_id: "tx-002", kpn_code: "KPN-104",
    kpn_description: "Smurfing deseni",
    severity: "HIGH", status: "CLOSED", risk_score: 0.88,
    account_iban: MOCK_IBANS.MULE_2,
    explanation: "Risk skoru: 0.880.",
    shap_values: { fan_out_score: 3.55, fan_in_score: 1.88, log_amount: -0.66, structuring_score: 0.44, degree_centrality: 0.22 } as Record<string, number>,
    analyst_note: "Yanlış pozitif — müşteri doğrulandı.", assigned_to: "analyst_ayse",
    created_at: ago(60),
  },
];

export const mockNetworkGraph: NetworkGraphView = {
  nodes: [
    { id: MOCK_IBANS.STATION,    label: "İSTASYON", pagerank: 0.18, betweenness: 0.45, community: 0, risk_score: 0.89, type: "station"    },
    { id: MOCK_IBANS.MULE_1,     label: "ARAÇ-1",  pagerank: 0.06, betweenness: 0.08, community: 1, risk_score: 0.94, type: "suspicious"  },
    { id: MOCK_IBANS.MULE_2,     label: "ARAÇ-2",  pagerank: 0.05, betweenness: 0.06, community: 1, risk_score: 0.88, type: "suspicious"  },
    { id: MOCK_IBANS.MULE_3,     label: "ARAÇ-3",  pagerank: 0.05, betweenness: 0.05, community: 1, risk_score: 0.91, type: "suspicious"  },
    { id: MOCK_IBANS.MULE_4,     label: "ARAÇ-4",  pagerank: 0.04, betweenness: 0.04, community: 1, risk_score: 0.79, type: "high_risk"   },
    { id: MOCK_IBANS.MULE_5,     label: "ARAÇ-5",  pagerank: 0.06, betweenness: 0.07, community: 1, risk_score: 0.96, type: "suspicious"  },
    { id: MOCK_IBANS.MULE_6,     label: "ARAÇ-6",  pagerank: 0.04, betweenness: 0.04, community: 1, risk_score: 0.87, type: "high_risk"   },
    { id: MOCK_IBANS.MULE_7,     label: "ARAÇ-7",  pagerank: 0.04, betweenness: 0.03, community: 1, risk_score: 0.85, type: "high_risk"   },
    { id: MOCK_IBANS.MULE_8,     label: "ARAÇ-8",  pagerank: 0.03, betweenness: 0.02, community: 1, risk_score: 0.72, type: "high_risk"   },
    { id: MOCK_IBANS.RECIPIENT_1, label: "ALICI-1", pagerank: 0.09, betweenness: 0.12, community: 2, risk_score: 0.45, type: "fan_out"     },
    { id: MOCK_IBANS.RECIPIENT_2, label: "ALICI-2", pagerank: 0.07, betweenness: 0.09, community: 2, risk_score: 0.38, type: "fan_out"     },
    { id: MOCK_IBANS.NORMAL_1,   label: "NORMAL-1", pagerank: 0.02, betweenness: 0.01, community: 3, risk_score: 0.05, type: "normal"      },
    { id: MOCK_IBANS.NORMAL_2,   label: "NORMAL-2", pagerank: 0.02, betweenness: 0.01, community: 3, risk_score: 0.08, type: "normal"      },
  ],
  links: [
    { source: MOCK_IBANS.MULE_1, target: MOCK_IBANS.STATION,    weight: 48500,  count: 1, age_hours: 0.03 },
    { source: MOCK_IBANS.MULE_2, target: MOCK_IBANS.STATION,    weight: 47900,  count: 1, age_hours: 0.08 },
    { source: MOCK_IBANS.MULE_3, target: MOCK_IBANS.STATION,    weight: 49200,  count: 1, age_hours: 0.2  },
    { source: MOCK_IBANS.MULE_4, target: MOCK_IBANS.STATION,    weight: 46800,  count: 2, age_hours: 0.33 },
    { source: MOCK_IBANS.MULE_5, target: MOCK_IBANS.STATION,    weight: 49800,  count: 1, age_hours: 0.5  },
    { source: MOCK_IBANS.MULE_6, target: MOCK_IBANS.STATION,    weight: 48000,  count: 1, age_hours: 0.63 },
    { source: MOCK_IBANS.MULE_7, target: MOCK_IBANS.STATION,    weight: 47500,  count: 1, age_hours: 0.75 },
    { source: MOCK_IBANS.MULE_8, target: MOCK_IBANS.STATION,    weight: 44000,  count: 2, age_hours: 1.2  },
    { source: MOCK_IBANS.STATION, target: MOCK_IBANS.RECIPIENT_1, weight: 140000, count: 1, age_hours: 0.25 },
    { source: MOCK_IBANS.STATION, target: MOCK_IBANS.RECIPIENT_2, weight: 95000,  count: 1, age_hours: 2.1  },
    { source: MOCK_IBANS.NORMAL_1, target: MOCK_IBANS.MULE_2,   weight: 5000,   count: 3, age_hours: 6.0  },
    { source: MOCK_IBANS.NORMAL_2, target: MOCK_IBANS.MULE_4,   weight: 3200,   count: 2, age_hours: 8.5  },
  ],
};

export const mockShadowComparison: ShadowComparisonView = {
  total_transactions: 1247,
  kapan_alerts: 47,
  legacy_alerts: 89,
  kapan_false_positives: 3,
  legacy_false_positives: 31,
  kapan_missed: 2,
  legacy_missed: 18,
  kapan_precision: 0.936,
  legacy_precision: 0.652,
  kapan_recall: 0.957,
  legacy_recall: 0.741,
  kapan_f1: 0.946,
  legacy_f1: 0.694,
};

export const mockAccountProfile: AccountProfileView = {
  iban: MOCK_IBANS.STATION,
  risk_score: 0.89,
  is_flagged: true,
  flagged_at: ago(15),
  flag_reason: "İstasyon hesap kalıbı — KPN-103",
  baseline_profile: {
    avg_tx_amount: 5_200,
    avg_daily_tx_count: 2.3,
    primary_channel: "EFT",
    known_receivers: [MOCK_IBANS.RECIPIENT_1, MOCK_IBANS.RECIPIENT_2],
  },
  total_alerts: 4,
  open_alerts: 2,
  risk_history: Array.from({ length: 30 }, (_, i) => ({
    date: new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10),
    risk_score: parseFloat((0.2 + (i / 30) * 0.7 + (Math.random() - 0.5) * 0.1).toFixed(3)),
  })),
  recent_transactions: mockTransactions.slice(0, 6),
};
