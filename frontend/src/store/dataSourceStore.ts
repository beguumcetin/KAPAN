import { create } from "zustand";

/**
 * Ekranda canlı veri mi yoksa demo yedeği mi gösterildiğini izler.
 *
 * Her API çağrısı bir etiketle (`endpoint`) sonucunu bildirir. Tek bir çağrı
 * bile yedeğe düştüyse bayrak "mock" olur ve Layout'taki şerit görünür.
 */

export type DataSource = "live" | "mock";

interface DataSourceState {
  dataSource: DataSource;
  /** Şu anda yedeğe düşmüş endpoint etiketleri. */
  failures: string[];
  lastError: string | null;
  reportSuccess: (endpoint: string) => void;
  reportFailure: (endpoint: string, message: string) => void;
  reset: () => void;
}

export const useDataSourceStore = create<DataSourceState>((set) => ({
  dataSource: "live",
  failures: [],
  lastError: null,

  reportSuccess: (endpoint) =>
    set((state) => {
      if (!state.failures.includes(endpoint)) return state;
      const failures = state.failures.filter((e) => e !== endpoint);
      return {
        failures,
        dataSource: failures.length ? "mock" : "live",
        lastError: failures.length ? state.lastError : null,
      };
    }),

  reportFailure: (endpoint, message) =>
    set((state) => {
      const failures = state.failures.includes(endpoint)
        ? state.failures
        : [...state.failures, endpoint];
      return { failures, dataSource: "mock", lastError: message };
    }),

  reset: () => set({ dataSource: "live", failures: [], lastError: null }),
}));
