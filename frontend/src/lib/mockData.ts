// Demo yedeği — API'ye ulaşılamadığında gösterilir.
// Tip anotasyonları types/view.ts'ten gelir: canlı veri ile demo verisi aynı
// sözleşmeye uymak zorunda, ayrışırlarsa tsc hata verir.

import type {
  NetworkGraphView,
  ShadowComparisonView,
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

