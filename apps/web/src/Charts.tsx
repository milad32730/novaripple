import type { ComparisonResult } from "@novaripple/engine";
import { money, pct } from "./format";

function shortName(name: string): string {
  return name.length > 22 ? `${name.slice(0, 20)}…` : name;
}

export function FillRateChart({ comparison }: { comparison: ComparisonResult }) {
  const rows = comparison.scenarios;
  const width = 520;
  const height = 240;
  const left = 42;
  const bottom = 58;
  const top = 18;
  const plotH = height - top - bottom;
  const group = (width - left - 12) / Math.max(1, rows.length);
  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Fill rate comparison chart">
      {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
        const y = top + plotH * (1 - tick);
        return (
          <g key={tick}>
            <line x1={left} x2={width - 8} y1={y} y2={y} stroke="rgba(154,168,212,0.18)" />
            <text x={left - 6} y={y + 4} textAnchor="end" fill="#9aa8d4" fontSize="10">{Math.round(tick * 100)}%</text>
          </g>
        );
      })}
      {rows.map((row, index) => {
        const x = left + index * group;
        const meanH = plotH * row.aggregate.meanFillRate;
        const p10H = plotH * row.aggregate.p10FillRate;
        return (
          <g key={row.scenarioId}>
            <rect x={x + 8} y={top + plotH - meanH} width={group * 0.34} height={meanH} rx="4" fill="#3ee0d0" />
            <rect x={x + 8 + group * 0.38} y={top + plotH - p10H} width={group * 0.34} height={p10H} rx="4" fill="#7c8cff" />
            <text x={x + group / 2} y={height - 28} textAnchor="middle" fill="#eef3ff" fontSize="10">{shortName(row.scenarioName)}</text>
            <text x={x + group / 2} y={height - 12} textAnchor="middle" fill="#9aa8d4" fontSize="10">{pct(row.aggregate.meanFillRate)}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function CostChart({ comparison, currency }: { comparison: ComparisonResult; currency: string }) {
  const rows = comparison.scenarios;
  const width = 520;
  const height = 240;
  const left = 78;
  const bottom = 58;
  const top = 18;
  const plotH = height - top - bottom;
  const values = rows.map((row) => row.aggregate.meanProfit);
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const span = max - min || 1;
  const group = (width - left - 12) / Math.max(1, rows.length);
  const yFor = (value: number) => top + ((max - value) / span) * plotH;
  const zero = yFor(0);
  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Profit comparison chart">
      <line x1={left} x2={width - 8} y1={zero} y2={zero} stroke="rgba(154,168,212,0.45)" />
      {rows.map((row, index) => {
        const value = row.aggregate.meanProfit;
        const y = yFor(Math.max(value, 0));
        const h = Math.abs(yFor(value) - zero);
        const x = left + index * group + group * 0.22;
        return (
          <g key={row.scenarioId}>
            <rect x={x} y={value >= 0 ? y : zero} width={group * 0.5} height={Math.max(2, h)} rx="4" fill={value >= (rows[0]?.aggregate.meanProfit ?? 0) ? "#3ee0d0" : "#f5b942"} />
            <text x={x + group * 0.25} y={height - 28} textAnchor="middle" fill="#eef3ff" fontSize="10">{shortName(row.scenarioName)}</text>
            <text x={x + group * 0.25} y={height - 12} textAnchor="middle" fill="#9aa8d4" fontSize="10">{money(value, currency)}</text>
          </g>
        );
      })}
      <text x={left - 6} y={yFor(max) + 4} textAnchor="end" fill="#9aa8d4" fontSize="10">{money(max, currency)}</text>
      <text x={left - 6} y={zero + 4} textAnchor="end" fill="#9aa8d4" fontSize="10">{money(0, currency)}</text>
    </svg>
  );
}
