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

/**
 * Risk yardımcıları lib/riskPalette.ts'e taşındı — TEK KAYNAK orası.
 * Buradaki dışa aktarımlar geriye uyumluluk için yalnızca yeniden ihraçtır.
 */
export { riskLevel as riskLabel, riskColor, riskBg, riskText, riskBorder } from "@/lib/riskPalette";

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 0 || isNaN(diff)) return "—";
  if (diff < 60) return `${Math.floor(diff)}s önce`;
  if (diff < 3600) return `${Math.floor(diff / 60)}dk önce`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}sa önce`;
  return new Date(iso).toLocaleDateString("tr-TR");
}

/** İşlem zamanını demo ekranlarında göreli ifadeler yerine kesin gösterir. */
export function formatExactDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatExactTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}
