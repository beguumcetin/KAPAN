import { useEffect, useRef, useState, useCallback } from "react";
import * as d3 from "d3";
import { maskIban } from "@/lib/utils";
import { CHART, RISK_LABEL_TR, riskColor, riskLevel } from "@/lib/riskPalette";
import type { GraphLink, GraphNode } from "@/types/api";

interface NetworkGraphProps {
  nodes: GraphNode[];
  links: GraphLink[];
  onNodeClick?: (node: GraphNode) => void;
  selectedId?: string | null;
  /** "type" (varsayılan, mevcut davranış) veya "betweenness" — köprü konumu. */
  sizeBy?: "type" | "betweenness";
  /** Vakanın odak hesabı — görsel olarak ayrışır. */
  focusId?: string | null;
  /**
   * Zaman kaydırıcısı: bu yaştan eski kenarlar gizlenir. null = hepsi görünür.
   * Değişimi YENİDEN ÇİZİM tetiklemez; mevcut d3 seçimi üzerinde opacity
   * güncellenir (kaydırıcı saniyede birkaç kez değişebiliyor).
   */
  visibleMaxAgeHours?: number | null;
  /** Küçük profil kartlarında grafiği kapatmaması için açıklama kutusunu gizler. */
  showLegend?: boolean;
}

/**
 * Düğüm rengi tipten DEĞİL, düğümün risk skorundan gelir — eşleme
 * lib/riskPalette.ts'te. Tip yalnızca boyut ve etiket belirler, böylece
 * ekrandaki her renk aynı anlamı taşır.
 */
const TYPE_LABEL: Record<GraphNode["type"], string> = {
  suspicious: "Şüpheli",
  station:    "İstasyon",
  high_risk:  "Yüksek Risk",
  fan_out:    "Alıcı",
  normal:     "Normal",
};

const nodeColor = (n: GraphNode) => riskColor(n.risk_score);

export default function NetworkGraph({
  nodes, links, onNodeClick, selectedId,
  sizeBy = "type", focusId = null, visibleMaxAgeHours = null, showLegend = true,
}: NetworkGraphProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const simRef = useRef<d3.Simulation<GraphNode, GraphLink> | null>(null);
  // Zaman kaydırıcısı bu seçimler üzerinde çalışır — yeniden çizim yok.
  const linkSelRef = useRef<d3.Selection<d3.BaseType | SVGLineElement, GraphLink, SVGGElement, unknown> | null>(null);
  const nodeSelRef = useRef<d3.Selection<SVGGElement, GraphNode, SVGGElement, unknown> | null>(null);
  const [tooltip, setTooltip] = useState<{ x: number; y: number; node: GraphNode } | null>(null);

  const nodeRadius = useCallback((n: GraphNode) => {
    if (sizeBy === "betweenness") {
      // Köprü konumu büyüklüğü belirler: sqrt ölçek küçük farkları da gösterir.
      return 10 + Math.sqrt(Math.max(n.betweenness, 0)) * 34;
    }
    const base = n.type === "station" ? 22 : n.type === "suspicious" ? 17
      : n.type === "high_risk" ? 14 : n.type === "fan_out" ? 12 : 8;
    return base + n.pagerank * 30;
  }, [sizeBy]);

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
      .append("path").attr("d", "M0,-4L8,0L0,4").attr("fill", CHART.neutral);

    const link = g.append("g").selectAll("line")
      .data(simLinks).join("line")
      .attr("stroke", CHART.grid)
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

    linkSelRef.current = link;
    nodeSelRef.current = node;

    // Odak hesap: kalın dış halka — vakanın merkezi hangi düğüm, tereddüt olmasın.
    if (focusId) {
      node.filter((d) => d.id === focusId)
        .append("circle")
        .attr("r", (d) => nodeRadius(d) + 11)
        .attr("fill", "none")
        .attr("stroke", CHART.fg)
        .attr("stroke-width", 2)
        .attr("stroke-dasharray", "4 3")
        .attr("stroke-opacity", 0.9);
    }

    // Outer pulse ring for dangerous nodes
    node.filter((d) => d.type === "suspicious" || d.type === "station")
      .append("circle")
      .attr("r", (d) => nodeRadius(d) + 7)
      .attr("fill", "none")
      .attr("stroke", (d) => nodeColor(d))
      .attr("stroke-width", 1)
      .attr("stroke-opacity", 0.25);

    node.append("circle")
      .attr("r", (d) => nodeRadius(d))
      .attr("fill", (d) => nodeColor(d))
      .attr("fill-opacity", 0.85)
      .attr("stroke", (d) => selectedId === d.id ? CHART.fg : nodeColor(d))
      .attr("stroke-width", (d) => selectedId === d.id ? 3 : 0.5)
      .attr("stroke-opacity", (d) => selectedId === d.id ? 1 : 0.6);

    node.append("text")
      .text((d) => `${Math.round(d.risk_score * 100)}%`)
      .attr("text-anchor", "middle").attr("dominant-baseline", "middle")
      .attr("fill", CHART.fg)
      // Yüzde işareti de düğümün içinde kalsın diye küçük düğümlerde ölçeklenir.
      .attr("font-size", (d) => Math.max(10, nodeRadius(d) * 0.45))
      .attr("font-weight", "700").attr("font-family", "Inter,sans-serif")
      .attr("pointer-events", "none");

    node.filter((d) => d.type !== "normal")
      .append("text")
      .text((d) => d.label)
      .attr("text-anchor", "middle")
      .attr("y", (d) => nodeRadius(d) + 13)
      .attr("fill", CHART.neutralStrong).attr("font-size", 14)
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

    return () => {
      simRef.current?.stop();
      linkSelRef.current = null;
      nodeSelRef.current = null;
    };
    // visibleMaxAgeHours BİLEREK bağımlılık değil — kaydırıcı yeniden çizim
    // tetiklemesin diye aşağıdaki ayrı efekt opacity güncelliyor.
  }, [nodes, links, selectedId, nodeRadius, onNodeClick, focusId]);

  // Zaman kaydırıcısı — mevcut seçim üzerinde yalnızca görünürlük güncellenir.
  useEffect(() => {
    const linkSel = linkSelRef.current;
    const nodeSel = nodeSelRef.current;
    if (!linkSel || !nodeSel) return;

    const cutoff = visibleMaxAgeHours;
    const isVisible = (l: GraphLink) => cutoff === null || l.age_hours <= cutoff;

    linkSel
      .attr("opacity", (l) => (isVisible(l) ? 1 : 0))
      .attr("pointer-events", (l) => (isVisible(l) ? "auto" : "none"));

    // Görünür kenarı kalmayan düğüm soluklaşır ama kaybolmaz — konum sabit kalsın.
    const active = new Set<string>();
    linkSel.each((l) => {
      if (!isVisible(l)) return;
      active.add((l.source as GraphNode).id);
      active.add((l.target as GraphNode).id);
    });
    nodeSel.attr("opacity", (d) =>
      cutoff === null || active.has(d.id) ? 1 : 0.15
    );
  }, [visibleMaxAgeHours, nodes, links]);

  return (
    <div className="relative w-full h-full">
      <svg ref={svgRef} className="w-full h-full" />
      {/* Legend — renk risk seviyesini gösterir, metin etiketi ile birlikte */}
      {showLegend && <div className="absolute bottom-3 left-3 flex flex-col gap-1 rounded-lg border border-edge bg-surface-1/90 p-3 text-[11px] backdrop-blur-sm">
        {(["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const).map((level) => (
          <div key={level} className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: `var(--color-risk-${level.toLowerCase()})` }}
            />
            <span className="text-fg-muted">{RISK_LABEL_TR[level]}</span>
          </div>
        ))}
        <div className="mt-1.5 border-t border-edge-strong pt-1.5 text-fg-subtle">
          Düğüm içi sayı = risk · Kenar kalınlığı = tutar
        </div>
      </div>}
      {/* Zoom hint */}
      <div className="absolute top-3 right-3 rounded bg-surface-1/70 px-2 py-1 text-[10px] text-fg-subtle">
        Kaydır: zoom · Sürükle: taşı · Tıkla: seç
      </div>
      {/* Tooltip */}
      {tooltip && (
        <div
          className="pointer-events-none absolute z-20 min-w-52 rounded-xl border border-edge-strong bg-surface-1 p-3 text-xs shadow-2xl"
          style={{ left: tooltip.x + 14, top: tooltip.y - 10 }}
        >
          <p className="mb-2 font-mono text-[11px] text-fg">{maskIban(tooltip.node.id)}</p>
          <div className="space-y-1 text-fg-muted">
            {[
              ["Tip", TYPE_LABEL[tooltip.node.type], CHART.neutralStrong],
              [
                "Risk Skoru",
                `${(tooltip.node.risk_score * 100).toFixed(1)}% · ${RISK_LABEL_TR[riskLevel(tooltip.node.risk_score)]}`,
                riskColor(tooltip.node.risk_score),
              ],
              ["PageRank",   tooltip.node.pagerank.toFixed(4),  CHART.neutralStrong],
              ["Arasındalık", tooltip.node.betweenness.toFixed(4), CHART.neutralStrong],
              ["Topluluk",   String(tooltip.node.community), CHART.neutralStrong],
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
