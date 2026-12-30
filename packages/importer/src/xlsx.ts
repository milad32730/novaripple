import type { CsvTableName } from "./csv.js";

const SHEET_TYPES: Record<string, CsvTableName> = {
  skus: "skus",
  nodes: "nodes",
  lanes: "lanes",
  supplieroffers: "supplierOffers",
  inventory: "inventory",
  demand: "demand",
  initialshipments: "initialShipments",
};

export async function workbookToTables(buffer: ArrayBuffer): Promise<{ type: CsvTableName; text: string; filename: string }[]> {
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const tables: { type: CsvTableName; text: string; filename: string }[] = [];
  workbook.eachSheet((sheet) => {
    const type = SHEET_TYPES[sheet.name.replace(/\s+/g, "").toLowerCase()];
    if (!type) return;
    const rows: string[][] = [];
    sheet.eachRow((row) => {
      const values: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        const raw = cell.value;
        let text = "";
        if (raw === null || raw === undefined) text = "";
        else if (typeof raw === "object" && "result" in raw) text = String(raw.result ?? "");
        else if (typeof raw === "object" && "text" in raw) text = String(raw.text ?? "");
        else text = String(raw);
        values[col - 1] = text;
      });
      rows.push(values);
    });
    const text = rows.map((row) => row.map((cell) => (/[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)).join(",")).join("\n");
    tables.push({ type, text, filename: sheet.name });
  });
  return tables;
}

export async function buildWorkbookTemplate(): Promise<ArrayBuffer> {
  const ExcelJS = await import("exceljs");
  const { CSV_TEMPLATES } = await import("./csv.js");
  const workbook = new ExcelJS.Workbook();
  for (const [name, csv] of Object.entries(CSV_TEMPLATES)) {
    const sheet = workbook.addWorksheet(name);
    csv
      .trim()
      .split("\n")
      .forEach((line) => sheet.addRow(line.split(",")));
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
}
