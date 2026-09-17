/**
 * Risk → renk eşlemesinin TEK KAYNAĞI.
 *
 * Daha önce bu eşleme üç yerde bağımsız tanımlıydı (lib/utils.ts,
 * NetworkGraph.NODE_COLOR, AlertsPage.SEVERITY_BORDER) ve birbirinden
 * ayrışmıştı. Yeni bir risk rengi gerekiyorsa burada tanımlanır.
 *
 * Kural: renk yalnızca risk/severity seviyesi taşır. Nötr yüzey/kenarlık/metin
 * için CHART sabitlerini veya Tailwind surface/edge/fg token'larını kullanın.
 *
 * SVG tüketicileri (D3, Recharts) `var(--color-*)` string'i alır — tarayıcı
 * bunu SVG attribute'unda çözer, böylece hex değerleri yalnızca index.css ve
 * tailwind.config.ts içinde kalır.
 */

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

/** Backend ile aynı eşikler — aml_engine._severity() (0.85 / 0.60 / 0.30). */
export const RISK_THRESHOLDS = {
  CRITICAL: 0.85,
  HIGH: 0.60,
  MEDIUM: 0.30,
} as const;

/** Renk körlüğü ve projeksiyonda renk kayması için metin etiketi zorunlu. */
export const RISK_LABEL_TR: Record<RiskLevel, string> = {
  LOW: "DÜŞÜK",
  MEDIUM: "ORTA",
  HIGH: "YÜKSEK",
  CRITICAL: "KRİTİK",
};

export function riskLevel(score: number | null | undefined): RiskLevel {
  const s = score ?? 0;
  if (s >= RISK_THRESHOLDS.CRITICAL) return "CRITICAL";
  if (s >= RISK_THRESHOLDS.HIGH) return "HIGH";
  if (s >= RISK_THRESHOLDS.MEDIUM) return "MEDIUM";
  return "LOW";
}

/** Backend severity string'ini seviyeye çevirir; bilinmeyen değer LOW sayılır. */
export function severityLevel(severity: string | null | undefined): RiskLevel {
  const s = (severity ?? "").toUpperCase();
  return s === "CRITICAL" || s === "HIGH" || s === "MEDIUM" ? s : "LOW";
}

// ── Renk erişimi ──────────────────────────────────────────────────────────────

const LEVEL_VAR: Record<RiskLevel, string> = {
  LOW: "--color-risk-low",
  MEDIUM: "--color-risk-medium",
  HIGH: "--color-risk-high",
  CRITICAL: "--color-risk-critical",
};

/** SVG/inline style için renk. Hex değil, çözülmüş CSS değişkeni referansı. */
export function levelColor(level: RiskLevel): string {
  return `var(${LEVEL_VAR[level]})`;
}

export function riskColor(score: number | null | undefined): string {
  return levelColor(riskLevel(score));
}

export function severityColor(severity: string | null | undefined): string {
  return levelColor(severityLevel(severity));
}

// ── Tailwind sınıf yardımcıları ───────────────────────────────────────────────

const LEVEL_CLASS: Record<
  RiskLevel,
  { text: string; bg: string; border: string; badge: string }
> = {
  LOW: {
    text: "text-risk-low",
    bg: "bg-risk-low/10 text-risk-low border border-risk-low/30",
    border: "border-risk-low",
    // Rozet: gövde metninden daha yüksek kontrast — seviye uzaktan okunmalı.
    badge: "bg-risk-low/20 text-risk-low border border-risk-low/50 font-semibold",
  },
  MEDIUM: {
    text: "text-risk-medium",
    bg: "bg-risk-medium/10 text-risk-medium border border-risk-medium/30",
    border: "border-risk-medium",
    // Rozet: gövde metninden daha yüksek kontrast — seviye uzaktan okunmalı.
    badge: "bg-risk-medium/20 text-risk-medium border border-risk-medium/50 font-semibold",
  },
  HIGH: {
    text: "text-risk-high",
    bg: "bg-risk-high/10 text-risk-high border border-risk-high/30",
    border: "border-risk-high",
    // Rozet: gövde metninden daha yüksek kontrast — seviye uzaktan okunmalı.
    badge: "bg-risk-high/20 text-risk-high border border-risk-high/50 font-semibold",
  },
  CRITICAL: {
    text: "text-risk-critical",
    bg: "bg-risk-critical/10 text-risk-critical border border-risk-critical/30",
    border: "border-risk-critical",
    // Rozet: gövde metninden daha yüksek kontrast — seviye uzaktan okunmalı.
    badge: "bg-risk-critical/20 text-risk-critical border border-risk-critical/50 font-semibold",
  },
};

export function riskText(score: number | null | undefined): string {
  return LEVEL_CLASS[riskLevel(score)].text;
}

export function riskBg(score: number | null | undefined): string {
  return LEVEL_CLASS[riskLevel(score)].bg;
}

export function riskBorder(score: number | null | undefined): string {
  return LEVEL_CLASS[riskLevel(score)].border;
}

export function severityBg(severity: string | null | undefined): string {
  return LEVEL_CLASS[severityLevel(severity)].bg;
}

/** Severity rozeti — renk TAŞIR, riskPalette tek kaynağından gelir. */
export function severityBadge(severity: string | null | undefined): string {
  return LEVEL_CLASS[severityLevel(severity)].badge;
}

export function severityBorder(severity: string | null | undefined): string {
  return LEVEL_CLASS[severityLevel(severity)].border;
}

// ── Grafik paleti ─────────────────────────────────────────────────────────────

/**
 * Grafikler tek vurgu rengi + gri tonlarıyla çizilir. Seriler renkle değil
 * konum/etiketle ayrışır; renk yalnızca risk taşıdığında devreye girer.
 */
export const CHART = {
  accent: "var(--color-accent)",
  grid: "var(--color-edge)",
  axis: "var(--color-fg-subtle)",
  axisLine: "var(--color-edge-strong)",
  neutral: "var(--color-fg-subtle)",
  neutralStrong: "var(--color-fg-muted)",
  tooltipBg: "var(--color-surface-1)",
  tooltipBorder: "var(--color-edge-strong)",
  tooltipLabel: "var(--color-fg-muted)",
  surface: "var(--color-surface-2)",
  fg: "var(--color-fg)",
} as const;
