import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { DayTrace, Lane, NetworkNode, Project, Scenario } from "@novaripple/engine";
import { EUROPE_PATHS, projectEurope } from "./europeMap";

const BICYCLE_PLACES: Record<string, { lon: number; lat: number } | { x: number; y: number }> = {
  "SUP-OVERSEAS": { x: 72, y: 78 },
  "SUP-STANDBY": { lon: 5.4697, lat: 51.4416 },
  "SUP-REGIONAL": { lon: 16.9252, lat: 52.4064 },
  "WH-RTM": { lon: 4.4777, lat: 51.9244 },
  "WH-HAM": { lon: 9.9937, lat: 53.5511 },
  "WH-LYO": { lon: 4.8357, lat: 45.764 },
  "CU-AMS": { lon: 4.9041, lat: 52.3676 },
  "CU-BER": { lon: 13.405, lat: 52.52 },
  "CU-PAR": { lon: 2.3522, lat: 48.8566 },
  "CU-MIL": { lon: 9.19, lat: 45.4642 },
};

const LABEL_SHIFT: Record<string, { dx: number; dy: number; anchor: "start" | "middle" | "end" }> = {
  "SUP-OVERSEAS": { dx: 0, dy: 28, anchor: "middle" },
  "CU-AMS": { dx: -16, dy: -18, anchor: "end" },
  "WH-RTM": { dx: -16, dy: 34, anchor: "end" },
  "SUP-STANDBY": { dx: 16, dy: 28, anchor: "start" },
  "WH-HAM": { dx: 0, dy: -22, anchor: "middle" },
  "CU-BER": { dx: 16, dy: 28, anchor: "start" },
  "SUP-REGIONAL": { dx: -16, dy: -18, anchor: "end" },
  "CU-PAR": { dx: -16, dy: 28, anchor: "end" },
  "WH-LYO": { dx: -16, dy: -22, anchor: "end" },
  "CU-MIL": { dx: 16, dy: 28, anchor: "start" },
};

interface Props {
  project: Project;
  scenario: Scenario;
  day: number;
  trace: DayTrace | undefined;
  selectedId: string | null;
  reducedMotion: boolean;
  onSelect: (id: string) => void;
}

function nodeState(
  node: NetworkNode,
  project: Project,
  scenario: Scenario,
  day: number,
  trace: DayTrace | undefined,
): "healthy" | "low stock" | "stockout" | "disrupted" | "standby" {
  const disrupted = scenario.disruptions.some((item) => {
    if (day < item.startDay || day > item.endDay) return false;
    if (item.type === "supplier_outage") return item.supplierId === node.id;
    if (item.type === "cost_increase") return node.type === "supplier" && (!item.supplierId || item.supplierId === node.id);
    if (item.type === "demand_change") return node.type === "customer" && (!item.customerId || item.customerId === node.id);
    return false;
  });
  if (disrupted) return "disrupted";
  const rows = trace?.nodes.filter((row) => row.nodeId === node.id) ?? [];
  if (rows.some((row) => row.lost > 0 || (node.type === "customer" && row.endOnHand <= 0 && row.demand > 0))) return "stockout";
  if (
    rows.some((row) => {
      const policy = project.inventory.find((item) => item.nodeId === row.nodeId && item.skuId === row.skuId);
      return policy ? row.endOnHand <= policy.reorderPoint : false;
    })
  ) {
    return "low stock";
  }
  const standby = project.lanes.some((lane) => lane.standby && lane.from === node.id);
  if (standby && node.type === "supplier") return "standby";
  return "healthy";
}

function layout(nodes: NetworkNode[], geographic: boolean): Map<string, { x: number; y: number }> {
  const map = new Map<string, { x: number; y: number }>();
  if (geographic) {
    for (const node of nodes) {
      const place = BICYCLE_PLACES[node.id];
      if (place && "lon" in place) map.set(node.id, projectEurope(place.lon, place.lat));
      else if (place && "x" in place) map.set(node.id, { x: place.x, y: place.y });
      else map.set(node.id, { x: node.x ?? 400, y: node.y ?? 260 });
    }
    return map;
  }
  const columns: Record<NetworkNode["type"], NetworkNode[]> = {
    supplier: [],
    warehouse: [],
    customer: [],
  };
  for (const node of nodes) columns[node.type].push(node);
  const place = (list: NetworkNode[], x: number) => {
    list.forEach((node, index) => {
      const y = 90 + index * (340 / Math.max(1, list.length - 1 || 1));
      map.set(node.id, { x, y: list.length === 1 ? 250 : y });
    });
  };
  place(columns.supplier, 130);
  place(columns.warehouse, 400);
  place(columns.customer, 640);
  return map;
}

const STATE_COLOR: Record<string, string> = {
  healthy: "#5ff0e2",
  "low stock": "#ffd166",
  stockout: "#ff7a8c",
  disrupted: "#d2b6ff",
  standby: "#a8b4ff",
};

function gauge(project: Project, nodeId: string, trace: DayTrace | undefined): number | null {
  const policies = project.inventory.filter((row) => row.nodeId === nodeId);
  if (policies.length === 0) return null;
  let onHand = 0;
  let capacity = 0;
  for (const policy of policies) {
    const row = trace?.nodes.find((item) => item.nodeId === nodeId && item.skuId === policy.skuId);
    onHand += row?.endOnHand ?? policy.onHand;
    capacity += Math.max(policy.orderUpTo, 1);
  }
  return Math.max(0, Math.min(1, onHand / capacity));
}

export function NetworkView({ project, scenario, day, trace, selectedId, reducedMotion, onSelect }: Props) {
  const [pan, setPan] = useState({ x: 0, y: 0, scale: 1 });
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const geographic = project.id === "tpl-bicycle";
  const positions = useMemo(() => layout(project.nodes, geographic), [project.nodes, geographic]);

  const related = useMemo(() => {
    if (!selectedId) return new Set<string>();
    const set = new Set<string>([selectedId]);
    for (const lane of project.lanes) {
      if (lane.from === selectedId || lane.to === selectedId) {
        set.add(lane.from);
        set.add(lane.to);
      }
    }
    return set;
  }, [project.lanes, selectedId]);

  const laneClosed = (lane: Lane) =>
    scenario.disruptions.some(
      (item) => item.type === "lane_closure" && item.laneId === lane.id && day >= item.startDay && day <= item.endDay,
    ) ||
    scenario.disruptions.some(
      (item) =>
        item.type === "supplier_outage" && item.supplierId === lane.from && day >= item.startDay && day <= item.endDay,
    );

  return (
    <div className="network-wrap panel">
      <div className="network-toolbar">
        <div className="badge">Animated trace · run 1 · day {day}</div>
        <div className="row">
          <button className="btn" type="button" onClick={() => setPan((p) => ({ ...p, scale: Math.min(1.6, p.scale + 0.1) }))}>
            Zoom in
          </button>
          <button className="btn" type="button" onClick={() => setPan((p) => ({ ...p, scale: Math.max(0.7, p.scale - 0.1) }))}>
            Zoom out
          </button>
          <button className="btn" type="button" onClick={() => setPan({ x: 0, y: 0, scale: 1 })}>
            Reset view
          </button>
        </div>
      </div>
      <svg
        className="network-svg"
        viewBox="0 0 820 520"
        role="group"
        aria-label="Supply network"
        onPointerDown={(event: PointerEvent<SVGSVGElement>) => {
          drag.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
        }}
        onPointerMove={(event: PointerEvent<SVGSVGElement>) => {
          if (!drag.current) return;
          setPan((current) => ({
            ...current,
            x: drag.current!.panX + (event.clientX - drag.current!.x),
            y: drag.current!.panY + (event.clientY - drag.current!.y),
          }));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onWheel={(event) => {
          event.preventDefault();
          setPan((current) => ({
            ...current,
            scale: Math.min(1.6, Math.max(0.7, current.scale + (event.deltaY > 0 ? -0.06 : 0.06))),
          }));
        }}
      >
        <defs>
          <linearGradient id="laneGlow" x1="0" x2="1">
            <stop offset="0%" stopColor="#7af6ea" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#c5ceff" stopOpacity="1" />
          </linearGradient>
          <radialGradient id="sea" cx="50%" cy="40%" r="70%">
            <stop offset="0%" stopColor="#16305f" />
            <stop offset="100%" stopColor="#0b1633" />
          </radialGradient>
          <filter id="softGlow">
            <feGaussianBlur stdDeviation="2.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <rect width="820" height="520" fill="url(#sea)" />
        {geographic && (
          <g>
            {EUROPE_PATHS.map((country) => (
              <path
                key={`${country.name}-${country.d.slice(0, 24)}`}
                d={country.d}
                fill="#1d4274"
                stroke="rgba(198,220,255,0.42)"
                strokeWidth="0.8"
              />
            ))}
            <text x="72" y="52" textAnchor="middle" fill="#d5e4ff" fontSize="11">East Asia</text>
            <text x="250" y="78" fill="rgba(213,228,255,0.55)" fontSize="11">North Sea</text>
            <text x="700" y="508" textAnchor="end" fill="rgba(213,228,255,0.45)" fontSize="10">Natural Earth</text>
          </g>
        )}
        <g transform={`translate(${pan.x} ${pan.y}) scale(${pan.scale})`}>
          {project.lanes.map((lane) => {
            const from = positions.get(lane.from);
            const to = positions.get(lane.to);
            if (!from || !to) return null;
            const closed = laneClosed(lane);
            const qty =
              trace?.dispatches.filter((item) => item.laneId === lane.id).reduce((sum, item) => sum + item.quantity, 0) ?? 0;
            const highlight = !selectedId || related.has(lane.from) || related.has(lane.to);
            const midX = (from.x + to.x) / 2;
            const midY = (from.y + to.y) / 2 - 28;
            const path = `M ${from.x} ${from.y} Q ${midX} ${midY} ${to.x} ${to.y}`;
            const particles = reducedMotion ? 0 : Math.min(5, qty > 0 ? Math.max(1, Math.round(qty / 10)) : 0);
            return (
              <g key={lane.id} opacity={highlight ? 1 : 0.42}>
                <path
                  d={path}
                  fill="none"
                  stroke={closed ? "#ff7a8c" : "url(#laneGlow)"}
                  strokeWidth={closed ? 2.4 : 3}
                  strokeDasharray={closed || lane.standby ? "8 7" : undefined}
                  filter={closed ? undefined : "url(#softGlow)"}
                />
                {particles > 0 &&
                  Array.from({ length: particles }).map((_, index) => (
                    <circle key={index} r="3.6" fill="#e7fffb">
                      <animateMotion dur={`${2.2 + index * 0.18}s`} repeatCount="indefinite" path={path} begin={`${index * 0.22}s`} />
                    </circle>
                  ))}
              </g>
            );
          })}
          {project.nodes.map((node) => {
            const pos = positions.get(node.id);
            if (!pos) return null;
            const state = nodeState(node, project, scenario, day, trace);
            const selected = selectedId === node.id;
            const dim = Boolean(selectedId && !related.has(node.id));
            const accent = STATE_COLOR[state] ?? "#5ff0e2";
            const fill = gauge(project, node.id, trace);
            const label = node.name;
            const labelWidth = Math.max(78, label.length * 7.1);
            const shift = geographic ? LABEL_SHIFT[node.id] ?? { dx: 0, dy: 28, anchor: "middle" as const } : { dx: 0, dy: pos.y > 400 ? -48 : 28, anchor: "middle" as const };
            const labelX = shift.anchor === "middle" ? shift.dx : shift.anchor === "end" ? shift.dx - labelWidth / 2 : shift.dx + labelWidth / 2;
            const marker = geographic ? 11 : 24;
            return (
              <g
                key={node.id}
                transform={`translate(${pos.x} ${pos.y})`}
                tabIndex={0}
                role="button"
                aria-label={`${node.name} ${state}`}
                opacity={dim ? 0.62 : 1}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(node.id);
                }}
                onKeyDown={(event: KeyboardEvent<SVGGElement>) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(node.id);
                  }
                }}
                style={{ cursor: "pointer" }}
              >
                <circle r={selected ? marker + 3 : marker} fill="#102044" stroke={selected ? "#7af6ea" : accent} strokeWidth={selected ? 3 : 2} />
                {node.type === "supplier" && <rect x={geographic ? -4 : -8} y={geographic ? -4 : -8} width={geographic ? 8 : 16} height={geographic ? 8 : 16} rx="2" fill={accent} />}
                {node.type === "warehouse" && <polygon points={geographic ? "0,-6 6,5 -6,5" : "0,-10 10,8 -10,8"} fill={accent} />}
                {node.type === "customer" && <circle r={geographic ? 4 : 7} fill={accent} />}
                {fill !== null && (
                  <g transform={`translate(-14 ${marker + 3})`}>
                    <rect width="28" height="4" rx="2" fill="rgba(255,255,255,0.16)" />
                    <rect width={28 * fill} height="4" rx="2" fill={accent} />
                  </g>
                )}
                <rect x={labelX - labelWidth / 2} y={shift.dy - 12} width={labelWidth} height="30" rx="8" fill="rgba(6,12,28,0.92)" stroke="rgba(255,255,255,0.22)" />
                <text x={labelX} y={shift.dy + 2} textAnchor="middle" fill="#ffffff" fontSize="12" fontFamily="Outfit, sans-serif">
                  {label}
                </text>
                <text x={labelX} y={shift.dy + 14} textAnchor="middle" fill={accent} fontSize="10">
                  {` ${state}`}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      <div className="legend">
        <span><i className="dot healthy" /> healthy</span>
        <span><i className="dot low" /> low stock</span>
        <span><i className="dot stockout" /> stockout</span>
        <span><i className="dot disrupted" /> disrupted</span>
        <span><i className="dot standby" /> standby</span>
      </div>
    </div>
  );
}
