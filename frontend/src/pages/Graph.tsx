import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Search, Lock, ExternalLink, RefreshCw } from "lucide-react";
import NetworkGraph, { type GraphNode, type GraphLink } from "@/components/NetworkGraph";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, KpnBadge, SeverityBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { mockNetworkGraph, MOCK_IBANS } from "@/lib/mockData";
import { api } from "@/lib/api";
import { maskIban, formatTRY, riskColor, riskLabel } from "@/lib/utils";
import { useNavigate as useNav } from "react-router-dom";

function NodePanel({ node, onClose }: { node: GraphNode; onClose: () => void }) {
  const navigate = useNavigate();
  const color = riskColor(node.risk_score);
  const label = riskLabel(node.risk_score);

  return (
    <Card className="flex flex-col h-full border-l border-slate-700 rounded-none rounded-r-xl animate-slide-in">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Hesap Detayı</CardTitle>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300 text-lg leading-none">×</button>
        </div>
      </CardHeader>
      <CardContent className="flex-1 overflow-y-auto space-y-5">
        {/* Risk score large */}
        <div className="rounded-xl border p-4 text-center" style={{ borderColor: `${color}30`, background: `${color}08` }}>
          <p className="text-4xl font-bold" style={{ color }}>
            {Math.round(node.risk_score * 100)}
          </p>
          <p className="text-xs mt-1" style={{ color }}>{label}</p>
        </div>

        {/* IBAN */}
        <div>
          <p className="text-xs text-slate-500 mb-1">IBAN</p>
          <p className="font-mono text-sm text-slate-200 break-all">{node.id}</p>
        </div>

        {/* Metrics */}
        <div className="space-y-2">
          {[
            { label: "Tip", value: node.type.replace("_", " "), mono: false },
            { label: "PageRank", value: node.pagerank.toFixed(5), mono: true },
            { label: "Arasındalık", value: node.betweenness.toFixed(5), mono: true },
            { label: "Topluluk", value: String(node.community), mono: true },
          ].map(({ label, value, mono }) => (
            <div key={label} className="flex justify-between items-center text-sm">
              <span className="text-slate-500">{label}</span>
              <span className={`${mono ? "font-mono" : ""} text-slate-200 capitalize`}>{value}</span>
            </div>
          ))}
        </div>

        {/* Risk bar */}
        <div>
          <p className="text-xs text-slate-500 mb-2">Risk Skoru</p>
          <Progress value={node.risk_score} colorByRisk showLabel />
        </div>

        {/* Actions */}
        <div className="space-y-2 pt-2">
          <Button
            variant="primary"
            className="w-full"
            onClick={() => navigate(`/accounts/${node.id}`)}
          >
            <ExternalLink size={14} />
            Hesap Profilini Aç
          </Button>
          <Button variant="danger" className="w-full">
            <Lock size={14} />
            Hesabı Kilitle (Case Aç)
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Graph() {
  const { iban: paramIban } = useParams();
  const navigate = useNavigate();
  const [searchIban, setSearchIban] = useState(paramIban ?? MOCK_IBANS.STATION);
  const [activeIban, setActiveIban] = useState(paramIban ?? MOCK_IBANS.STATION);
  const [radius, setRadius] = useState(2);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);

  const { data: graphData, isLoading, refetch } = useQuery({
    queryKey: ["graph", activeIban, radius],
    queryFn: () => api.getAccountGraph(activeIban, radius).catch(() => mockNetworkGraph),
    initialData: mockNetworkGraph,
  });

  const g = graphData as typeof mockNetworkGraph;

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
          ) : (
            <NetworkGraph
              nodes={g.nodes as GraphNode[]}
              links={g.links as unknown as GraphLink[]}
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
