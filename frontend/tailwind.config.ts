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
        // Nötr skalayı hafifçe açtık: koyu tema korunur, ancak sunum
        // projeksiyonunda kartlar ve ikincil metinler birbirine karışmaz.
        slate: {
          50: "#f8fafc",
          100: "#edf3fb",
          200: "#dce7f5",
          300: "#c1d0e2",
          400: "#9dafc4",
          500: "#7f93ab",
          600: "#657b96",
          700: "#426783",
          800: "#294463",
          900: "#142b45",
          950: "#0a1a2c",
        },
        // ── Mevcut token'lar (korundu) ──────────────────────────────────
        brand: "#22B8F0",
        danger: "#EF4444",
        warning: "#F59E0B",
        // Afişteki neon yeşil, yalnızca olumlu durum/marka sinyali olarak kullanılır.
        safe: "#39F58A",

        // ── Risk skalası: 4 kademe ──────────────────────────────────────
        // Kullanım: text-risk-high · bg-risk-high/10 · border-risk-high/30
        risk: {
          low: "#39F58A",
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
          0: "#0a1a2c",   // sayfa zemini
          1: "#142b45",   // kart
          2: "#294463",   // kart içi yükseltilmiş blok
        },
        // ── Kenarlıklar: 2 ton ──────────────────────────────────────────
        edge: {
          DEFAULT: "#294463",
          strong: "#426783",
        },
        // ── Metin: 3 ton ────────────────────────────────────────────────
        fg: {
          DEFAULT: "#edf3fb",
          muted: "#a9b9ce",
          subtle: "#7f93ab",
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
