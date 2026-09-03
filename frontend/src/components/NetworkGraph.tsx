import { useEffect, useRef, useState, useCallback } from "react";
import * as d3 from "d3";
import { maskIban, riskColor } from "@/lib/utils";

export interface GraphNode {
  id: string;
  label: string;
  pagerank: number;
  betweenness: number;
  community: number;
  risk_score: number;
  type: "suspicious" | "station" | "high_risk" | "fan_out" | "normal";
  x?: number; y?: number; fx?: number | null; fy?: number | null;
}

export interface GraphLink {
  source: string | GraphNode;
  target: string | GraphNode;
  weight: number;
  count: number;
  age_hours: number;
}

interface NetworkGraphProps {
  nodes: GraphNode[];
  links: GraphLink[];
  onNodeClick?: (node: GraphNode) => void;
  selectedId?: string | null;
}

const NODE_COLOR: Record<GraphNode["type"], string> = {
  suspicious: "#EF4444",
  station:    "#F97316",
  high_risk:  "#F59E0B",
  fan_out:    "#A78BFA",
  normal:     "#475569",
};

const TYPE_LABEL: Record<GraphNode["type"], string> = {
  suspicious: "Şüpheli",
  station:    "İstasyon",
  high_risk:  "Yüksek Risk",
  fan_out:    "Alıcı",
  normal:     "Normal",
};

export default function NetworkGraph({ nodes, links, onNodeClick, selectedId }: NetworkGraphProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const simRef = useRef<d3.Simulation<GraphNode, GraphLink> | null>(null);
  const [tooltip, setTooltip] = useState<{ x: number; y: number; node: GraphNode } | null>(null);

  const nodeRadius = useCallback((n: GraphNode) => {
    const base = n.type === "station" ? 22 : n.type === "suspicious" ? 17
      : n.type === "high_risk" ? 14 : n.type === "fan_out" ? 12 : 8;
    return base + n.pagerank * 30;
  }, []);

  useEffect(() => {
    if (!svgRef.current || !nodes.length) return;
    const el = svgRef.current;
    const W = el.clientWidth || 800;
    const H = el.clientHeight || 560;

    d3.select(el).selectAll("*").remove();

    const svg = d3.select(el);
    const g = svg.append("g");

    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.25, 5])
      .on("zoom", (ev) => g.attr("transform", ev.transform.toString()));
    svg.call(zoom);

    const simNodes: GraphNode[] = nodes.map((n) => ({ ...n }));
    const idMap = new Map(simNodes.map((n) => [n.id, n]));

    const simLinks: GraphLink[] = links
      .map((l) => ({
        ...l,
        source: idMap.get(typeof l.source === "string" ? l.source : (l.source as GraphNode).id)!,
        target: idMap.get(typeof l.target === "string" ? l.target : (l.target as GraphNode).id)!,
      }))
      .filter((l) => l.source && l.target);

    simRef.current = d3.forceSimulation(simNodes)
      .force("link", d3.forceLink<GraphNode, GraphLink>(simLinks)
        .id((d) => d.id)
        .distance((l) => 80 + Math.log1p((l.weight as number) / 10_000) * 20)
        .strength(0.6))
      .force("charge", d3.forceManyBody().strength(-280))
      .force("center", d3.forceCenter(W / 2, H / 2))
      .force("collision", d3.forceCollide<GraphNode>((d) => nodeRadius(d) + 8));

    const maxW = d3.max(simLinks, (l) => l.weight as number) ?? 1;
    const linkWidth = d3.scaleLinear().domain([0, maxW]).range([1, 5]);

    svg.select("defs").remove();
    svg.append("defs").append("marker")
      .attr("id", "arrow")
      .attr("viewBox", "0 -4 8 8")
      .attr("refX", 14)
      .attr("markerWidth", 6)
      .attr("markerHeight", 6)
      .attr("orient", "auto")
      .append("path").attr("d", "M0,-4L8,0L0,4").attr("fill", "#475569");

    const link = g.append("g").selectAll("line")
      .data(simLinks).join("line")
      .attr("stroke", "#334155")
      .attr("stroke-width", (l) => linkWidth(l.weight as number))
      .attr("stroke-opacity", (l) => Math.max(0.15, 1 - l.age_hours / 12))
      .attr("marker-end", "url(#arrow)");

    const node = g.append("g").selectAll<SVGGElement, GraphNode>("g")
      .data(simNodes).join("g")
      .attr("cursor", "pointer")
      .call(
        d3.drag<SVGGElement, GraphNode>()
          .on("start", (ev, d) => { if (!ev.active) simRef.current!.alphaTarget(0.3).restart(); d.fx = d.x; d.fy = d.y; })
          .on("drag",  (ev, d) => { d.fx = ev.x; d.fy = ev.y; })
          .on("end",   (ev, d) => { if (!ev.active) simRef.current!.alphaTarget(0); d.fx = null; d.fy = null; })
      );

    // Outer pulse ring for dangerous nodes
    node.filter((d) => d.type === "suspicious" || d.type === "station")
      .append("circle")
      .attr("r", (d) => nodeRadius(d) + 7)
      .attr("fill", "none")
      .attr("stroke", (d) => NODE_COLOR[d.type])
      .attr("stroke-width", 1)
      .attr("stroke-opacity", 0.25);

    node.append("circle")
      .attr("r", (d) => nodeRadius(d))
      .attr("fill", (d) => NODE_COLOR[d.type])
      .attr("fill-opacity", 0.85)
      .attr("stroke", (d) => selectedId === d.id ? "#ffffff" : NODE_COLOR[d.type])
      .attr("stroke-width", (d) => selectedId === d.id ? 3 : 0.5)
      .attr("stroke-opacity", (d) => selectedId === d.id ? 1 : 0.6);

    node.append("text")
      .text((d) => Math.round(d.risk_score * 100))
      .attr("text-anchor", "middle").attr("dominant-baseline", "middle")
      .attr("fill", "white")
      .attr("font-size", (d) => Math.max(8, nodeRadius(d) * 0.55))
      .attr("font-weight", "700").attr("font-family", "Inter,sans-serif")
      .attr("pointer-events", "none");

    node.filter((d) => d.type !== "normal")
      .append("text")
      .text((d) => d.label)
      .attr("text-anchor", "middle")
      .attr("y", (d) => nodeRadius(d) + 13)
      .attr("fill", "#94a3b8").attr("font-size", 9)
      .attr("font-family", "Inter,sans-serif").attr("pointer-events", "none");

    node
      .on("mouseenter", (ev, d) => {
        const rect = el.getBoundingClientRect();
        setTooltip({ x: ev.clientX - rect.left, y: ev.clientY - rect.top, node: d });
      })
      .on("mouseleave", () => setTooltip(null))
      .on("click", (_, d) => onNodeClick?.(d));

    simRef.current.on("tick", () => {
      link
        .attr("x1", (l) => (l.source as GraphNode).x!)
        .attr("y1", (l) => (l.source as GraphNode).y!)
        .attr("x2", (l) => (l.target as GraphNode).x!)
        .attr("y2", (l) => (l.target as GraphNode).y!);
      node.attr("transform", (d) => `translate(${d.x ?? 0},${d.y ?? 0})`);
    });

    return () => { simRef.current?.stop(); };
  }, [nodes, links, selectedId, nodeRadius, onNodeClick]);

  return (
    <div className="relative w-full h-full">
      <svg ref={svgRef} className="w-full h-full" />
      {/* Legend */}
      <div className="absolute bottom-3 left-3 flex flex-col gap-1 bg-slate-900/90 rounded-lg border border-slate-800 p-3 text-[11px] backdrop-blur-sm">
        {(Object.entries(NODE_COLOR) as [GraphNode["type"], string][]).map(([type, color]) => (
          <div key={type} className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
            <span className="text-slate-400">{TYPE_LABEL[type]}</span>
          </div>
        ))}
        <div className="mt-1.5 pt-1.5 border-t border-slate-700 text-slate-500">
          Kenar kalınlığı = tutar · Renk = yaş
        </div>
      </div>
      {/* Zoom hint */}
      <div className="absolute top-3 right-3 text-[10px] text-slate-600 bg-slate-900/70 rounded px-2 py-1">
        Kaydır: zoom · Sürükle: taşı · Tıkla: seç
      </div>
      {/* Tooltip */}
      {tooltip && (
        <div
          className="absolute z-20 pointer-events-none bg-slate-900 border border-slate-700 rounded-xl p-3 shadow-2xl text-xs min-w-52"
          style={{ left: tooltip.x + 14, top: tooltip.y - 10 }}
        >
          <p className="font-mono text-slate-200 text-[11px] mb-2">{maskIban(tooltip.node.id)}</p>
          <div className="space-y-1 text-slate-400">
            {[
              ["Risk Skoru", `${(tooltip.node.risk_score * 100).toFixed(1)}%`, riskColor(tooltip.node.risk_score)],
              ["PageRank",   tooltip.node.pagerank.toFixed(4),  "#94a3b8"],
              ["Arasındalık", tooltip.node.betweenness.toFixed(4), "#94a3b8"],
              ["Topluluk",   String(tooltip.node.community), "#94a3b8"],
            ].map(([k, v, c]) => (
              <div key={k} className="flex justify-between gap-6">
                <span>{k}</span>
                <span className="font-semibold" style={{ color: c as string }}>{v}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
