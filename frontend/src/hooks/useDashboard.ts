import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { mockDashboardStats } from "@/lib/mockData";

export function useDashboard() {
  const { data: stats, isLoading, error } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api.getDashboard().catch(() => mockDashboardStats),
    initialData: mockDashboardStats,
    refetchInterval: 5_000,
  });

  return { stats, loading: isLoading, error: error?.message ?? null };
}
