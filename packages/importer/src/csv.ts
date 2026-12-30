import Papa from "papaparse";
import { LIMITS } from "@novaripple/engine";

export type CsvTableName =
  | "skus"
  | "nodes"
  | "lanes"
  | "supplierOffers"
  | "inventory"
  | "demand"
  | "initialShipments";

export interface CsvParseResult {
  delimiter: "," | ";";
  headers: string[];
  rows: Record<string, string>[];
  errors: { row: number; message: string }[];
}

export function detectDelimiter(text: string): "," | ";" {
  const first = text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "";
  const commas = (first.match(/,/g) ?? []).length;
  const semis = (first.match(/;/g) ?? []).length;
  return semis > commas ? ";" : ",";
}

export function parseNumber(raw: string, delimiter: "," | ";"): number {
  const trimmed = raw.trim();
  if (!trimmed) return Number.NaN;
  const normalized =
    delimiter === ";" && trimmed.includes(",") && !trimmed.includes(".")
      ? trimmed.replace(",", ".")
      : trimmed;
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(normalized)) return Number.NaN;
  return Number(normalized);
}

export function parseCsvText(text: string): CsvParseResult {
  if (text.length > LIMITS.maxUploadBytes) {
    return { delimiter: ",", headers: [], rows: [], errors: [{ row: 0, message: "File exceeds the 10 MB upload limit" }] };
  }
  const stripped = text.replace(/^\uFEFF/, "");
  const delimiter = detectDelimiter(stripped);
  const parsed = Papa.parse<Record<string, string>>(stripped, {
    header: true,
    delimiter,
    skipEmptyLines: "greedy",
    transformHeader: (header) => header.trim(),
  });
  const errors = parsed.errors.map((error) => ({
    row: (error.row ?? 0) + 2,
    message: error.message,
  }));
  return {
    delimiter,
    headers: parsed.meta.fields ?? [],
    rows: parsed.data,
    errors,
  };
}

export const CSV_TEMPLATES: Record<CsvTableName, string> = {
  skus: "id,name\nCITY,City bicycle\n",
  nodes: "id,name,type,region,x,y\nSUP-1,Main supplier,supplier,Region A,80,120\nWH-1,Central warehouse,warehouse,Region B,280,120\nCU-1,Customer hub,customer,Region C,480,120\n",
  lanes:
    "id,from,to,skuIds,leadTimeDays,lateProbability,maxExtraDelayDays,dailyCapacity,transportCost,priority,allocationWeight,standby\nLN-1,SUP-1,WH-1,CITY,5,0.05,2,40,3,1,1,false\nLN-2,WH-1,CU-1,CITY,2,0.02,1,30,1,1,1,false\n",
  supplierOffers: "supplierId,skuId,unitCost,dailyCapacity\nSUP-1,CITY,12.5,40\n",
  inventory: "nodeId,skuId,onHand,reorderPoint,orderUpTo,holdingCost\nWH-1,CITY,40,20,60,0.1\nCU-1,CITY,10,6,16,0.12\n",
  demand: "customerId,skuId,meanDailyDemand,variability,lostMargin,unitPrice\nCU-1,CITY,3,0.2,8,20.5\n",
  initialShipments: "laneId,skuId,quantity,arrivalDay,acquisitionCost\nLN-1,CITY,12,3,12.5\n",
};

export function neutralizeCsvCell(value: string | number): string {
  if (typeof value === "number") return String(value);
  const text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) return `'${text}`;
  return text;
}

export function toCsv(headers: string[], rows: Array<Array<string | number>>, delimiter: "," | ";" = ","): string {
  const escape = (value: string | number) => {
    const neutralized = neutralizeCsvCell(value);
    if (/[",\n\r;]/.test(neutralized)) return `"${neutralized.replaceAll('"', '""')}"`;
    return neutralized;
  };
  return [headers.join(delimiter), ...rows.map((row) => row.map(escape).join(delimiter))].join("\n");
}
