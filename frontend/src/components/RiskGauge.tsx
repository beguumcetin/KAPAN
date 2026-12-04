import { CHART, RISK_LABEL_TR, levelColor, riskColor, riskLevel } from "@/lib/riskPalette";

interface RiskGaugeProps {
  value: number; // 0-1
  size?: number;
  precision?: number;
}

// Gauge yarım daire: 180° (sol) → 360° (sağ), 270° = tepe
// Bu aralıktaki açılar SVG'nin ÜST yarısına düşer (sin negatif = y yukarı)
export default function RiskGauge({ value, size = 200, precision = 0 }: RiskGaugeProps) {
  const cx = size / 2;
  const cy = size * 0.58;
  const r  = size * 0.38;
  const sw = size * 0.072;

  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const point = (deg: number) => ({
    x: cx + r * Math.cos(toRad(deg)),
    y: cy + r * Math.sin(toRad(deg)),
  });

  const arcPath = (startDeg: number, endDeg: number) => {
    const s = point(startDeg);
    const e = point(endDeg);
    const span = Math.abs(endDeg - startDeg);
    const large = span > 180 ? 1 : 0;
    return `M ${s.x} ${s.y} A ${r} ${r} 0 ${large} 1 ${e.x} ${e.y}`;
  };

  // Zone sınırları: 180° + (oran * 180°) — eşikler riskPalette ile aynı
  // (0.30 / 0.60 / 0.85): 180→234 → 288 → 333 → 360
  const ZONES = [
    { from: 180, to: 234, color: levelColor("LOW") },
    { from: 234, to: 288, color: levelColor("MEDIUM") },
    { from: 288, to: 333, color: levelColor("HIGH") },
    { from: 333, to: 360, color: levelColor("CRITICAL") },
  ];

  const needleDeg  = 180 + value * 180;
  const tip   = point(needleDeg);
  // İğne: merkezden yay üzerine, biraz kısa tut
  const needleTipX = cx + (r * 0.88) * Math.cos(toRad(needleDeg));
  const needleTipY = cy + (r * 0.88) * Math.sin(toRad(needleDeg));
  const tailX = cx + (r * 0.18) * Math.cos(toRad(needleDeg + 180));
  const tailY = cy + (r * 0.18) * Math.sin(toRad(needleDeg + 180));

  const color = riskColor(value);

  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size * 0.78} viewBox={`0 0 ${size} ${size * 0.78}`}>
        {/* Arka plan track */}
        <path d={arcPath(180, 360)} fill="none" stroke={CHART.grid} strokeWidth={sw} strokeLinecap="butt" />

        {/* Zone segmentleri */}
        {ZONES.map((z, i) => (
          <path key={i}
            d={arcPath(z.from, z.to)}
            fill="none" stroke={z.color}
            strokeWidth={sw} strokeLinecap="butt" opacity={0.7}
          />
        ))}

        {/* İğne */}
        <line x1={tailX} y1={tailY} x2={needleTipX} y2={needleTipY}
              stroke={color} strokeWidth={size * 0.02} strokeLinecap="round" />
        {/* Hub */}
        <circle cx={cx} cy={cy} r={size * 0.025} fill={CHART.tooltipBg} stroke={color} strokeWidth={size * 0.01} />

        {/* Skor */}
        <text x={cx} y={cy - size * 0.14}
              textAnchor="middle" fill={CHART.fg}
              fontSize={size * 0.16} fontWeight="700" fontFamily="Inter">
          %{(value * 100).toFixed(precision)}
        </text>
        <text x={cx} y={cy + size * 0.13}
              textAnchor="middle" fill={color}
              fontSize={size * 0.065} fontWeight="600" fontFamily="Inter">
          {RISK_LABEL_TR[riskLevel(value)]}
        </text>
      </svg>

      <div className="mt-1 flex gap-4 text-[10px]">
        <span className="text-risk-low">▌ DÜŞÜK</span>
        <span className="text-risk-medium">▌ ORTA</span>
        <span className="text-risk-high">▌ YÜKSEK</span>
        <span className="text-risk-critical">▌ KRİTİK</span>
      </div>
    </div>
  );
}
