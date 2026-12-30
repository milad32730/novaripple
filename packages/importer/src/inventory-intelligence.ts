import { LIMITS, validateProject, type Project } from "@novaripple/engine";

export interface InventoryIntelligencePreview {
  ok: boolean;
  project?: Project;
  assumptions: string[];
  skippedArchived: number;
  skuChoices?: { sku: string; name: string }[];
  errors: string[];
}

interface IiProduct {
  sku: string;
  name: string;
  supplier: string;
  cost: number;
  price: number;
  stock: number;
  reserved: number;
  safety: number;
  demand: number;
  lead: number;
  review: number;
  moq: number;
  status: string;
}

interface IiSupplier {
  id: string;
  name: string;
}

interface IiBackup {
  schemaVersion: number;
  settings?: { currency?: string };
  suppliers: IiSupplier[];
  products: IiProduct[];
}

function slug(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._:-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned.slice(0, 60) || "item";
}

export function previewInventoryIntelligence(
  raw: unknown,
  selectedSkus?: string[],
): InventoryIntelligencePreview {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object") {
    return { ok: false, assumptions: [], skippedArchived: 0, errors: ["Backup is not an object"] };
  }
  const backup = raw as IiBackup;
  if (backup.schemaVersion !== 3) {
    errors.push("Inventory Intelligence import requires schemaVersion 3");
  }
  if (!Array.isArray(backup.suppliers) || !Array.isArray(backup.products) || !backup.settings) {
    errors.push("Backup must include suppliers, products, and settings");
  }
  if (errors.length > 0) return { ok: false, assumptions: [], skippedArchived: 0, errors };

  const archived = backup.products.filter((product) => product.status === "archived");
  const active = backup.products.filter((product) => product.status !== "archived");
  if (active.length > LIMITS.maxSkus && !selectedSkus) {
    return {
      ok: false,
      assumptions: [
        `This backup has ${active.length} active SKUs; NovaRipple allows ${LIMITS.maxSkus}. Choose which SKUs to import.`,
      ],
      skippedArchived: archived.length,
      skuChoices: active.map((product) => ({ sku: product.sku, name: product.name })),
      errors: [],
    };
  }

  const chosen = selectedSkus ? active.filter((product) => selectedSkus.includes(product.sku)) : active.slice(0, LIMITS.maxSkus);
  if (chosen.length === 0) {
    return { ok: false, assumptions: [], skippedArchived: archived.length, errors: ["No active products selected"] };
  }
  if (chosen.length > LIMITS.maxSkus) {
    return {
      ok: false,
      assumptions: [],
      skippedArchived: archived.length,
      errors: [`Select at most ${LIMITS.maxSkus} SKUs`],
    };
  }

  const supplierIds = [...new Set(chosen.map((product) => product.supplier))];
  const suppliers = supplierIds.map((id) => {
    const found = backup.suppliers.find((supplier) => supplier.id === id);
    return { id: `SUP-${slug(id)}`, sourceId: id, name: found?.name ?? id };
  });

  const warehouseId = "WH-CENTRAL";
  const customerId = "CU-HUB";
  const currency = (backup.settings?.currency ?? "EUR").toUpperCase().slice(0, 3);

  const project: Project = {
    schemaVersion: 1,
    id: "imported-inventory-intelligence",
    name: "Imported Inventory Intelligence backup",
    description:
      "One-way import from an Inventory Intelligence v3 backup. Contacts and other personal fields were omitted. Capacities are unlimited defaults.",
    currency: /^[A-Z]{3}$/.test(currency) ? currency : "EUR",
    startDate: new Date().toISOString().slice(0, 10),
    horizonDays: 90,
    seed: 32730,
    skus: chosen.map((product) => ({ id: slug(product.sku), name: product.name })),
    nodes: [
      ...suppliers.map((supplier, index) => ({
        id: supplier.id,
        name: supplier.name,
        type: "supplier" as const,
        x: 80,
        y: 80 + index * 90,
      })),
      { id: warehouseId, name: "Central warehouse", type: "warehouse", x: 320, y: 200 },
      { id: customerId, name: "Customer hub", type: "customer", x: 560, y: 200 },
    ],
    lanes: [
      ...suppliers.map((supplier) => {
        const leads = chosen.filter((product) => product.supplier === supplier.sourceId).map((product) => Math.max(1, product.lead || 1));
        return {
          id: `LN-${supplier.id}-WH`,
          from: supplier.id,
          to: warehouseId,
          skuIds: chosen.filter((product) => product.supplier === supplier.sourceId).map((product) => slug(product.sku)),
          leadTimeDays: Math.max(1, ...leads),
          lateProbability: 0.05,
          maxExtraDelayDays: 2,
          dailyCapacity: 1_000_000,
          transportCost: 1,
          priority: 1,
          allocationWeight: 1,
        };
      }),
      {
        id: "LN-WH-CU",
        from: warehouseId,
        to: customerId,
        skuIds: chosen.map((product) => slug(product.sku)),
        leadTimeDays: 1,
        lateProbability: 0.02,
        maxExtraDelayDays: 1,
        dailyCapacity: 1_000_000,
        transportCost: 0.5,
        priority: 1,
        allocationWeight: 1,
      },
    ],
    inventory: chosen.flatMap((product) => {
      const skuId = slug(product.sku);
      const lead = Math.max(1, product.lead || 1);
      const reorder = product.safety + product.demand * lead;
      const orderUpTo = reorder + Math.max(1, product.demand * product.review, product.moq);
      const onHand = Math.max(0, product.stock - product.reserved);
      return [
        {
          nodeId: warehouseId,
          skuId,
          onHand,
          reorderPoint: reorder,
          orderUpTo,
          holdingCost: Math.max(0.01, product.cost * 0.001),
        },
        {
          nodeId: customerId,
          skuId,
          onHand: Math.max(1, Math.round(product.demand * 2)),
          reorderPoint: Math.max(1, Math.round(product.demand)),
          orderUpTo: Math.max(2, Math.round(product.demand * 3)),
          holdingCost: Math.max(0.01, product.cost * 0.001),
        },
      ];
    }),
    demand: chosen.map((product) => ({
      customerId,
      skuId: slug(product.sku),
      meanDailyDemand: product.demand,
      variability: 0.2,
      lostMargin: Math.max(0, product.price - product.cost),
      unitPrice: product.price,
    })),
    supplierOffers: chosen.map((product) => ({
      supplierId: `SUP-${slug(product.supplier)}`,
      skuId: slug(product.sku),
      unitCost: product.cost,
      dailyCapacity: 1_000_000,
    })),
    initialShipments: [],
    scenarios: [],
  };

  const assumptions = [
    "Each referenced supplier becomes a supplier node. One central warehouse and one customer hub are created.",
    "Warehouse opening stock is product stock minus reserved quantity.",
    "Customer daily demand is the product demand field. Lost margin is max(0, price − cost).",
    "Lead time is the product lead time, with a minimum of 1 day. If a supplier has several products, the lane uses the longest of those lead times.",
    "Reorder point = safety + demand × lead. Order-up-to = reorder point + max(1, demand × review, moq).",
    "Supplier and lane capacities default to a very large number and should be treated as unlimited until you edit them.",
    "Supplier contacts, emails, phone numbers, and other personal fields are not imported.",
    `Archived products skipped: ${archived.length}.`,
  ];

  const validated = validateProject(project);
  return {
    ok: validated.ok,
    project: validated.project,
    assumptions,
    skippedArchived: archived.length,
    errors: validated.errors.map((item) => `${item.path}: ${item.message}`),
  };
}
