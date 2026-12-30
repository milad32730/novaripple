export type NodeType = "supplier" | "warehouse" | "customer";

export interface Sku {
  id: string;
  name: string;
}

export interface NetworkNode {
  id: string;
  name: string;
  type: NodeType;
  region?: string;
  x?: number;
  y?: number;
}

export interface SupplierOffer {
  supplierId: string;
  skuId: string;
  unitCost: number;
  dailyCapacity: number;
}

export interface InventoryRecord {
  nodeId: string;
  skuId: string;
  onHand: number;
  reorderPoint: number;
  orderUpTo: number;
  holdingCost: number;
}

export interface Lane {
  id: string;
  from: string;
  to: string;
  skuIds: string[];
  leadTimeDays: number;
  lateProbability: number;
  maxExtraDelayDays: number;
  dailyCapacity: number;
  transportCost: number;
  priority: number;
  allocationWeight: number;
  standby?: boolean;
}

export interface DemandRecord {
  customerId: string;
  skuId: string;
  meanDailyDemand: number;
  variability: number;
  lostMargin: number;
  unitPrice?: number;
}

export interface InitialShipment {
  laneId: string;
  skuId: string;
  quantity: number;
  arrivalDay: number;
  acquisitionCost?: number;
}

export type Disruption =
  | {
      id: string;
      type: "supplier_outage";
      supplierId: string;
      startDay: number;
      endDay: number;
    }
  | {
      id: string;
      type: "lane_closure";
      laneId: string;
      startDay: number;
      endDay: number;
    }
  | {
      id: string;
      type: "lead_time_increase";
      laneId?: string;
      extraDays: number;
      startDay: number;
      endDay: number;
    }
  | {
      id: string;
      type: "demand_change";
      customerId?: string;
      factor: number;
      startDay: number;
      endDay: number;
    }
  | {
      id: string;
      type: "cost_increase";
      supplierId?: string;
      factor: number;
      startDay: number;
      endDay: number;
    };

export type RecoveryAction =
  | {
      id: string;
      type: "reroute";
      laneId: string;
      startDay: number;
      endDay: number;
    }
  | {
      id: string;
      type: "increase_buffer";
      nodeIds: string[];
      percent: number;
      startDay: number;
    }
  | {
      id: string;
      type: "expedite_lane";
      laneId: string;
      reduceDays: number;
      surchargePerUnit: number;
      startDay: number;
      endDay: number;
    }
  | {
      id: string;
      type: "emergency_shipment";
      laneId: string;
      skuId: string;
      quantity: number;
      day: number;
    }
  | {
      id: string;
      type: "preposition_supplier";
      laneId: string;
      startDay: number;
      endDay: number;
      activationCost?: number;
    };

export interface Scenario {
  id: string;
  name: string;
  disruptions: Disruption[];
  recoveryActions: RecoveryAction[];
}

export interface Project {
  schemaVersion: 1;
  id: string;
  name: string;
  description: string;
  currency: string;
  startDate: string;
  horizonDays: number;
  seed: number;
  skus: Sku[];
  nodes: NetworkNode[];
  lanes: Lane[];
  inventory: InventoryRecord[];
  demand: DemandRecord[];
  supplierOffers: SupplierOffer[];
  initialShipments: InitialShipment[];
  scenarios: Scenario[];
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  project?: Project;
}

export interface DayDispatch {
  laneId: string;
  skuId: string;
  quantity: number;
  arrivalDay: number;
  emergency: boolean;
}

export interface DayNodeState {
  nodeId: string;
  skuId: string;
  startOnHand: number;
  arrivals: number;
  dispatched: number;
  demand: number;
  fulfilled: number;
  lost: number;
  endOnHand: number;
  incoming: number;
}

export interface DayTrace {
  day: number;
  nodes: DayNodeState[];
  dispatches: DayDispatch[];
  unmetDemand: number;
  totalInventory: number;
  customerStockout: boolean;
}

export interface SkuMetrics {
  skuId: string;
  demand: number;
  fulfilled: number;
  lost: number;
  lostMargin: number;
}

export interface NodeMetrics {
  nodeId: string;
  lostUnits: number;
  stockoutDays: number;
}

export interface RunMetrics {
  fillRate: number;
  demandOccurred: boolean;
  demandUnits: number;
  fulfilledUnits: number;
  lostUnits: number;
  lostMargin: number;
  revenue: number;
  lostRevenue: number;
  purchaseCost: number;
  transportCost: number;
  expeditingSurcharges: number;
  activationCosts: number;
  holdingCost: number;
  totalCost: number;
  cogs: number;
  openingInventoryValue: number;
  endingInventoryValue: number;
  economicCost: number;
  profit: number;
  stockoutDays: number;
  firstStockoutDay: number | null;
  bySku: SkuMetrics[];
  byNode: NodeMetrics[];
}

export interface DaySummary {
  day: number;
  totalInventory: number;
  unmetDemand: number;
  customerStockout: boolean;
}

export interface SimulationRunResult {
  runIndex: number;
  metrics: RunMetrics;
  daily: DaySummary[];
  trace?: DayTrace[];
}

export interface PercentileBand {
  p10: number;
  p50: number;
  p90: number;
}

export interface AggregateMetrics {
  runs: number;
  meanTotalCost: number;
  p10TotalCost: number;
  p50TotalCost: number;
  p90TotalCost: number;
  meanEconomicCost: number;
  p10EconomicCost: number;
  p50EconomicCost: number;
  p90EconomicCost: number;
  meanProfit: number;
  p10Profit: number;
  p50Profit: number;
  p90Profit: number;
  meanRevenue: number;
  meanLostRevenue: number;
  meanFillRate: number;
  p10FillRate: number;
  stockoutProbability: number;
  meanLostUnits: number;
  meanLostMargin: number;
  meanPurchaseCost: number;
  meanTransportCost: number;
  meanExpeditingSurcharges: number;
  meanActivationCosts: number;
  meanHoldingCost: number;
  meanStockoutDays: number;
  dailyInventory: PercentileBand[];
  dailyUnmetDemand: PercentileBand[];
}

export interface PairedComparison {
  meanSavingsVsDisrupted: number;
  shareCheaperThanDisrupted: number;
  meanFillRateDeltaVsDisrupted: number;
  meanFillRateDeltaVsNormal: number;
  meanCostDeltaVsNormal: number;
  meanCostDeltaVsDisrupted: number;
}

export interface ScenarioAggregate {
  scenarioId: string;
  scenarioName: string;
  kind: "normal" | "disrupted" | "recovery";
  aggregate: AggregateMetrics;
  paired?: PairedComparison;
  sampleMetrics: RunMetrics;
}

export interface ComparisonResult {
  seed: number;
  runs: number;
  horizonDays: number;
  currency: string;
  displayedRunIndex: number;
  scenarios: ScenarioAggregate[];
  displayedTrace: DayTrace[];
  displayedScenarioId: string;
}

export interface CandidatePlan {
  id: string;
  name: string;
  actions: RecoveryAction[];
  screening?: AggregateMetrics;
  aggregate?: AggregateMetrics;
  paired?: PairedComparison;
  meetsTarget: boolean;
  rank: number;
}

export interface RecommendationResult {
  targetFillRate: number;
  screenRuns: number;
  fullRuns: number;
  seed: number;
  candidates: CandidatePlan[];
  notes: string[];
}

export interface SimulateOptions {
  seed?: number;
  runIndex?: number;
  includeTrace?: boolean;
}

export interface MonteCarloOptions {
  runs: number;
  seed?: number;
  displayedRunIndex?: number;
  includeDisplayedTrace?: boolean;
  onProgress?: (done: number, total: number) => void;
  shouldCancel?: () => boolean;
}
