const API_BASE = import.meta.env.VITE_API_URL ?? "";
const V1 = `${API_BASE}/api/v1`;

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${V1}${path}`, {
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error((detail as { detail?: string }).detail ?? "API error");
  }
  return res.json() as Promise<T>;
}

export const api = {
  // Transactions
  analyzeTransaction: (body: unknown) =>
    request("/transactions/analyze", { method: "POST", body: JSON.stringify(body) }),
  listTransactions: (params?: Record<string, string>) =>
    request(`/transactions/?${new URLSearchParams(params)}`),
  getTransaction: (id: string) => request(`/transactions/${id}`),

  // Alerts
  listAlerts: (params?: Record<string, string>) =>
    request(`/alerts/?${new URLSearchParams(params)}`),
  getAlert: (id: string) => request(`/alerts/${id}`),
  updateAlert: (id: string, body: unknown) =>
    request(`/alerts/${id}/status`, { method: "PATCH", body: JSON.stringify(body) }),
  getAlertStats: () => request("/alerts/stats"),

  // Accounts
  listAccounts: (params?: Record<string, string>) =>
    request(`/accounts/?${new URLSearchParams(params)}`),
  getAccount: (iban: string) => request(`/accounts/${iban}`),
  getAccountProfile: (iban: string) => request(`/accounts/${iban}/profile`),
  getAccountGraph: (iban: string, radius = 2) =>
    request(`/accounts/${iban}/graph?radius=${radius}`),
  createCase: (iban: string, body: unknown) =>
    request(`/accounts/${iban}/cases`, { method: "POST", body: JSON.stringify(body) }),

  // Analytics
  getDashboard: () => request("/analytics/dashboard"),
  getTimeseries: (hours = 24) => request(`/analytics/timeseries?hours=${hours}`),
  getShadowComparison: () => request("/analytics/shadow-comparison"),

  // Simulation
  runSimulation: (body: unknown) =>
    request("/simulation/run", { method: "POST", body: JSON.stringify(body) }),
};
