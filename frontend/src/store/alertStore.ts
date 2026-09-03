import { create } from "zustand";
import { api } from "@/lib/api";
import { mockAlerts } from "@/lib/mockData";

export interface Alert {
  id: string;
  transaction_id: string;
  kpn_code: string;
  kpn_description: string | null;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  status: "OPEN" | "INVESTIGATING" | "ESCALATED" | "CLOSED" | "FALSE_POSITIVE";
  risk_score: number;
  account_iban: string;
  shap_values: Record<string, number> | null;
  explanation: string | null;
  analyst_note: string | null;
  assigned_to: string | null;
  created_at: string;
}

interface AlertStore {
  alerts: Alert[];
  total: number;
  loading: boolean;
  error: string | null;
  selectedAlert: Alert | null;
  fetchAlerts: (params?: Record<string, string>) => Promise<void>;
  updateAlert: (id: string, patch: Partial<Alert>) => Promise<void>;
  setSelected: (alert: Alert | null) => void;
}

export const useAlertStore = create<AlertStore>((set, get) => ({
  alerts: mockAlerts as unknown as Alert[],
  total: mockAlerts.length,
  loading: false,
  error: null,
  selectedAlert: null,

  fetchAlerts: async (params) => {
    set({ loading: true, error: null });
    try {
      const data = await api.listAlerts(params) as { items: Alert[]; total: number };
      set({ alerts: data.items as Alert[], total: data.total, loading: false });
    } catch {
      set({ alerts: mockAlerts as Alert[], total: mockAlerts.length, loading: false });
    }
  },

  updateAlert: async (id, patch) => {
    try {
      await api.updateAlert(id, patch);
      set((state) => ({
        alerts: state.alerts.map((a) => a.id === id ? { ...a, ...patch } : a),
      }));
    } catch {
      set((state) => ({
        alerts: state.alerts.map((a) => a.id === id ? { ...a, ...patch } : a),
      }));
    }
  },

  setSelected: (alert) => set({ selectedAlert: alert }),
}));
