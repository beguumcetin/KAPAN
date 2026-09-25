import type {
  HealthResponse,
  WatchlistCreate,
  WatchlistEntry,
  WatchlistResponse,
  AccountListResponse,
  AccountProfileResponse,
  AccountRead,
  AlertListResponse,
  AlertRead,
  AlertStatsResponse,
  AlertUpdate,
  CaseCreate,
  CaseDetail,
  CaseListResponse,
  CaseRead,
  CaseUpdate,
  DashboardStats,
  KpnRulesResponse,
  ModelMetrics,
  NetworkResponse,
  ShadowComparison,
  SimulationRequest,
  SimulationResult,
  TimeSeriesPoint,
  TransactionListResponse,
  TransactionRead,
  TransactionScoreResponse,
} from "@/types/api";

const API_BASE = import.meta.env.VITE_API_URL ?? "";
const V1 = `${API_BASE}/api/v1`;

/** HTTP durum kodunu taşıyan hata — 404'ü "veri yok"tan ayırt edebilmek için. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, options?: RequestInit, base: string = V1): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({ detail: res.statusText }));
    throw new ApiError(
      (detail as { detail?: string }).detail ?? "API error",
      res.status,
    );
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const api = {
  // Sağlık ucu /api/v1 altında değil.
  getHealth: () => request<HealthResponse>("/health", undefined, API_BASE),
  // Transactions
  analyzeTransaction: (body: unknown) =>
    request<TransactionScoreResponse>("/transactions/analyze", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listTransactions: (params?: Record<string, string>) =>
    request<TransactionListResponse>(`/transactions/?${new URLSearchParams(params)}`),
  getTransaction: (id: string) => request<TransactionRead>(`/transactions/${id}`),

  // Alerts
  listAlerts: (params?: Record<string, string>) =>
    request<AlertListResponse>(`/alerts/?${new URLSearchParams(params)}`),
  getAlert: (id: string) => request<AlertRead>(`/alerts/${id}`),
  updateAlert: (id: string, body: AlertUpdate) =>
    request<AlertRead>(`/alerts/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  getAlertStats: () => request<AlertStatsResponse>("/alerts/stats"),

  // Accounts
  listAccounts: (params?: Record<string, string>) =>
    request<AccountListResponse>(`/accounts/?${new URLSearchParams(params)}`),
  getAccount: (iban: string) => request<AccountRead>(`/accounts/${iban}`),
  getAccountProfile: (iban: string) =>
    request<AccountProfileResponse>(`/accounts/${iban}/profile`),
  getAccountGraph: (iban: string, radius = 2, hours = 24) =>
    request<NetworkResponse>(`/accounts/${iban}/graph?radius=${radius}&hours=${hours}`),
  getGlobalGraph: (scope: "all" | "risky" = "all", hours = 24) =>
    request<NetworkResponse>(`/accounts/graph/global?scope=${scope}&hours=${hours}`),
  createCase: (iban: string, body: CaseCreate) =>
    request<CaseRead>(`/accounts/${iban}/cases`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // Cases
  listCases: (params?: Record<string, string>) =>
    request<CaseListResponse>(`/cases/?${new URLSearchParams(params)}`),
  getCase: (caseId: string, hops = 2) =>
    request<CaseDetail>(`/cases/${caseId}?hops=${hops}`),
  updateCase: (caseId: string, body: CaseUpdate) =>
    request<CaseDetail>(`/cases/${caseId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  // KPN kural kataloğu — frontend kopyası değil, kural motorunun kendisi.
  listKpnRules: () => request<KpnRulesResponse>("/kpn/rules"),

  // İzleme listesi (KPN-110)
  listWatchlist: () => request<WatchlistResponse>("/watchlist/"),
  getWatchlistEntry: (iban: string) => request<WatchlistEntry>(`/watchlist/${iban}`),
  addToWatchlist: (body: WatchlistCreate) =>
    request<WatchlistEntry>("/watchlist/", { method: "POST", body: JSON.stringify(body) }),
  removeFromWatchlist: (iban: string) =>
    request<void>(`/watchlist/${iban}`, { method: "DELETE" }),

  // Analytics
  getDashboard: () => request<DashboardStats>("/analytics/dashboard"),
  getTimeseries: (hours = 24) =>
    request<TimeSeriesPoint[]>(`/analytics/timeseries?hours=${hours}`),
  getShadowComparison: () => request<ShadowComparison>("/analytics/shadow-comparison"),
  getModelMetrics: () => request<ModelMetrics>("/analytics/model-metrics"),

  // Simulation
  runSimulation: (body: SimulationRequest) =>
    request<SimulationResult>("/simulation/run", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
