import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useDataSourceStore } from "@/store/dataSourceStore";
import { useAlertStore } from "@/store/alertStore";

/**
 * API'ye ulaşılamadığında görünür. Ekranlar artık uydurma yedek veri
 * göstermiyor (kartlar "yüklenemedi" durumuna geçiyor), bu yüzden şerit
 * yalnız bağlantı sorununu bildirir. Bayrak `lib/fetchWithFallback.ts` ve
 * `store/alertStore.ts` tarafından çekilir.
 */
export default function DataSourceBanner() {
  const queryClient = useQueryClient();
  const dataSource = useDataSourceStore((s) => s.dataSource);
  const lastError = useDataSourceStore((s) => s.lastError);
  const fetchAlerts = useAlertStore((s) => s.fetchAlerts);

  if (dataSource === "live") return null;

  const retry = () => {
    // Alert'ler React Query'de değil, Zustand'da tutuluyor — ikisini de tazele.
    queryClient.invalidateQueries();
    void fetchAlerts();
  };

  return (
    <div className="flex items-center gap-3 border-b border-warning/30 bg-warning/10 px-4 py-2 text-xs text-warning">
      <AlertTriangle size={14} className="shrink-0" />
      <span className="font-medium">
        API'ye bağlanılamadı — veriler güncel değil
      </span>
      {lastError && (
        <span className="truncate font-mono text-[11px] text-warning/70">{lastError}</span>
      )}
      <button
        onClick={retry}
        className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-warning/40 px-2.5 py-1 font-medium transition-colors hover:bg-warning/15"
      >
        <RefreshCw size={12} />
        Yeniden dene
      </button>
    </div>
  );
}
