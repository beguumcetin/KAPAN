/**
 * Yalnızca jüri demosu için sentetik yaptırım taraması örnekleri.
 * Gerçek kişi/kurum veya canlı yaptırım listesi verisi içermez.
 */
export type SanctionsDemoMatch = {
  id: string;
  customer: string;
  normalized_name: string;
  list_name: string;
  source: string;
  score: number;
  status: "CONFIRMED" | "REVIEW" | "CLEAR";
  matched_fields: string[];
  /** Puanın bileşenleri; gerçek listede alanların güvenilirliğiyle kalibre edilir. */
  score_components: { label: string; contribution: number }[];
  decision: string;
};

export const SANCTIONS_DEMO_MATCHES: SanctionsDemoMatch[] = [
  {
    id: "SAN-DEMO-001",
    customer: "Kuzey Yıldız Dış Ticaret A.Ş.",
    normalized_name: "KUZEY YILDIZ DIS TICARET AS",
    list_name: "Kuzey Yildiz Dis Ticaret",
    source: "BM Konsolide Liste biçimi — sentetik kayıt",
    score: 0.96,
    status: "CONFIRMED",
    matched_fields: ["Unvan", "Alias", "Kuruluş ülkesi"],
    score_components: [
      { label: "Normalize unvan", contribution: 0.62 },
      { label: "Alias", contribution: 0.22 },
      { label: "Kuruluş ülkesi", contribution: 0.12 },
    ],
    decision: "KPN-110 ile kritik inceleme açılır; uyum ekibi doğrular.",
  },
  {
    id: "SAN-DEMO-002",
    customer: "Vega Lojistik ve Danışmanlık Ltd.",
    normalized_name: "VEGA LOJISTIK VE DANISMANLIK LTD",
    list_name: "Vega Logistics",
    source: "OFAC SLS biçimi — sentetik kayıt",
    score: 0.84,
    status: "REVIEW",
    matched_fields: ["Unvan", "Ülke"],
    score_components: [
      { label: "Normalize unvan", contribution: 0.63 },
      { label: "Ülke", contribution: 0.21 },
    ],
    decision: "Olası eşleşme: analist ikinci kimlik alanını doğrular.",
  },
  {
    id: "SAN-DEMO-003",
    customer: "Mavi Rota Teknoloji A.Ş.",
    normalized_name: "MAVI ROTA TEKNOLOJI AS",
    list_name: "Mavi Route Holdings",
    source: "MASAK biçimi — sentetik kayıt",
    score: 0.41,
    status: "CLEAR",
    matched_fields: ["Kısmi unvan"],
    score_components: [
      { label: "Kısmi unvan", contribution: 0.41 },
    ],
    decision: "Eşik altında: yaptırım eşleşmesi yok, kayıt denetim izi için saklanır.",
  },
];
