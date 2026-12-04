import { ApiError } from "@/lib/api";
import { useDataSourceStore, type DataSource } from "@/store/dataSourceStore";

export interface DataResult<T> {
  /** Boş yanıtta `emptyValue`, hatada demo yedeği, aksi halde canlı veri. */
  data: T;
  /** Sunucu cevap verdi ama içerik yok — hata DEĞİL. */
  isEmpty: boolean;
  source: DataSource;
  error: string | null;
}

/**
 * Yaygın API şekilleri için boşluk kuralı. Çağrı yerinde tekrar edilmesin diye
 * burada duruyor: dizi, `{items: []}`, `{nodes: []}` ve null/undefined boş sayılır.
 * Sayısal özet nesneleri (ör. dashboard) boş sayılmaz — sıfır da geçerli bir
 * canlı değerdir ve öyle gösterilir.
 */
function isEmptyPayload(value: unknown): boolean {
  if (value == null) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.items)) return record.items.length === 0;
    if (Array.isArray(record.nodes)) return record.nodes.length === 0;
  }
  return false;
}

/**
 * Üç durumu ayırır:
 *   istek hatası    → demo yedeği + `dataSource: "mock"` (Layout'ta şerit çıkar)
 *   boş ama başarılı → `isEmpty: true`, yedek YOK, şerit YOK (EmptyState göster)
 *   dolu            → canlı veri
 *
 * Yeni ekranlarda demo yedeği vermeyin: `fallback` yerine `emptyValue` ile
 * çağırıp hata durumunu ErrorState ile gösterin.
 */
export async function fetchWithFallback<T>(
  endpoint: string,
  fetcher: () => Promise<T>,
  options: { fallback: T; emptyValue?: T },
): Promise<DataResult<T>> {
  const { reportSuccess, reportFailure } = useDataSourceStore.getState();
  try {
    const data = await fetcher();
    // Sunucu cevap verdi: bağlantı sağlam, şerit çıkmamalı.
    reportSuccess(endpoint);
    if (isEmptyPayload(data)) {
      return {
        data: options.emptyValue ?? data,
        isEmpty: true,
        source: "live",
        error: null,
      };
    }
    return { data, isEmpty: false, source: "live", error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // 404 bir bağlantı arızası değil, "böyle bir kayıt yok" demek. Boş
    // veritabanında hesap profili 404 döner; buna demo yedeği + "API'ye
    // bağlanılamadı" şeridi göstermek yanlış bilgi olurdu.
    if (err instanceof ApiError && err.status === 404) {
      reportSuccess(endpoint);
      return {
        data: options.emptyValue ?? options.fallback,
        isEmpty: true,
        source: "live",
        error: null,
      };
    }
    reportFailure(endpoint, message);
    return { data: options.fallback, isEmpty: false, source: "mock", error: message };
  }
}
