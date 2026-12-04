export type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface KPNDefinition {
  code: string;
  name: string;
  description: string;
  severity: Severity;
  trigger_summary?: string;
  analyst_action?: string;
}

export const KPN_DEFINITIONS: KPNDefinition[] = [
  {
    code: "KPN-101",
    name: "Gece Yarısı Anomalisi",
    description: "02:00-05:00 saatleri arasında günlük ortalamanın üzerinde hacimli fon akışı",
    severity: "MEDIUM",
  },
  {
    code: "KPN-102",
    name: "Yıldız Topolojisi / Fan-In",
    description: "Merkezi hesaba çok sayıda küçük transfer — olası kara para aracı hesabı (money mule)",
    severity: "HIGH",
  },
  {
    code: "KPN-103",
    name: "İstasyon Hesap",
    description: "Gelen fonun ≥90'ı 15 dakika içinde çıkıyor — transit geçiş hesabı",
    severity: "HIGH",
  },
  {
    code: "KPN-104",
    name: "Smurfing Deseni",
    description: "BDDK raporlama eşiği altında parçalanmış transferler — yapısal bölme (structuring)",
    severity: "HIGH",
  },
  {
    code: "KPN-105",
    name: "Hız Anomalisi",
    description: "Kısa sürede yoğun işlem hareketi — burst pattern, hesap normalinden hızlı hareket ediyor",
    severity: "MEDIUM",
  },
  {
    code: "KPN-106",
    name: "Davranışsal Sapma",
    description: "Hesabın geçmiş profiliyle tutarsız tutar veya alışılmadık kanal kullanımı",
    severity: "MEDIUM",
  },
  {
    code: "KPN-107",
    name: "Yüksek Riskli Karşı Taraf",
    description: "Daha önce AML uyarısı almış hesapla gerçekleştirilen işlem",
    severity: "HIGH",
  },
  {
    code: "KPN-108",
    name: "Ağ Merkeziliği — Transit Hub",
    description: "Yüksek betweenness centrality — işlem ağında kritik köprü konumu, çok sayıda akış bu hesap üzerinden geçiyor",
    severity: "MEDIUM",
  },
  {
    code: "KPN-110",
    name: "İzleme Listesi Eşleşmesi",
    description: "Gönderen veya alıcı IBAN iç izleme listesinde — model skorundan bağımsız zorunlu inceleme",
    severity: "CRITICAL",
  },
  {
    code: "KPN-999",
    name: "Kritik Risk Skoru",
    description: "Model risk skoru 0.95 eşiğini aştı — acil insan incelemesi gerektirir",
    severity: "CRITICAL",
  },
];

export const KPN_MAP: Record<string, KPNDefinition> = Object.fromEntries(
  KPN_DEFINITIONS.map((d) => [d.code, d])
);
