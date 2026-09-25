import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { KPN_MAP, KPN_DEFINITIONS, type KPNDefinition } from "@/lib/kpnData";

/**
 * KPN kataloğu — kaynak backend'in kural motoru (/api/v1/kpn/rules).
 * lib/kpnData.ts yalnızca API'ye ulaşılamadığında devreye giren yedek.
 *
 * Katalog nadiren değişir; uzun staleTime ile tüm KpnBadge'ler tek isteği
 * paylaşır (React Query aynı queryKey'i dedupe eder).
 */
export function useKpnRules() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["kpn-rules"],
    queryFn: () => api.listKpnRules(),
    staleTime: 30 * 60_000,
    retry: 1,
  });

  const definitions: KPNDefinition[] = data
    ? data.items.map((r) => ({
        code: r.code,
        name: r.name,
        description: r.description,
        severity: r.severity,
        trigger_summary: r.trigger_summary,
        analyst_action: r.analyst_action,
      }))
    : KPN_DEFINITIONS;

  const map: Record<string, KPNDefinition> = data
    ? Object.fromEntries(definitions.map((d) => [d.code, d]))
    : KPN_MAP;

  return {
    definitions,
    map,
    isLoading,
    /** true = yedek katalog gösteriliyor. */
    isFallback: !data,
    error: error?.message ?? null,
  };
}
