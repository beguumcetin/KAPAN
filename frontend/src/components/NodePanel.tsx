import { useNavigate } from "react-router-dom";
import { ExternalLink, Lock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { GraphNode } from "@/types/api";
import { RISK_LABEL_TR, riskBg, riskColor, riskLevel } from "@/lib/riskPalette";

/** Graph.tsx'ten taşındı — davranış değişmedi. */
export default function NodePanel({ node, onClose }: { node: GraphNode; onClose: () => void }) {
  const navigate = useNavigate();
  const color = riskColor(node.risk_score);
  const label = RISK_LABEL_TR[riskLevel(node.risk_score)];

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
        <div className={`rounded-xl p-4 text-center ${riskBg(node.risk_score)}`}>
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
          <Progress value={node.risk_score} colorByRisk showLabel showLevel />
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
          <Button
            variant="danger"
            className="w-full"
            onClick={() => window.alert("Bu özellik demo kapsamında değildir.")}
          >
            <Lock size={14} />
            Hesabı Kilitle (Case Aç)
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
