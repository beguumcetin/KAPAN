import type { Config } from "tailwindcss";

/**
 * Renk token'ları — TEK KAYNAK.
 *
 * Kural: renk yalnızca risk/severity seviyesi taşır. Diğer her şey nötr
 * (surface / edge / fg skalaları). Yeni bir renk eklemeden önce mevcut
 * token'lardan biri işi görüyor mu diye bakın.
 *
 * Buradaki hex değerlerinin CSS değişkeni karşılıkları src/index.css içinde
 * tanımlıdır — D3 ve Recharts onları `var(--color-*)` ile okur
 * (bkz. src/lib/riskPalette.ts). İkisi birlikte güncellenmeli.
 */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
      },
      colors: {
        // ── Mevcut token'lar (korundu) ──────────────────────────────────
        brand: "#0EA5E9",
        danger: "#EF4444",
        warning: "#F59E0B",
        safe: "#10B981",

        // ── Risk skalası: 4 kademe ──────────────────────────────────────
        // Kullanım: text-risk-high · bg-risk-high/10 · border-risk-high/30
        risk: {
          low: "#10B981",
          medium: "#F59E0B",
          high: "#F97316",      // eskiden Tailwind'de karşılığı olmayan turuncu
          critical: "#EF4444",
        },
        // Tint varyantları — opaklık modifier'ı kullanılamayan yerler için
        "risk-surface": {
          low: "rgba(16,185,129,0.10)",
          medium: "rgba(245,158,11,0.10)",
          high: "rgba(249,115,22,0.10)",
          critical: "rgba(239,68,68,0.10)",
        },
        "risk-edge": {
          low: "rgba(16,185,129,0.30)",
          medium: "rgba(245,158,11,0.30)",
          high: "rgba(249,115,22,0.30)",
          critical: "rgba(239,68,68,0.30)",
        },

        // ── Nötr yüzeyler: 3 katman ─────────────────────────────────────
        surface: {
          0: "#020617",   // sayfa zemini
          1: "#0f172a",   // kart
          2: "#1e293b",   // kart içi yükseltilmiş blok
        },
        // ── Kenarlıklar: 2 ton ──────────────────────────────────────────
        edge: {
          DEFAULT: "#1e293b",
          strong: "#334155",
        },
        // ── Metin: 3 ton ────────────────────────────────────────────────
        fg: {
          DEFAULT: "#e2e8f0",
          muted: "#94a3b8",
          subtle: "#64748b",
        },
      },
      keyframes: {
        "fade-in": { from: { opacity: "0", transform: "translateY(4px)" }, to: { opacity: "1", transform: "translateY(0)" } },
        "slide-in": { from: { transform: "translateX(100%)" }, to: { transform: "translateX(0)" } },
        shimmer: { "100%": { transform: "translateX(100%)" } },
      },
      animation: {
        "fade-in": "fade-in 0.2s ease-out",
        "slide-in": "slide-in 0.25s ease-out",
        shimmer: "shimmer 1.5s infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;
