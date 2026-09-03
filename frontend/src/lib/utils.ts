import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function maskIban(iban: string | null | undefined): string {
  if (!iban) return "—";
  if (iban.length < 10) return iban;
  return iban.slice(0, 6) + "****" + iban.slice(-4);
}

export function formatTRY(amount: number | null | undefined): string {
  return new Intl.NumberFormat("tr-TR", {
    style: "currency", currency: "TRY", maximumFractionDigits: 0,
  }).format(amount ?? 0);
}

export function formatNum(n: number | null | undefined): string {
  return new Intl.NumberFormat("tr-TR").format(n ?? 0);
}

export function riskLabel(score: number | null | undefined): "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" {
  const s = score ?? 0;
  if (s < 0.3) return "LOW";
  if (s < 0.6) return "MEDIUM";
  if (s < 0.85) return "HIGH";
  return "CRITICAL";
}

export function riskColor(score: number | null | undefined): string {
  const s = score ?? 0;
  if (s < 0.3) return "#10B981";
  if (s < 0.6) return "#F59E0B";
  if (s < 0.85) return "#F97316";
  return "#EF4444";
}

export function riskBg(score: number | null | undefined): string {
  const s = score ?? 0;
  if (s < 0.3) return "bg-safe/10 text-safe border-safe/30";
  if (s < 0.6) return "bg-warning/10 text-warning border-warning/30";
  if (s < 0.85) return "bg-orange-500/10 text-orange-400 border-orange-500/30";
  return "bg-danger/10 text-danger border-danger/30";
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 0 || isNaN(diff)) return "—";
  if (diff < 60) return `${Math.floor(diff)}s önce`;
  if (diff < 3600) return `${Math.floor(diff / 60)}dk önce`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}sa önce`;
  return new Date(iso).toLocaleDateString("tr-TR");
}
