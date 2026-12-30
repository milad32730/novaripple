import type { Project } from "./types.js";

const DEFAULT_SEED = 32730;

export function bicycleTemplate(): Project {
  return {
    schemaVersion: 1,
    id: "tpl-bicycle",
    name: "European bicycle distributor",
    description:
      "Synthetic demonstration network for a European bicycle distributor. All figures are invented for simulation, not operational data.",
    currency: "EUR",
    startDate: "2026-03-01",
    horizonDays: 90,
    seed: DEFAULT_SEED,
    skus: [
      { id: "CITY", name: "City bicycle" },
      { id: "FOLD", name: "Folding bicycle" },
    ],
    nodes: [
      { id: "SUP-OVERSEAS", name: "Overseas factory", type: "supplier", region: "East Asia", x: 78, y: 86 },
      { id: "SUP-REGIONAL", name: "Regional factory", type: "supplier", region: "Poland", x: 724, y: 248 },
      { id: "SUP-STANDBY", name: "Standby supplier", type: "supplier", region: "Netherlands", x: 132, y: 268 },
      { id: "WH-RTM", name: "Rotterdam DC", type: "warehouse", region: "Netherlands", x: 318, y: 236 },
      { id: "WH-HAM", name: "Hamburg warehouse", type: "warehouse", region: "Germany", x: 488, y: 118 },
      { id: "WH-LYO", name: "Lyon warehouse", type: "warehouse", region: "France", x: 352, y: 408 },
      { id: "CU-AMS", name: "Amsterdam hub", type: "customer", region: "Netherlands", x: 248, y: 118 },
      { id: "CU-BER", name: "Berlin hub", type: "customer", region: "Germany", x: 612, y: 168 },
      { id: "CU-PAR", name: "Paris hub", type: "customer", region: "France", x: 188, y: 392 },
      { id: "CU-MIL", name: "Milan hub", type: "customer", region: "Italy", x: 500, y: 468 },
    ],
    lanes: [
      lane("LN-OV-RTM", "SUP-OVERSEAS", "WH-RTM", 9, 0.12, 4, 80, 18, 1, 1),
      lane("LN-RG-RTM", "SUP-REGIONAL", "WH-RTM", 5, 0.06, 2, 8, 26, 2, 1),
      { ...lane("LN-SB-RTM", "SUP-STANDBY", "WH-RTM", 3, 0.04, 1, 36, 34, 3, 1), standby: true },
      lane("LN-RTM-HAM", "WH-RTM", "WH-HAM", 2, 0.05, 1, 40, 6, 1, 1),
      lane("LN-RTM-LYO", "WH-RTM", "WH-LYO", 3, 0.05, 1, 40, 7, 1, 1),
      lane("LN-RG-HAM", "SUP-REGIONAL", "WH-HAM", 6, 0.08, 2, 16, 28, 2, 1),
      lane("LN-HAM-AMS", "WH-HAM", "CU-AMS", 1, 0.03, 1, 24, 3, 1, 1),
      lane("LN-HAM-BER", "WH-HAM", "CU-BER", 2, 0.04, 1, 24, 4, 1, 1),
      lane("LN-LYO-PAR", "WH-LYO", "CU-PAR", 2, 0.04, 1, 24, 4, 1, 1),
      lane("LN-LYO-MIL", "WH-LYO", "CU-MIL", 2, 0.05, 1, 22, 5, 1, 1),
      lane("LN-RTM-AMS", "WH-RTM", "CU-AMS", 2, 0.04, 1, 16, 5, 2, 1),
    ],
    inventory: [
      inv("WH-RTM", "CITY", 78, 155, 225, 0.18),
      inv("WH-RTM", "FOLD", 28, 58, 88, 0.22),
      inv("WH-HAM", "CITY", 70, 40, 90, 0.2),
      inv("WH-HAM", "FOLD", 28, 16, 40, 0.24),
      inv("WH-LYO", "CITY", 64, 38, 86, 0.2),
      inv("WH-LYO", "FOLD", 26, 15, 38, 0.24),
      inv("CU-AMS", "CITY", 14, 10, 24, 0.28),
      inv("CU-AMS", "FOLD", 8, 4, 12, 0.32),
      inv("CU-BER", "CITY", 14, 12, 26, 0.28),
      inv("CU-BER", "FOLD", 8, 4, 12, 0.32),
      inv("CU-PAR", "CITY", 14, 12, 28, 0.28),
      inv("CU-PAR", "FOLD", 9, 5, 13, 0.32),
      inv("CU-MIL", "CITY", 14, 9, 22, 0.28),
      inv("CU-MIL", "FOLD", 7, 4, 11, 0.32),
    ],
    demand: [
      dem("CU-AMS", "CITY", 4, 0.25, 85, 295),
      dem("CU-AMS", "FOLD", 1.4, 0.3, 110, 370),
      dem("CU-BER", "CITY", 5, 0.25, 85, 295),
      dem("CU-BER", "FOLD", 1.6, 0.3, 110, 370),
      dem("CU-PAR", "CITY", 5.5, 0.28, 90, 300),
      dem("CU-PAR", "FOLD", 1.8, 0.3, 115, 375),
      dem("CU-MIL", "CITY", 3.5, 0.25, 80, 290),
      dem("CU-MIL", "FOLD", 1.2, 0.3, 105, 365),
    ],
    supplierOffers: [
      offer("SUP-OVERSEAS", "CITY", 210, 40),
      offer("SUP-OVERSEAS", "FOLD", 260, 18),
      offer("SUP-REGIONAL", "CITY", 248, 3),
      offer("SUP-REGIONAL", "FOLD", 305, 1),
      offer("SUP-STANDBY", "CITY", 228, 20),
      offer("SUP-STANDBY", "FOLD", 286, 10),
    ],
    initialShipments: [
      { laneId: "LN-OV-RTM", skuId: "CITY", quantity: 38, arrivalDay: 3, acquisitionCost: 210 },
      { laneId: "LN-OV-RTM", skuId: "CITY", quantity: 38, arrivalDay: 6, acquisitionCost: 210 },
      { laneId: "LN-OV-RTM", skuId: "FOLD", quantity: 12, arrivalDay: 4, acquisitionCost: 260 },
      { laneId: "LN-RTM-HAM", skuId: "CITY", quantity: 8, arrivalDay: 2 },
      { laneId: "LN-RTM-LYO", skuId: "CITY", quantity: 8, arrivalDay: 3 },
    ],
    scenarios: [
      {
        id: "close-main-supplier",
        name: "Close the main supplier",
        disruptions: [
          {
            id: "d-overseas-outage",
            type: "supplier_outage",
            supplierId: "SUP-OVERSEAS",
            startDay: 8,
            endDay: 28,
          },
        ],
        recoveryActions: [],
      },
    ],
  };
}

export function seasonalTemplate(): Project {
  return {
    schemaVersion: 1,
    id: "tpl-seasonal",
    name: "Seasonal retail surge",
    description:
      "Synthetic e-commerce network with limited warehouse capacity and a holiday demand spike. Figures are invented.",
    currency: "EUR",
    startDate: "2026-11-01",
    horizonDays: 60,
    seed: DEFAULT_SEED,
    skus: [
      { id: "GIFT", name: "Gift set" },
      { id: "TOY", name: "Toy kit" },
    ],
    nodes: [
      { id: "SUP-NORTH", name: "Northern mill", type: "supplier", region: "Sweden", x: 90, y: 120 },
      { id: "SUP-SOUTH", name: "Southern mill", type: "supplier", region: "Portugal", x: 90, y: 300 },
      { id: "WH-ECOM", name: "E-com warehouse", type: "warehouse", region: "Belgium", x: 320, y: 210 },
      { id: "CU-WEB", name: "Web demand pool", type: "customer", region: "EU online", x: 560, y: 120 },
      { id: "CU-MKT", name: "Marketplace pool", type: "customer", region: "EU marketplaces", x: 560, y: 300 },
    ],
    lanes: [
      lane("LN-N-WH", "SUP-NORTH", "WH-ECOM", 4, 0.08, 2, 50, 4, 1, 1),
      lane("LN-S-WH", "SUP-SOUTH", "WH-ECOM", 6, 0.1, 3, 40, 3.5, 2, 1),
      lane("LN-WH-WEB", "WH-ECOM", "CU-WEB", 1, 0.04, 1, 36, 1.2, 1, 1),
      lane("LN-WH-MKT", "WH-ECOM", "CU-MKT", 2, 0.05, 1, 30, 1.4, 1, 1),
    ],
    inventory: [
      inv("WH-ECOM", "GIFT", 180, 90, 220, 0.08),
      inv("WH-ECOM", "TOY", 140, 70, 180, 0.07),
      inv("CU-WEB", "GIFT", 40, 24, 55, 0.1),
      inv("CU-WEB", "TOY", 30, 18, 42, 0.1),
      inv("CU-MKT", "GIFT", 28, 16, 40, 0.1),
      inv("CU-MKT", "TOY", 22, 12, 32, 0.1),
    ],
    demand: [
      dem("CU-WEB", "GIFT", 8, 0.3, 12, 18.4),
      dem("CU-WEB", "TOY", 6, 0.3, 10, 15.1),
      dem("CU-MKT", "GIFT", 5, 0.28, 11, 17.4),
      dem("CU-MKT", "TOY", 4, 0.28, 9, 14.1),
    ],
    supplierOffers: [
      offer("SUP-NORTH", "GIFT", 6.4, 28),
      offer("SUP-NORTH", "TOY", 5.1, 22),
      offer("SUP-SOUTH", "GIFT", 5.9, 24),
      offer("SUP-SOUTH", "TOY", 4.8, 18),
    ],
    initialShipments: [{ laneId: "LN-N-WH", skuId: "GIFT", quantity: 20, arrivalDay: 3, acquisitionCost: 6.4 }],
    scenarios: [
      {
        id: "holiday-spike",
        name: "Holiday demand spike",
        disruptions: [
          {
            id: "d-holiday",
            type: "demand_change",
            factor: 1.5,
            startDay: 20,
            endDay: 40,
          },
        ],
        recoveryActions: [],
      },
    ],
  };
}

export function singleSupplierTemplate(): Project {
  return {
    schemaVersion: 1,
    id: "tpl-single",
    name: "Single-supplier manufacturer components",
    description:
      "Synthetic smaller network that demonstrates a single point of failure. Figures are invented.",
    currency: "EUR",
    startDate: "2026-04-01",
    horizonDays: 90,
    seed: DEFAULT_SEED,
    skus: [{ id: "BRKT", name: "Mounting bracket" }],
    nodes: [
      { id: "SUP-ONLY", name: "Sole component plant", type: "supplier", region: "Czechia", x: 100, y: 200 },
      { id: "SUP-ALT", name: "Alternate plant", type: "supplier", region: "Austria", x: 100, y: 340 },
      { id: "WH-PLANT", name: "Plant warehouse", type: "warehouse", region: "Germany", x: 320, y: 220 },
      { id: "CU-LINE-A", name: "Assembly line A", type: "customer", region: "Germany", x: 560, y: 120 },
      { id: "CU-LINE-B", name: "Assembly line B", type: "customer", region: "Germany", x: 560, y: 300 },
    ],
    lanes: [
      lane("LN-ONLY-WH", "SUP-ONLY", "WH-PLANT", 7, 0.1, 3, 40, 2.2, 1, 1),
      { ...lane("LN-ALT-WH", "SUP-ALT", "WH-PLANT", 4, 0.05, 1, 24, 3.4, 2, 1), standby: true },
      lane("LN-WH-A", "WH-PLANT", "CU-LINE-A", 1, 0.02, 1, 20, 0.8, 1, 1),
      lane("LN-WH-B", "WH-PLANT", "CU-LINE-B", 1, 0.02, 1, 20, 0.8, 1, 1),
    ],
    inventory: [
      inv("WH-PLANT", "BRKT", 160, 90, 200, 0.05),
      inv("CU-LINE-A", "BRKT", 24, 12, 30, 0.08),
      inv("CU-LINE-B", "BRKT", 20, 10, 28, 0.08),
    ],
    demand: [dem("CU-LINE-A", "BRKT", 6, 0.2, 14, 18.6), dem("CU-LINE-B", "BRKT", 5, 0.2, 14, 18.6)],
    supplierOffers: [offer("SUP-ONLY", "BRKT", 4.6, 30), offer("SUP-ALT", "BRKT", 5.8, 18)],
    initialShipments: [{ laneId: "LN-ONLY-WH", skuId: "BRKT", quantity: 28, arrivalDay: 5, acquisitionCost: 4.6 }],
    scenarios: [
      {
        id: "sole-supplier-outage",
        name: "Close the sole supplier",
        disruptions: [
          {
            id: "d-sole",
            type: "supplier_outage",
            supplierId: "SUP-ONLY",
            startDay: 8,
            endDay: 28,
          },
        ],
        recoveryActions: [],
      },
    ],
  };
}

export const TEMPLATES = {
  bicycle: bicycleTemplate,
  seasonal: seasonalTemplate,
  single: singleSupplierTemplate,
} as const;

export type TemplateId = keyof typeof TEMPLATES;

export function listTemplates(): { id: TemplateId; name: string; description: string }[] {
  return (Object.keys(TEMPLATES) as TemplateId[]).map((id) => {
    const project = TEMPLATES[id]();
    return { id, name: project.name, description: project.description };
  });
}

export function getTemplate(id: string): Project {
  if (id === "bicycle" || id === "seasonal" || id === "single") return TEMPLATES[id]();
  throw new Error(`Unknown template "${id}". Use bicycle, seasonal, or single.`);
}

export function closeMainSupplierDisruption(project: Project): Project {
  const supplier =
    project.nodes.find((node) => node.id === "SUP-OVERSEAS") ??
    project.nodes.find((node) => node.id === "SUP-ONLY") ??
    project.nodes.find((node) => node.type === "supplier");
  if (!supplier) return project;
  const next = structuredClone(project);
  next.scenarios = [
    {
      id: "close-main-supplier",
      name: "Close the main supplier",
      disruptions: [
        {
          id: "d-main-outage",
          type: "supplier_outage",
          supplierId: supplier.id,
          startDay: 8,
          endDay: 28,
        },
      ],
      recoveryActions: [],
    },
  ];
  return next;
}

function lane(
  id: string,
  from: string,
  to: string,
  leadTimeDays: number,
  lateProbability: number,
  maxExtraDelayDays: number,
  dailyCapacity: number,
  transportCost: number,
  priority: number,
  allocationWeight: number,
) {
  return {
    id,
    from,
    to,
    skuIds: ["CITY", "FOLD", "GIFT", "TOY", "BRKT"].filter((sku) => {
      if (id.includes("OV") || id.includes("RG") || id.includes("SB") || id.includes("RTM") || id.includes("HAM") || id.includes("LYO")) {
        return sku === "CITY" || sku === "FOLD";
      }
      if (id.includes("WH-") || id.includes("N-") || id.includes("S-")) return sku === "GIFT" || sku === "TOY";
      return sku === "BRKT";
    }),
    leadTimeDays,
    lateProbability,
    maxExtraDelayDays,
    dailyCapacity,
    transportCost,
    priority,
    allocationWeight,
  };
}

function inv(nodeId: string, skuId: string, onHand: number, reorderPoint: number, orderUpTo: number, holdingCost: number) {
  return { nodeId, skuId, onHand, reorderPoint, orderUpTo, holdingCost };
}

function dem(
  customerId: string,
  skuId: string,
  meanDailyDemand: number,
  variability: number,
  lostMargin: number,
  unitPrice: number,
) {
  return { customerId, skuId, meanDailyDemand, variability, lostMargin, unitPrice };
}

function offer(supplierId: string, skuId: string, unitCost: number, dailyCapacity: number) {
  return { supplierId, skuId, unitCost, dailyCapacity };
}
