import { create } from "zustand";
import { api } from "@/lib/api";
import { toAlertViews } from "@/lib/adapters";
import { useDataSourceStore } from "@/store/dataSourceStore";
import type { AlertUpdate } from "@/types/api";
import type { AlertView } from "@/types/view";

/** Ekranların kullandığı alert biçimi — bkz. types/view.ts */
export type Alert = AlertView;

interface AlertStore {
  alerts: Alert[];
  total: number;
  loading: boolean;
  error: string | null;
  selectedAlert: Alert | null;
  fetchAlerts: (params?: Record<string, string>) => Promise<void>;
  updateAlert: (id: string, patch: AlertUpdate) => Promise<void>;
  setSelected: (alert: Alert | null) => void;
  clearError: () => void;
}

const ENDPOINT = "alerts";

export const useAlertStore = create<AlertStore>((set, get) => ({
  // Boş başlar. API hatasında da boş kalır — uydurma veri gösterilmez.
  alerts: [],
  total: 0,
  loading: false,
  error: null,
  selectedAlert: null,

  fetchAlerts: async (params) => {
    set({ loading: true, error: null });
    try {
      const data = await api.listAlerts(params);
      set({ alerts: toAlertViews(data), total: data.total, loading: false });
      useDataSourceStore.getState().reportSuccess(ENDPOINT);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Uydurma yedek yok: liste boşalır, error alanı ekrana hata gösterir.
      set({ alerts: [], total: 0, loading: false, error: message });
      useDataSourceStore.getState().reportFailure(ENDPOINT, message);
    }
  },

  updateAlert: async (id, patch) => {
    const previous = get().alerts;
    // Optimistic update — hata olursa aşağıda geri alınır.
    set((state) => ({
      alerts: state.alerts.map((a) => (a.id === id ? { ...a, ...patch } : a)),
      error: null,
    }));
    try {
      await api.updateAlert(id, patch);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ alerts: previous, error: `Alert güncellenemedi: ${message}` });
    }
  },

  setSelected: (alert) => set({ selectedAlert: alert }),
  clearError: () => set({ error: null }),
}));
