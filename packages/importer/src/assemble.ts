import { requireProject, validateProject, type Project, type ValidationIssue } from "@novaripple/engine";
import { parseCsvText, parseNumber, type CsvTableName } from "./csv.js";

export interface TableInput {
  type: CsvTableName;
  text: string;
  filename?: string;
}

export interface ImportPreview {
  ok: boolean;
  project?: Project;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

function bool(value: string | undefined): boolean {
  return ["1", "true", "yes", "y"].includes((value ?? "").trim().toLowerCase());
}

export function assembleProjectFromTables(
  tables: TableInput[],
  meta: Pick<Project, "id" | "name" | "description" | "currency" | "startDate" | "horizonDays" | "seed">,
): ImportPreview {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const byType = new Map<CsvTableName, ReturnType<typeof parseCsvText>>();

  for (const table of tables) {
    const parsed = parseCsvText(table.text);
    for (const error of parsed.errors) {
      errors.push({ path: `${table.filename ?? table.type}:${error.row}`, message: error.message });
    }
    byType.set(table.type, parsed);
  }

  const required: CsvTableName[] = ["skus", "nodes", "lanes", "supplierOffers", "inventory", "demand"];
  for (const name of required) {
    if (!byType.has(name)) errors.push({ path: name, message: `Missing ${name} table` });
  }
  if (errors.length > 0) return { ok: false, errors, warnings };

  const num = (table: CsvTableName, row: Record<string, string>, key: string, rowIndex: number): number => {
    const parsed = byType.get(table);
    const value = parseNumber(row[key] ?? "", parsed?.delimiter ?? ",");
    if (!Number.isFinite(value)) {
      errors.push({ path: `${table}[${rowIndex}].${key}`, message: `Invalid number "${row[key] ?? ""}"` });
    }
    return value;
  };

  const skus = (byType.get("skus")?.rows ?? []).map((row, index) => ({
    id: (row.id ?? "").trim(),
    name: (row.name ?? "").trim(),
    _row: index,
  }));
  const nodes = (byType.get("nodes")?.rows ?? []).map((row, index) => ({
    id: (row.id ?? "").trim(),
    name: (row.name ?? "").trim(),
    type: (row.type ?? "").trim() as Project["nodes"][number]["type"],
    region: row.region?.trim() || undefined,
    x: row.x ? num("nodes", row, "x", index) : undefined,
    y: row.y ? num("nodes", row, "y", index) : undefined,
  }));
  const lanes = (byType.get("lanes")?.rows ?? []).map((row, index) => ({
    id: (row.id ?? "").trim(),
    from: (row.from ?? "").trim(),
    to: (row.to ?? "").trim(),
    skuIds: (row.skuIds ?? "")
      .split(/[|,]/)
      .map((item) => item.trim())
      .filter(Boolean),
    leadTimeDays: num("lanes", row, "leadTimeDays", index),
    lateProbability: num("lanes", row, "lateProbability", index),
    maxExtraDelayDays: num("lanes", row, "maxExtraDelayDays", index),
    dailyCapacity: num("lanes", row, "dailyCapacity", index),
    transportCost: num("lanes", row, "transportCost", index),
    priority: num("lanes", row, "priority", index),
    allocationWeight: num("lanes", row, "allocationWeight", index),
    standby: bool(row.standby),
  }));
  const supplierOffers = (byType.get("supplierOffers")?.rows ?? []).map((row, index) => ({
    supplierId: (row.supplierId ?? "").trim(),
    skuId: (row.skuId ?? "").trim(),
    unitCost: num("supplierOffers", row, "unitCost", index),
    dailyCapacity: num("supplierOffers", row, "dailyCapacity", index),
  }));
  const inventory = (byType.get("inventory")?.rows ?? []).map((row, index) => ({
    nodeId: (row.nodeId ?? "").trim(),
    skuId: (row.skuId ?? "").trim(),
    onHand: num("inventory", row, "onHand", index),
    reorderPoint: num("inventory", row, "reorderPoint", index),
    orderUpTo: num("inventory", row, "orderUpTo", index),
    holdingCost: num("inventory", row, "holdingCost", index),
  }));
  const demand = (byType.get("demand")?.rows ?? []).map((row, index) => ({
    customerId: (row.customerId ?? "").trim(),
    skuId: (row.skuId ?? "").trim(),
    meanDailyDemand: num("demand", row, "meanDailyDemand", index),
    variability: num("demand", row, "variability", index),
    lostMargin: num("demand", row, "lostMargin", index),
    unitPrice: row.unitPrice ? num("demand", row, "unitPrice", index) : undefined,
  }));
  const initialShipments = (byType.get("initialShipments")?.rows ?? []).map((row, index) => ({
    laneId: (row.laneId ?? "").trim(),
    skuId: (row.skuId ?? "").trim(),
    quantity: num("initialShipments", row, "quantity", index),
    arrivalDay: num("initialShipments", row, "arrivalDay", index),
    acquisitionCost: row.acquisitionCost ? num("initialShipments", row, "acquisitionCost", index) : undefined,
  }));

  if (errors.length > 0) return { ok: false, errors, warnings };

  const candidate = {
    schemaVersion: 1 as const,
    ...meta,
    skus: skus.map(({ id, name }) => ({ id, name })),
    nodes,
    lanes,
    inventory,
    demand,
    supplierOffers,
    initialShipments,
    scenarios: [],
  };
  const validated = validateProject(candidate);
  return {
    ok: validated.ok,
    project: validated.project,
    errors: validated.errors,
    warnings: [...warnings, ...validated.warnings],
  };
}

export function importNativeJson(text: string): ImportPreview {
  try {
    const parsed = JSON.parse(text) as unknown;
    const validated = validateProject(parsed);
    return {
      ok: validated.ok,
      project: validated.project,
      errors: validated.errors,
      warnings: validated.warnings,
    };
  } catch (error) {
    return {
      ok: false,
      errors: [{ path: "$", message: error instanceof Error ? error.message : "Invalid JSON" }],
      warnings: [],
    };
  }
}

export function exportNativeJson(project: Project): string {
  return `${JSON.stringify(requireProject(project), null, 2)}\n`;
}
