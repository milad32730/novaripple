# Import formats

## Native JSON

A NovaRipple project uses `schemaVersion: 1`. Export and import round-trip the complete project. A JSON Schema is published at `packages/engine/schema/project.schema.json`.

## CSV

Download templates for SKUs, nodes, lanes, supplier offers, inventory, demand, and initial shipments. Demand may include an optional `unitPrice` selling price. If it is omitted, NovaRipple estimates the selling price from lost margin and supplier cost. Upload several files together. NovaRipple detects comma or semicolon delimiters, strips a UTF-8 BOM, and accepts decimal commas when the delimiter is a semicolon.

Imports are previewed and applied atomically. Row-level errors reject the import and leave the current project unchanged.

## Workbook

An XLSX workbook uses one worksheet per table, named `skus`, `nodes`, `lanes`, `supplierOffers`, `inventory`, `demand`, and `initialShipments`. NovaRipple reads cell values only. It does not execute formulas or macros.

## Inventory Intelligence

NovaRipple can import a v3 JSON backup from [Inventory Intelligence](https://github.com/milad32730/inventory-intelligence). The mapping is one-way.

- Each referenced supplier becomes a supplier node.
- One central warehouse and one customer hub are created.
- Warehouse opening stock is `stock - reserved`.
- Customer daily demand is the product `demand` field.
- Supplier unit cost is `cost`. Lost margin is `max(0, price - cost)`.
- Lead time is the product lead time, minimum 1 day.
- Reorder point = `safety + demand × lead`.
- Order-up-to = reorder point + `max(1, demand × review, moq)`.
- Archived products are skipped and counted.
- Supplier contacts and other personal fields are not imported.
- Capacities default to a very large number and should be treated as unlimited until edited.

If the backup exceeds the SKU limit, choose which SKUs to import.
