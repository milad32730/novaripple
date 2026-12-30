import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  bicycleTemplate,
  closeMainSupplierDisruption,
  getTemplate,
  LIMITS,
  validateProject,
  type CandidatePlan,
  type ComparisonResult,
  type DayTrace,
  type Disruption,
  type Project,
  type RecommendationResult,
  type Scenario,
} from "@novaripple/engine";
import {
  assembleProjectFromTables,
  CSV_TEMPLATES,
  exportNativeJson,
  importNativeJson,
  previewInventoryIntelligence,
  toCsv,
  type CsvTableName,
} from "@novaripple/importer";
import { NetworkView } from "./NetworkView";
import { downloadText, money, pct } from "./format";
import { loadProjectJson, saveProjectJson } from "./persist";
import { buildDecisionReport } from "./report";
import type { WorkerRequest } from "./worker";

const Charts = lazy(() => import("./Charts").then((mod) => ({ default: mod.FillRateChart })));
const CostCharts = lazy(() => import("./Charts").then((mod) => ({ default: mod.CostChart })));

function skuName(project: Project, skuId: string): string {
  return project.skus.find((sku) => sku.id === skuId)?.name ?? skuId;
}

function nodeName(project: Project, nodeId: string): string {
  return project.nodes.find((node) => node.id === nodeId)?.name ?? nodeId;
}

function laneName(project: Project, laneId: string): string {
  const lane = project.lanes.find((item) => item.id === laneId);
  if (!lane) return laneId;
  return `${nodeName(project, lane.from)} to ${nodeName(project, lane.to)}`;
}

function disruptionLabel(project: Project, disruption: Disruption): string {
  if (disruption.type === "supplier_outage") return `${nodeName(project, disruption.supplierId)} closed`;
  if (disruption.type === "lane_closure") return `${laneName(project, disruption.laneId)} closed`;
  if (disruption.type === "lead_time_increase") {
    return disruption.laneId ? `${laneName(project, disruption.laneId)} delayed` : "Lead times increased";
  }
  if (disruption.type === "demand_change") {
    return disruption.customerId ? `${nodeName(project, disruption.customerId)} demand changed` : "Demand changed";
  }
  return disruption.supplierId ? `${nodeName(project, disruption.supplierId)} cost changed` : "Supplier costs changed";
}

type Theme = "dark" | "light";

function clone<T>(value: T): T {
  return structuredClone(value);
}

function activeScenario(project: Project): Scenario {
  return project.scenarios[0] ?? { id: "working", name: "Working scenario", disruptions: [], recoveryActions: [] };
}

function withWorkingScenario(project: Project): Project {
  const next = clone(project);
  if (next.scenarios.length === 0) {
    next.scenarios = [{ id: "working", name: "Working scenario", disruptions: [], recoveryActions: [] }];
  }
  return next;
}

export function App() {
  const [project, setProject] = useState<Project>(() => {
    const demo = bicycleTemplate();
    demo.scenarios = [{ id: "working", name: "Working scenario", disruptions: [], recoveryActions: [] }];
    return demo;
  });
  const [history, setHistory] = useState<Project[]>([]);
  const [future, setFuture] = useState<Project[]>([]);
  const [theme, setTheme] = useState<Theme>("dark");
  const [day, setDay] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>("WH-RTM");
  const [trace, setTrace] = useState<DayTrace[]>([]);
  const [comparison, setComparison] = useState<ComparisonResult | null>(null);
  const [recommendation, setRecommendation] = useState<RecommendationResult | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<CandidatePlan | null>(null);
  const [progress, setProgress] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [notice, setNotice] = useState<string>("");
  const [runs, setRuns] = useState(80);
  const [guideStep, setGuideStep] = useState<number | null>(0);
  const [dialog, setDialog] = useState<"import" | "edit" | "assumptions" | null>(null);
  const [importPreview, setImportPreview] = useState<Project | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [iiAssumptions, setIiAssumptions] = useState<string[]>([]);
  const [reducedMotion, setReducedMotion] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  const jobRef = useRef(0);

  const scenario = activeScenario(project);
  const dayTrace = trace.find((item) => item.day === day);

  const commit = (next: Project) => {
    setHistory((items) => [...items.slice(-40), project]);
    setFuture([]);
    setProject(next);
  };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    workerRef.current = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    return () => workerRef.current?.terminate();
  }, []);

  useEffect(() => {
    void loadProjectJson().then((result) => {
      if (result.message) setNotice(result.message);
      if (!result.json) return;
      const parsed = importNativeJson(result.json);
      if (parsed.ok && parsed.project) setProject(withWorkingScenario(parsed.project));
    });
  }, []);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void saveProjectJson(exportNativeJson(project)).then((result) => {
        if (result.message) setNotice(result.message);
      });
    }, 400);
    return () => window.clearTimeout(handle);
  }, [project]);

  useEffect(() => {
    const worker = workerRef.current;
    if (!worker) return;
    const id = ++jobRef.current;
    const request: WorkerRequest = {
      id,
      type: "trace",
      project,
      scenario,
      runIndex: 0,
    };
    const onMessage = (event: MessageEvent) => {
      if (event.data.id !== id) return;
      if (event.data.type === "trace") setTrace(event.data.result.trace ?? []);
      if (event.data.type === "error") setError(event.data.message);
    };
    worker.addEventListener("message", onMessage);
    worker.postMessage(request);
    return () => worker.removeEventListener("message", onMessage);
  }, [project, scenario]);

  useEffect(() => {
    if (!playing) return;
    const handle = window.setInterval(() => {
      setDay((current) => (current >= project.horizonDays ? 1 : current + 1));
    }, 700 / speed);
    return () => window.clearInterval(handle);
  }, [playing, speed, project.horizonDays]);

  const selectedNode = project.nodes.find((node) => node.id === selectedId) ?? null;
  const selectedInventory = project.inventory.filter((row) => row.nodeId === selectedId);
  const incoming = useMemo(() => {
    const groups = new Map<string, { laneId: string; skuId: string; quantity: number; nextArrival: number; shipments: number }>();
    for (const item of trace) {
      for (const dispatch of item.dispatches) {
        const lane = project.lanes.find((entry) => entry.id === dispatch.laneId);
        if (!lane || lane.to !== selectedId || dispatch.arrivalDay < day || dispatch.arrivalDay > day + 14) continue;
        const key = `${dispatch.laneId}::${dispatch.skuId}`;
        const current = groups.get(key) ?? {
          laneId: dispatch.laneId,
          skuId: dispatch.skuId,
          quantity: 0,
          nextArrival: dispatch.arrivalDay,
          shipments: 0,
        };
        current.quantity += dispatch.quantity;
        current.shipments += 1;
        current.nextArrival = Math.min(current.nextArrival, dispatch.arrivalDay);
        groups.set(key, current);
      }
    }
    return [...groups.values()].sort((a, b) => a.nextArrival - b.nextArrival);
  }, [trace, project.lanes, selectedId, day]);

  const liveKpis = useMemo(() => {
    let demand = 0;
    let fulfilled = 0;
    let lost = 0;
    for (const item of trace) {
      if (item.day > day) continue;
      for (const row of item.nodes) {
        demand += row.demand;
        fulfilled += row.fulfilled;
        lost += row.lost;
      }
    }
    return { fill: demand === 0 ? 1 : fulfilled / demand, lost, demand };
  }, [trace, day]);

  const runCompare = (recoveries = project.scenarios.filter((item) => item.recoveryActions.length > 0)) => {
    const worker = workerRef.current;
    if (!worker) return;
    const id = ++jobRef.current;
    setError("");
    setProgress("Running comparison…");
    const onMessage = (event: MessageEvent) => {
      if (event.data.id !== id) return;
      if (event.data.type === "progress") setProgress(`Simulating ${event.data.done}/${event.data.total}`);
      if (event.data.type === "compare") {
        setComparison(event.data.result);
        setProgress("");
        worker.removeEventListener("message", onMessage);
      }
      if (event.data.type === "error") {
        setError(event.data.message);
        setProgress("");
        worker.removeEventListener("message", onMessage);
      }
    };
    worker.addEventListener("message", onMessage);
    worker.postMessage({
      id,
      type: "compare",
      project,
      disrupted: scenario,
      recoveries,
      runs,
    } satisfies WorkerRequest);
  };

  const runRecommend = () => {
    const worker = workerRef.current;
    if (!worker) return;
    const id = ++jobRef.current;
    setProgress("Screening candidate plans…");
    const onMessage = (event: MessageEvent) => {
      if (event.data.id !== id) return;
      if (event.data.type === "recommend") {
        const result = event.data.result as RecommendationResult;
        setRecommendation(result);
        setProgress("");
        worker.removeEventListener("message", onMessage);
        const recoveries = result.candidates
          .filter((plan) => plan.actions.length > 0)
          .slice(0, 3)
          .map((plan) => ({
            id: `plan-${plan.id}`.slice(0, 80),
            name: plan.name,
            disruptions: scenario.disruptions,
            recoveryActions: plan.actions,
          }));
        runCompare(recoveries);
      }
      if (event.data.type === "error") {
        setError(event.data.message);
        setProgress("");
        worker.removeEventListener("message", onMessage);
      }
    };
    worker.addEventListener("message", onMessage);
    worker.postMessage({ id, type: "recommend", project, scenario, runs } satisfies WorkerRequest);
  };

  const playDisruption = (next: Project) => {
    commit(next);
    setDay(1);
    setComparison(null);
    setRecommendation(null);
    setPlaying(!reducedMotion);
  };

  const applyDisruption = (disruption: Disruption) => {
    const next = clone(project);
    const current = activeScenario(next);
    current.disruptions = [...current.disruptions.filter((item) => item.id !== disruption.id), disruption];
    next.scenarios = [current, ...next.scenarios.filter((item) => item.id !== current.id)];
    playDisruption(next);
  };

  const applyPlan = (plan: CandidatePlan) => {
    const next = clone(project);
    const created: Scenario = {
      id: `plan-${plan.id}`.slice(0, 80),
      name: plan.name,
      disruptions: scenario.disruptions,
      recoveryActions: plan.actions,
    };
    next.scenarios = [created, ...next.scenarios.filter((item) => item.id !== created.id)];
    setSelectedPlan(plan);
    commit(next);
  };

  const exportReport = () => {
    if (!comparison) {
      setError("Run a comparison before exporting the decision report.");
      return;
    }
    downloadText("novaripple-report.html", buildDecisionReport(project, scenario, comparison, selectedPlan), "text/html");
    const actions = (selectedPlan?.actions ?? scenario.recoveryActions).map((action) => [
      "Draft — not an order",
      action.type,
      action.id,
    ]);
    downloadText("novaripple-proposed-actions.csv", toCsv(["label", "type", "id"], actions), "text/csv");
  };

  const guideAction = () => {
    if (guideStep === 0) setGuideStep(1);
    else if (guideStep === 1) {
      playDisruption(closeMainSupplierDisruption(project));
      setGuideStep(2);
    } else if (guideStep === 2) {
      setPlaying(true);
      setGuideStep(3);
    } else if (guideStep === 3) {
      runRecommend();
      setGuideStep(4);
    } else if (guideStep === 4) {
      runCompare();
      setGuideStep(null);
    }
  };

  const stockoutDays = useMemo(() => new Set(trace.filter((item) => item.customerStockout).map((item) => item.day)), [trace]);

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} width="36" height="36" alt="" />
          <div>
            <h1>NovaRipple</h1>
            <span>Break a supply chain on purpose</span>
          </div>
        </div>
        <label className="row">
          <span className="muted">Project</span>
          <select
            aria-label="Project selector"
            value={project.id}
            onChange={(event) => {
              const id = event.target.value;
              if (id === "tpl-bicycle") {
                const next = getTemplate("bicycle");
                next.scenarios = [{ id: "working", name: "Working scenario", disruptions: [], recoveryActions: [] }];
                commit(next);
              }
              if (id === "tpl-seasonal") {
                const next = getTemplate("seasonal");
                next.scenarios = [{ id: "working", name: "Working scenario", disruptions: [], recoveryActions: [] }];
                commit(next);
              }
              if (id === "tpl-single") {
                const next = getTemplate("single");
                next.scenarios = [{ id: "working", name: "Working scenario", disruptions: [], recoveryActions: [] }];
                commit(next);
              }
            }}
          >
            <option value="tpl-bicycle">European bicycle distributor</option>
            <option value="tpl-seasonal">Seasonal retail surge</option>
            <option value="tpl-single">Single-supplier components</option>
            {!["tpl-bicycle", "tpl-seasonal", "tpl-single"].includes(project.id) && (
              <option value={project.id}>{project.name}</option>
            )}
          </select>
        </label>
        <div className="header-actions">
          <button className="btn" type="button" onClick={() => setDialog("import")}>Import</button>
          <button className="btn" type="button" onClick={() => downloadText(`${project.id}.json`, exportNativeJson(project), "application/json")}>
            Save
          </button>
          <button className="btn" type="button" onClick={() => setDialog("edit")}>Edit</button>
          <button className="btn" type="button" onClick={() => setGuideStep(0)}>Guide</button>
          <details className="more">
            <summary className="btn">More</summary>
            <div className="more-menu">
              <button className="btn" type="button" onClick={() => setDialog("assumptions")}>Assumptions</button>
              <button className="btn" type="button" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
                {theme === "dark" ? "Light theme" : "Dark theme"}
              </button>
              <button
                className="btn danger"
                type="button"
                onClick={() => {
                  if (window.confirm("Reset to the bicycle demonstration project?")) {
                    const next = bicycleTemplate();
                    next.scenarios = [{ id: "working", name: "Working scenario", disruptions: [], recoveryActions: [] }];
                    commit(next);
                    setPlaying(false);
                    setDay(1);
                  }
                }}
              >
                Reset demo
              </button>
              <button className="btn" type="button" disabled={history.length === 0} onClick={() => {
                const previous = history[history.length - 1];
                if (!previous) return;
                setFuture((items) => [project, ...items]);
                setHistory((items) => items.slice(0, -1));
                setProject(previous);
              }}>Undo</button>
              <button className="btn" type="button" disabled={future.length === 0} onClick={() => {
                const next = future[0];
                if (!next) return;
                setHistory((items) => [...items, project]);
                setFuture((items) => items.slice(1));
                setProject(next);
              }}>Redo</button>
            </div>
          </details>
        </div>
      </header>

      {notice && <p className="warning" style={{ margin: "8px 16px" }}>{notice}</p>}
      {error && <p className="error" style={{ margin: "8px 16px" }} role="alert">{error}</p>}

      {guideStep !== null && (
        <aside className="panel guide" aria-live="polite">
          <div>
            <h2>Guided demo · step {guideStep + 1} of 5</h2>
            <p>
              {[
                "This is a synthetic European bicycle network. Suppliers feed Rotterdam, then regional warehouses and customer hubs.",
                "Close the main overseas supplier for 21 days starting on day 8.",
                "Play the timeline and watch shortages appear downstream.",
                "Generate candidate recovery plans. These are heuristics, not guaranteed optima.",
                "Compare plans and export a decision report.",
              ][guideStep]}
            </p>
          </div>
          <div className="row">
            <button className="btn primary" type="button" onClick={guideAction}>Continue</button>
            <button className="btn" type="button" onClick={() => setGuideStep(null)}>Skip</button>
          </div>
        </aside>
      )}

      <section className="kpi-strip" aria-label="Current run indicators">
        <article className="kpi">
          <span className="muted">Fill rate so far</span>
          <strong>{pct(liveKpis.fill)}</strong>
        </article>
        <article className="kpi">
          <span className="muted">Lost units so far</span>
          <strong>{Math.round(liveKpis.lost)}</strong>
        </article>
        <article className="kpi">
          <span className="muted">Active shocks</span>
          <strong>{scenario.disruptions.length}</strong>
        </article>
        <article className="kpi">
          <span className="muted">{comparison ? "Disrupted profit" : "Day"}</span>
          <strong>
            {comparison
              ? money(comparison.scenarios.find((row) => row.kind === "disrupted")?.aggregate.meanProfit ?? 0, project.currency)
              : `${day} / ${project.horizonDays}`}
          </strong>
        </article>
      </section>

      <main className="workspace">
        <aside className="panel side">
          <h2>Disruptions</h2>
          <p className="muted">Apply a shock, then watch it move through the network. Synthetic demo data.</p>
          <div className="stack">
            <button className="btn primary" type="button" onClick={() => playDisruption(closeMainSupplierDisruption(project))}>
              Close the main supplier
            </button>
            <button className="btn" type="button" onClick={() => {
              const lane = project.lanes[0];
              if (!lane) return;
              applyDisruption({ id: "preset-lane", type: "lane_closure", laneId: lane.id, startDay: 8, endDay: 28 });
            }}>Close a key route</button>
            <button className="btn" type="button" onClick={() => applyDisruption({ id: "preset-demand", type: "demand_change", factor: 1.5, startDay: 10, endDay: 30 })}>
              Demand surge of 50%
            </button>
            <button className="btn" type="button" onClick={() => applyDisruption({ id: "preset-cost", type: "cost_increase", factor: 1.2, startDay: 8, endDay: 28 })}>
              Supplier cost increase of 20%
            </button>
          </div>
          {scenario.disruptions.length > 0 && (
            <>
              <h3 style={{ marginTop: 16 }}>Active disruptions</h3>
              <ul>
                {scenario.disruptions.map((item) => (
                  <li key={item.id}>{disruptionLabel(project, item)} · days {item.startDay}–{item.endDay}</li>
                ))}
              </ul>
            </>
          )}
          <h2>Recovery</h2>
          <label className="stack">
            Monte Carlo runs
            <input type="number" min={1} max={LIMITS.maxMonteCarloRuns} value={runs} onChange={(event) => setRuns(Number(event.target.value))} />
          </label>
          <div className="stack" style={{ marginTop: 8 }}>
            <button className="btn primary" type="button" onClick={runRecommend}>Generate recovery plans</button>
            <button className="btn" type="button" onClick={() => runCompare()}>Compare scenarios</button>
            <button className="btn" type="button" onClick={() => workerRef.current?.postMessage({ type: "cancel", id: jobRef.current })}>
              Cancel run
            </button>
          </div>
          {progress && <p className="muted">{progress}</p>}
          {scenario.recoveryActions.length > 0 && (
            <p className="muted">Applied actions: {scenario.recoveryActions.map((action) => action.type).join(", ")}</p>
          )}
        </aside>

        <NetworkView
          project={project}
          scenario={scenario}
          day={day}
          trace={dayTrace}
          selectedId={selectedId}
          reducedMotion={reducedMotion}
          onSelect={setSelectedId}
        />

        <aside className="panel side">
          <h2>Node inspector</h2>
          {selectedNode ? (
            <>
              <p><strong>{selectedNode.name}</strong></p>
              <p className="muted">{selectedNode.type}{selectedNode.region ? ` · ${selectedNode.region}` : ""}</p>
              <h3>Inventory</h3>
              {selectedInventory.length === 0 && <p className="muted">This node does not hold stock.</p>}
              {selectedInventory.map((row) => {
                const state = dayTrace?.nodes.find((item) => item.nodeId === row.nodeId && item.skuId === row.skuId);
                const onHand = state ? state.endOnHand : row.onHand;
                const fill = Math.max(0, Math.min(1, onHand / Math.max(row.orderUpTo, 1)));
                return (
                  <div className="stock-row" key={row.skuId}>
                    <div className="row" style={{ justifyContent: "space-between" }}>
                      <span>{skuName(project, row.skuId)}</span>
                      <span>{onHand} on hand{state ? ` · lost ${state.lost}` : ""}</span>
                    </div>
                    <div className="gauge" aria-hidden="true"><span style={{ width: `${fill * 100}%` }} /></div>
                  </div>
                );
              })}
              <h3>Incoming shipments</h3>
              {incoming.length === 0 && <p className="muted">No shipments arrive at this node in the next 14 days.</p>}
              {incoming.length > 0 && <p className="muted">Arrivals over the next 14 days, grouped by route and product.</p>}
              {incoming.map((item) => (
                <p key={`${item.laneId}-${item.skuId}`}>
                  {skuName(project, item.skuId)} · {item.quantity} units inbound · {laneName(project, item.laneId)} · next arrival day {item.nextArrival}
                </p>
              ))}
            </>
          ) : (
            <p className="muted">Select a node on the network.</p>
          )}
        </aside>
      </main>

      <section className="panel timeline">
        <div className="row">
          <button className="btn" type="button" onClick={() => setPlaying((value) => !value)}>{playing ? "Pause" : "Play"}</button>
          <label>
            Speed
            <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
              <option value={4}>4×</option>
            </select>
          </label>
          <span>Day {day} / {project.horizonDays}</span>
          <span className="muted">Displayed run 1. Aggregate KPIs use all runs.</span>
        </div>
        <input
          aria-label="Day scrubber"
          type="range"
          min={1}
          max={project.horizonDays}
          value={day}
          onChange={(event) => setDay(Number(event.target.value))}
        />
        <div className="markers" aria-hidden="true">
          {scenario.disruptions.map((item) => (
            <span
              key={item.id}
              className="marker disruption"
              style={{ left: `${((item.startDay - 1) / Math.max(1, project.horizonDays - 1)) * 100}%` }}
            />
          ))}
          {[...stockoutDays].map((stockDay) => (
            <span
              key={stockDay}
              className="marker stockout"
              style={{ left: `${((stockDay - 1) / Math.max(1, project.horizonDays - 1)) * 100}%` }}
            />
          ))}
        </div>
      </section>

      <section className="panel comparison">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2>Scenario comparison</h2>
          <button className="btn" type="button" onClick={exportReport}>Export decision report</button>
        </div>
        {!comparison && <p className="muted">Compare scenarios to see fill rate, profit, and the range of simulated futures.</p>}
        {comparison && (
          <>
            <p className="muted">
              Profit is sales revenue minus cost of goods sold, transport, holding, and recovery costs. Unsold and in-transit stock stays valued, so buying buffer inventory is not treated as a pure loss. A closed supplier can still destroy profit through lost sales.
              The unlucky tenth of runs is at or below the lower profit figure; the fortunate tenth is at or above the upper figure.
            </p>
            <div className="kpis">
              {comparison.scenarios.map((row) => (
                <article className="kpi" key={row.scenarioId}>
                  <span className="muted">{row.scenarioName}</span>
                  <strong>{pct(row.aggregate.meanFillRate)}</strong>
                  <span>Mean profit {money(row.aggregate.meanProfit, project.currency)}</span>
                  <div className="muted">
                    Lost sales {money(row.aggregate.meanLostRevenue, project.currency)}
                  </div>
                  <div className="muted">
                    Profit range {money(row.aggregate.p10Profit, project.currency)} to {money(row.aggregate.p90Profit, project.currency)}
                  </div>
                </article>
              ))}
            </div>
            <div className="chart-legend muted">
              <span>Fill-rate chart: teal is the average, indigo is the worse-service tenth of runs.</span>
              <span>Profit chart includes normal operation, the disruption, and recovery plans.</span>
            </div>
            <div className="charts">
              <Suspense fallback={<p>Loading charts…</p>}>
                <Charts comparison={comparison} />
                <CostCharts comparison={comparison} currency={project.currency} />
              </Suspense>
            </div>
          </>
        )}
        {recommendation && (
          <>
            <h3>Candidate recovery plans</h3>
            <p className="muted">{recommendation.notes[0]} Target fill rate {pct(recommendation.targetFillRate)}. Plans that restore that service level are ranked by profit; plans that miss it are ranked by fill rate.</p>
            <table>
              <thead>
                <tr><th>Rank</th><th>Plan</th><th>Fill rate</th><th>Mean profit</th><th></th></tr>
              </thead>
              <tbody>
                {recommendation.candidates.map((plan) => (
                  <tr key={plan.id}>
                    <td>{plan.rank}</td>
                    <td>{plan.name}</td>
                    <td>{pct(plan.aggregate?.meanFillRate ?? 0)}</td>
                    <td>{money(plan.aggregate?.meanProfit ?? 0, project.currency)}</td>
                    <td><button className="btn" type="button" onClick={() => applyPlan(plan)}>Apply</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      {dialog === "assumptions" && (
        <div className="dialog-backdrop" onClick={() => setDialog(null)}>
          <div className="dialog" onClick={(event) => event.stopPropagation()}>
            <h2>Model assumptions</h2>
            <ul>
              <li>Days run from 1 to the horizon. Disruption and action intervals are inclusive.</li>
              <li>Unmet customer demand is lost sales. There is no backorder in v1.</li>
              <li>Disruptions affect new dispatches only. Shipments already in transit keep their arrival day.</li>
              <li>Standby lanes carry nothing until a recovery action activates them.</li>
              <li>Results are estimates under the project assumptions. Currency is {project.currency}; no conversion is applied.</li>
            </ul>
            <button className="btn" type="button" onClick={() => setDialog(null)}>Close</button>
          </div>
        </div>
      )}

      {dialog === "import" && (
        <ImportDialog
          project={project}
          preview={importPreview}
          errors={importErrors}
          assumptions={iiAssumptions}
          onClose={() => {
            setDialog(null);
            setImportPreview(null);
            setImportErrors([]);
            setIiAssumptions([]);
          }}
          onPreview={(next, errors, assumptions) => {
            setImportPreview(next);
            setImportErrors(errors);
            setIiAssumptions(assumptions);
          }}
          onApply={(next) => {
            commit(next);
            setDialog(null);
            setImportPreview(null);
          }}
        />
      )}

      {dialog === "edit" && (
        <EditDialog
          project={project}
          onClose={() => setDialog(null)}
          onApply={(next) => {
            const result = validateProject(next);
            if (!result.ok || !result.project) {
              setError(result.errors.map((item) => item.message).join("; "));
              return;
            }
            commit(result.project);
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}

function ImportDialog({
  project,
  preview,
  errors,
  assumptions,
  onClose,
  onPreview,
  onApply,
}: {
  project: Project;
  preview: Project | null;
  errors: string[];
  assumptions: string[];
  onClose: () => void;
  onPreview: (project: Project | null, errors: string[], assumptions: string[]) => void;
  onApply: (project: Project) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [assignments, setAssignments] = useState<Record<string, FileKind>>({});
  const [iiRaw, setIiRaw] = useState<unknown>(null);
  const [skuChoices, setSkuChoices] = useState<{ sku: string; name: string }[]>([]);
  const [selectedSkus, setSelectedSkus] = useState<string[]>([]);

  async function previewFiles(nextFiles: File[], nextAssignments: Record<string, FileKind>) {
    setIiRaw(null);
    setSkuChoices([]);
    setSelectedSkus([]);
    const tables: { type: CsvTableName; text: string; filename: string }[] = [];
    for (const file of nextFiles) {
      if (file.size > LIMITS.maxUploadBytes) {
        onPreview(null, [`${file.name} exceeds 10 MB`], []);
        return;
      }
      const assigned = nextAssignments[file.name];
      const kind = assigned ?? guessKind(file.name);
      if (kind === "json" || kind === "ii" || (!kind && file.name.toLowerCase().endsWith(".json"))) {
        const text = await file.text();
        const raw = JSON.parse(text) as { schemaVersion?: number };
        if (kind === "ii" || raw.schemaVersion === 3) {
          const ii = previewInventoryIntelligence(raw);
          setIiRaw(raw);
          if (ii.skuChoices) {
            setSkuChoices(ii.skuChoices);
            setSelectedSkus(ii.skuChoices.slice(0, LIMITS.maxSkus).map((item) => item.sku));
            onPreview(null, [], ii.assumptions);
            return;
          }
          onPreview(ii.project ?? null, ii.errors, ii.assumptions);
          return;
        }
        const native = importNativeJson(text);
        onPreview(native.project ?? null, native.errors.map((item) => item.message), []);
        return;
      }
      if (kind === "xlsx" || file.name.toLowerCase().endsWith(".xlsx")) {
        const { workbookToTables } = await import("@novaripple/importer");
        tables.push(...(await workbookToTables(await file.arrayBuffer())));
        continue;
      }
      if (!kind) {
        onPreview(null, [`Assign a table type for ${file.name}`], []);
        return;
      }
      tables.push({ type: kind, text: await file.text(), filename: file.name });
    }
    if (tables.length === 0) {
      onPreview(null, ["Choose one or more project files to preview."], []);
      return;
    }
    const assembled = assembleProjectFromTables(tables, {
      id: "imported-csv",
      name: "Imported CSV project",
      description: "Imported from CSV or workbook tables",
      currency: project.currency,
      startDate: project.startDate,
      horizonDays: project.horizonDays,
      seed: project.seed,
    });
    onPreview(
      assembled.project ?? null,
      assembled.errors.map((item) => `${item.path}: ${item.message}`),
      assembled.warnings.map((item) => item.message),
    );
  }

  return (
    <div className="dialog-backdrop">
      <div className="dialog">
        <h2>Import</h2>
        <p className="muted">Preview first. Invalid imports leave the current project unchanged. Maximum file size 10 MB.</p>
        <div className="row">
          {Object.entries(CSV_TEMPLATES).map(([name, text]) => (
            <button key={name} className="btn" type="button" onClick={() => downloadText(`${name}.csv`, text, "text/csv")}>
              {name} CSV
            </button>
          ))}
          <button
            className="btn"
            type="button"
            onClick={() => {
              void import("@novaripple/importer").then(async (mod) => {
                const buffer = await mod.buildWorkbookTemplate();
                const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.href = url;
                link.download = "novaripple-template.xlsx";
                link.click();
                URL.revokeObjectURL(url);
              });
            }}
          >
            Workbook template
          </button>
        </div>
        <input
          aria-label="Upload project files"
          type="file"
          multiple
          onChange={(event) => {
            const nextFiles = [...(event.target.files ?? [])];
            setFiles(nextFiles);
            void previewFiles(nextFiles, assignments).catch((err: unknown) =>
              onPreview(null, [err instanceof Error ? err.message : String(err)], []),
            );
          }}
        />
        {files.map((file) => (
          <label className="stack" key={file.name}>
            Type for {file.name}
            <select
              aria-label={`File type for ${file.name}`}
              value={assignments[file.name] ?? guessKind(file.name) ?? ""}
              onChange={(event) => {
                const next = { ...assignments, [file.name]: event.target.value as FileKind };
                setAssignments(next);
                void previewFiles(files, next).catch((err: unknown) =>
                  onPreview(null, [err instanceof Error ? err.message : String(err)], []),
                );
              }}
            >
              <option value="">Choose type</option>
              <option value="nodes">nodes</option>
              <option value="lanes">lanes</option>
              <option value="skus">skus</option>
              <option value="supplierOffers">supplierOffers</option>
              <option value="inventory">inventory</option>
              <option value="demand">demand</option>
              <option value="initialShipments">initialShipments</option>
              <option value="json">native JSON</option>
              <option value="ii">Inventory Intelligence backup</option>
              <option value="xlsx">workbook</option>
            </select>
          </label>
        ))}
        {skuChoices.length > 0 && (
          <fieldset className="sku-choices">
            <legend>Choose up to {LIMITS.maxSkus} SKUs</legend>
            {skuChoices.map((item) => {
              const checked = selectedSkus.includes(item.sku);
              return (
                <label key={item.sku} className="row">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      setSelectedSkus((current) =>
                        checked ? current.filter((sku) => sku !== item.sku) : [...current, item.sku],
                      );
                    }}
                  />
                  {item.sku} · {item.name}
                </label>
              );
            })}
            <button
              className="btn"
              type="button"
              disabled={selectedSkus.length === 0 || selectedSkus.length > LIMITS.maxSkus}
              onClick={() => {
                const ii = previewInventoryIntelligence(iiRaw, selectedSkus);
                onPreview(ii.project ?? null, ii.errors, ii.assumptions);
              }}
            >
              Preview selected SKUs
            </button>
          </fieldset>
        )}
        {errors.length > 0 && (
          <div role="alert">
            {errors.map((item) => <p className="error" key={item}>{item}</p>)}
          </div>
        )}
        {assumptions.map((item) => <p className="muted" key={item}>{item}</p>)}
        {preview && <p>Preview ready: {preview.name} · {preview.nodes.length} nodes · {preview.skus.length} SKUs</p>}
        <div className="row">
          <button className="btn primary" type="button" disabled={!preview} onClick={() => preview && onApply(preview)}>Replace project</button>
          <button className="btn" type="button" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

type FileKind = CsvTableName | "json" | "ii" | "xlsx";

function guessKind(name: string): FileKind | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".xlsx")) return "xlsx";
  if (lower.endsWith(".json")) return "json";
  if (lower.includes("sku")) return "skus";
  if (lower.includes("node")) return "nodes";
  if (lower.includes("lane")) return "lanes";
  if (lower.includes("offer")) return "supplierOffers";
  if (lower.includes("invent")) return "inventory";
  if (lower.includes("demand")) return "demand";
  if (lower.includes("ship")) return "initialShipments";
  return null;
}

function EditDialog({
  project,
  onClose,
  onApply,
}: {
  project: Project;
  onClose: () => void;
  onApply: (project: Project) => void;
}) {
  const [draft, setDraft] = useState(() => clone(project));
  const [nodeName, setNodeName] = useState("New warehouse");
  return (
    <div className="dialog-backdrop">
      <div className="dialog">
        <h2>Edit network</h2>
        <p className="muted">Changes are validated before they replace the current project.</p>
        <div className="row">
          <input aria-label="New node name" value={nodeName} onChange={(event) => setNodeName(event.target.value)} />
          <button
            className="btn"
            type="button"
            onClick={() => {
              const id = `WH-${draft.nodes.length + 1}`;
              setDraft({
                ...draft,
                nodes: [...draft.nodes, { id, name: nodeName, type: "warehouse", x: 300, y: 200 }],
              });
            }}
          >
            Add warehouse
          </button>
        </div>
        <ul>
          {draft.nodes.map((node) => (
            <li key={node.id}>
              {node.name} ({node.type})
              <button
                className="btn"
                type="button"
                onClick={() => {
                  const deps = draft.lanes.filter((lane) => lane.from === node.id || lane.to === node.id);
                  if (deps.length > 0 && !window.confirm(`Remove ${node.name} and ${deps.length} dependent lanes?`)) return;
                  setDraft({
                    ...draft,
                    nodes: draft.nodes.filter((item) => item.id !== node.id),
                    lanes: draft.lanes.filter((lane) => lane.from !== node.id && lane.to !== node.id),
                    inventory: draft.inventory.filter((row) => row.nodeId !== node.id),
                    demand: draft.demand.filter((row) => row.customerId !== node.id),
                    supplierOffers: draft.supplierOffers.filter((row) => row.supplierId !== node.id),
                  });
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
        <div className="row">
          <button className="btn primary" type="button" onClick={() => onApply(draft)}>Apply changes</button>
          <button className="btn" type="button" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
