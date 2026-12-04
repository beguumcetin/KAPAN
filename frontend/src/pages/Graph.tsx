import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Search, RefreshCw } from "lucide-react";
import NetworkGraph from "@/components/NetworkGraph";
import type { GraphLink, GraphNode, NetworkResponse } from "@/types/api";
import NodePanel from "@/components/NodePanel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { mockNetworkGraph } from "@/lib/mockData";
import { api } from "@/lib/api";
import { fetchWithFallback } from "@/lib/fetchWithFallback";
import { toNetworkGraphView } from "@/lib/adapters";
import { emptyNetworkGraphView } from "@/lib/emptyViews";
import { EmptyState } from "@/components/ui/empty-state";

/** Demo senaryosunun ana hesabı — mock IBAN'lar veritabanında yok. */
const DEFAULT_IBAN = "TR330006200519786457000001";

/** Eski backend süreci global endpoint'i henüz yüklemediyse mevcut hesap
 * grafikleri birleştirilerek aynı görünüm korunur. */
async function aggregateAccountGraphs(scope: "all" | "risky"): Promise<NetworkResponse> {
  const accounts = (await api.listAccounts({ size: "50", ...(scope === "risky" ? { min_risk: "0.6" } : {}) })).items;
  const responses = await Promise.all(
    accounts.slice(0, 20).map((account) => api.getAccountGraph(account.iban, 1, 24).catch(() => null)),
  );
  const nodes = new Map<string, GraphNode>();
  const links = new Map<string, GraphLink>();
  for (const response of responses) {
    if (!response) continue;
    for (const node of response.nodes) nodes.set(node.id, node);
    for (const link of response.links) {
      const source = typeof link.source === "string" ? link.source : String(link.source);
      const target = typeof link.target === "string" ? link.target : String(link.target);
      links.set(`${source}:${target}`, link);
    }
  }
  return { account_iban: scope.toUpperCase(), radius: 0, nodes: [...nodes.values()], links: [...links.values()] };
}

export default function Graph() {
  const { iban: paramIban } = useParams();
  const navigate = useNavigate();
  const [searchIban, setSearchIban] = useState(paramIban ?? DEFAULT_IBAN);
  const [activeIban, setActiveIban] = useState(paramIban ?? DEFAULT_IBAN);
  const [radius, setRadius] = useState(2);
  const [graphMode, setGraphMode] = useState<"account" | "risky" | "all">(paramIban ? "account" : "risky");
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);

  const { data: riskyAccounts } = useQuery({
    queryKey: ["graph-risky-accounts"],
    queryFn: () => api.listAccounts({ size: "100", min_risk: "0.6" }),
    staleTime: 60_000,
  });

  const { data: graphData, isLoading, refetch } = useQuery({
    queryKey: ["graph", graphMode, activeIban, radius],
    queryFn: () =>
      fetchWithFallback(
        "accounts/graph",
        async () => {
          if (graphMode === "account") return toNetworkGraphView(await api.getAccountGraph(activeIban, radius, 24));
          try {
            const global = await api.getGlobalGraph(graphMode, 24);
            return toNetworkGraphView(global.nodes.length ? global : await aggregateAccountGraphs(graphMode));
          } catch {
            return toNetworkGraphView(await aggregateAccountGraphs(graphMode));
          }
        },
        { fallback: mockNetworkGraph, emptyValue: emptyNetworkGraphView },
      ),
  });

  const g = graphData?.data ?? emptyNetworkGraphView;
  const graphEmpty = graphData?.isEmpty ?? false;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveIban(searchIban.trim());
    setGraphMode("account");
    navigate(`/graph/${searchIban.trim()}`);
  };

  return (
    <div className="flex h-full bg-surface-0 p-6 animate-fade-in">
      {/* Graph Area */}
      <div className="flex-1 flex min-w-0 flex-col overflow-hidden rounded-2xl border border-edge bg-surface-1 shadow-2xl shadow-slate-950/20">
        {/* Toolbar */}
        <div className="border-b border-edge bg-slate-950/60 px-5 py-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-fg">İşlem Ağı ve Para Akışı</h1>
              <p className="mt-1 text-xs text-fg-muted">
                Hesaplar arası ilişkiler; düğüm büyüklüğü ağ merkeziliğini, renk risk seviyesini gösterir.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] font-medium">
              <span className="rounded-full border border-edge bg-surface-1 px-2.5 py-1 text-fg-muted">{g.nodes.length} hesap</span>
              <span className="rounded-full border border-edge bg-surface-1 px-2.5 py-1 text-fg-muted">{g.links.length} bağlantı</span>
              <span className="rounded-full border border-brand/30 bg-brand/10 px-2.5 py-1 text-brand">Betweenness: köprü rolü</span>
            </div>
          </div>
          <div className="mb-3 rounded-lg border border-edge/70 bg-slate-900/40 px-3 py-2 text-[11px] text-fg-subtle">
            {graphMode === "all"
              ? "Genel ağ · son 24 saat · görünürlük sınırı: en fazla 500 bağlantı"
              : graphMode === "risky"
                ? "Riskli hesap ağı · son 24 saat · eşik: risk ≥ %60"
                : `Hesap çevresi · son 24 saat · derinlik ${radius}`}
          </div>
          <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-edge bg-surface-1 p-1 text-xs">
            {([["risky", "Riskli hesaplar"], ["all", "Tüm ağ"], ["account", "Tek hesap"]] as const).map(([mode, label]) => (
              <button key={mode} onClick={() => setGraphMode(mode)} className={`rounded-md px-2.5 py-1.5 transition-colors ${graphMode === mode ? "bg-brand text-white" : "text-fg-muted hover:bg-slate-800"}`}>{label}</button>
            ))}
          </div>
          {graphMode === "account" && <form onSubmit={handleSearch} className="flex items-center gap-2 flex-1 min-w-[260px] max-w-lg">
            <Input
              placeholder="IBAN gir (TR...)"
              value={searchIban}
              onChange={(e) => setSearchIban(e.target.value)}
              className="font-mono text-sm"
            />
            <Button type="submit" variant="primary" size="sm">
              <Search size={14} />
              Ara
            </Button>
          </form>}
          {graphMode === "risky" && (
            <select value={activeIban} onChange={(e) => { setActiveIban(e.target.value); setGraphMode("account"); navigate(`/graph/${e.target.value}`); }} className="max-w-xs rounded-lg border border-edge bg-surface-1 px-3 py-2 text-xs text-fg-muted">
              <option value={activeIban}>Riskli hesap seç…</option>
              {(riskyAccounts?.items ?? []).map((account) => <option key={account.iban} value={account.iban}>{account.iban.slice(-10)} · %{Math.round(account.risk_score * 100)}</option>)}
            </select>
          )}
          {graphMode === "account" && <div className="flex items-center gap-2 text-sm text-fg-muted">
            <span>Derinlik:</span>
            {[1, 2, 3].map((r) => (
              <button
                key={r}
                onClick={() => setRadius(r)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  radius === r ? "bg-brand text-white" : "bg-slate-800 text-slate-400 hover:bg-slate-700"
                }`}
              >
                {r}
              </button>
            ))}
          </div>}
          <Button variant="ghost" size="sm" onClick={() => refetch()}>
            <RefreshCw size={14} className={isLoading ? "animate-spin" : ""} />
          </Button>
          <div className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-fg-subtle">
            {[['Düşük', 'bg-risk-low'], ['Orta', 'bg-risk-medium'], ['Yüksek', 'bg-risk-high'], ['Kritik', 'bg-risk-critical']].map(([label, tone]) => (
              <span key={label} className="inline-flex items-center gap-1.5"><i className={`h-2 w-2 rounded-full ${tone}`} />{label}</span>
            ))}
          </div>
          </div>
        </div>

        {/* D3 Canvas */}
        <div className="flex-1 bg-slate-950/50" style={{ minHeight: 0 }}>
          {isLoading ? (
            <div className="flex items-center justify-center h-full text-slate-500 text-sm">
              Graf yükleniyor…
            </div>
          ) : graphEmpty ? (
            <div className="flex h-full items-center justify-center p-8">
              <EmptyState
                title={graphMode === "account" ? "Bu IBAN için işlem bulunamadı" : "Bu pencerede ağ verisi yok"}
                hint={graphMode === "account" ? "Hesabın son 24 saatlik işlem penceresinde kayıt yok. Farklı bir IBAN arayın ya da demo senaryosunu başlatın." : "Son 24 saat için işlem kaydı bulunmuyor. Demo senaryosunu başlatın veya tek hesap görünümünü deneyin."}
              />
            </div>
          ) : (
            <NetworkGraph
              nodes={g.nodes}
              links={g.links}
              onNodeClick={setSelectedNode}
              selectedId={selectedNode?.id}
            />
          )}
        </div>
      </div>

      {/* Side Panel */}
      <div className={`transition-all duration-300 ${selectedNode ? "w-72" : "w-0 overflow-hidden"}`}>
        {selectedNode && (
          <NodePanel node={selectedNode} onClose={() => setSelectedNode(null)} />
        )}
      </div>
    </div>
  );
}
