import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Search, RefreshCw } from "lucide-react";
import NetworkGraph from "@/components/NetworkGraph";
import type { GraphNode } from "@/types/api";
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

export default function Graph() {
  const { iban: paramIban } = useParams();
  const navigate = useNavigate();
  const [searchIban, setSearchIban] = useState(paramIban ?? DEFAULT_IBAN);
  const [activeIban, setActiveIban] = useState(paramIban ?? DEFAULT_IBAN);
  const [radius, setRadius] = useState(2);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);

  const { data: graphData, isLoading, refetch } = useQuery({
    queryKey: ["graph", activeIban, radius],
    queryFn: () =>
      fetchWithFallback(
        "accounts/graph",
        async () => toNetworkGraphView(await api.getAccountGraph(activeIban, radius)),
        { fallback: mockNetworkGraph, emptyValue: emptyNetworkGraphView },
      ),
  });

  const g = graphData?.data ?? emptyNetworkGraphView;
  const graphEmpty = graphData?.isEmpty ?? false;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveIban(searchIban.trim());
    navigate(`/graph/${searchIban.trim()}`);
  };

  return (
    <div className="flex h-full">
      {/* Graph Area */}
      <div className="flex-1 flex flex-col">
        {/* Toolbar */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800 bg-slate-950">
          <form onSubmit={handleSearch} className="flex items-center gap-2 flex-1 max-w-lg">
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
          </form>
          <div className="flex items-center gap-2 text-sm text-slate-400">
            <span>Radius:</span>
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
          </div>
          <Button variant="ghost" size="sm" onClick={() => refetch()}>
            <RefreshCw size={14} className={isLoading ? "animate-spin" : ""} />
          </Button>
          <div className="text-xs text-slate-500">
            {g.nodes.length} hesap · {g.links.length} bağlantı
          </div>
        </div>

        {/* D3 Canvas */}
        <div className="flex-1 bg-slate-950" style={{ minHeight: 0 }}>
          {isLoading ? (
            <div className="flex items-center justify-center h-full text-slate-500 text-sm">
              Graf yükleniyor…
            </div>
          ) : graphEmpty ? (
            <div className="flex h-full items-center justify-center p-8">
              <EmptyState
                title="Bu IBAN için işlem bulunamadı"
                hint="Hesabın son 1000 işlemi içinde kayıt yok. Farklı bir IBAN arayın ya da demo senaryosunu başlatın."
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
