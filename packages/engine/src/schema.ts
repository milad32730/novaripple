import { z } from "zod";
import { LIMITS } from "./limits.js";

const idSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/, "IDs must be stable tokens without spaces");

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected an ISO date (YYYY-MM-DD)");

const daySchema = z.number().int().min(1).max(LIMITS.maxHorizonDays);

export const skuSchema = z.object({
  id: idSchema,
  name: z.string().min(1).max(120),
});

export const nodeSchema = z.object({
  id: idSchema,
  name: z.string().min(1).max(120),
  type: z.enum(["supplier", "warehouse", "customer"]),
  region: z.string().max(80).optional(),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
});

export const supplierOfferSchema = z.object({
  supplierId: idSchema,
  skuId: idSchema,
  unitCost: z.number().finite().min(0),
  dailyCapacity: z.number().finite().min(0),
});

export const inventorySchema = z.object({
  nodeId: idSchema,
  skuId: idSchema,
  onHand: z.number().finite().min(0),
  reorderPoint: z.number().finite().min(0),
  orderUpTo: z.number().finite().min(0),
  holdingCost: z.number().finite().min(0),
});

export const laneSchema = z.object({
  id: idSchema,
  from: idSchema,
  to: idSchema,
  skuIds: z.array(idSchema).min(1),
  leadTimeDays: z.number().int().min(1),
  lateProbability: z.number().finite().min(0).max(1),
  maxExtraDelayDays: z.number().int().min(0),
  dailyCapacity: z.number().finite().min(0),
  transportCost: z.number().finite().min(0),
  priority: z.number().int(),
  allocationWeight: z.number().finite().positive(),
  standby: z.boolean().optional(),
});

export const demandSchema = z.object({
  customerId: idSchema,
  skuId: idSchema,
  meanDailyDemand: z.number().finite().min(0),
  variability: z.number().finite().min(0).max(2),
  lostMargin: z.number().finite().min(0),
  unitPrice: z.number().finite().min(0).optional(),
});

export const initialShipmentSchema = z.object({
  laneId: idSchema,
  skuId: idSchema,
  quantity: z.number().finite().positive(),
  arrivalDay: daySchema,
  acquisitionCost: z.number().finite().min(0).optional(),
});

const interval = {
  startDay: daySchema,
  endDay: daySchema,
};

export const disruptionSchema = z.discriminatedUnion("type", [
  z.object({
    id: idSchema,
    type: z.literal("supplier_outage"),
    supplierId: idSchema,
    ...interval,
  }),
  z.object({
    id: idSchema,
    type: z.literal("lane_closure"),
    laneId: idSchema,
    ...interval,
  }),
  z.object({
    id: idSchema,
    type: z.literal("lead_time_increase"),
    laneId: idSchema.optional(),
    extraDays: z.number().int().min(0).max(60),
    ...interval,
  }),
  z.object({
    id: idSchema,
    type: z.literal("demand_change"),
    customerId: idSchema.optional(),
    factor: z.number().finite().min(0).max(5),
    ...interval,
  }),
  z.object({
    id: idSchema,
    type: z.literal("cost_increase"),
    supplierId: idSchema.optional(),
    factor: z.number().finite().min(0).max(5),
    ...interval,
  }),
]);

export const recoveryActionSchema = z.discriminatedUnion("type", [
  z.object({
    id: idSchema,
    type: z.literal("reroute"),
    laneId: idSchema,
    ...interval,
  }),
  z.object({
    id: idSchema,
    type: z.literal("increase_buffer"),
    nodeIds: z.array(idSchema).min(1),
    percent: z.number().finite().min(0).max(300),
    startDay: daySchema,
  }),
  z.object({
    id: idSchema,
    type: z.literal("expedite_lane"),
    laneId: idSchema,
    reduceDays: z.number().int().min(1).max(60),
    surchargePerUnit: z.number().finite().min(0),
    ...interval,
  }),
  z.object({
    id: idSchema,
    type: z.literal("emergency_shipment"),
    laneId: idSchema,
    skuId: idSchema,
    quantity: z.number().finite().positive(),
    day: daySchema,
  }),
  z.object({
    id: idSchema,
    type: z.literal("preposition_supplier"),
    laneId: idSchema,
    activationCost: z.number().finite().min(0).optional(),
    ...interval,
  }),
]);

export const scenarioSchema = z.object({
  id: idSchema,
  name: z.string().min(1).max(160),
  disruptions: z.array(disruptionSchema),
  recoveryActions: z.array(recoveryActionSchema),
});

export const projectSchema = z.object({
  schemaVersion: z.literal(1),
  id: idSchema,
  name: z.string().min(1).max(160),
  description: z.string().max(2000),
  currency: z.string().regex(/^[A-Z]{3}$/, "Currency must be a 3-letter code"),
  startDate: isoDate,
  horizonDays: z.number().int().min(LIMITS.minHorizonDays).max(LIMITS.maxHorizonDays),
  seed: z.number().int().min(0).max(0xffff_ffff),
  skus: z.array(skuSchema).min(1).max(LIMITS.maxSkus),
  nodes: z.array(nodeSchema).min(1).max(LIMITS.maxNodes),
  lanes: z.array(laneSchema).max(LIMITS.maxLanes),
  inventory: z.array(inventorySchema),
  demand: z.array(demandSchema),
  supplierOffers: z.array(supplierOfferSchema),
  initialShipments: z.array(initialShipmentSchema),
  scenarios: z.array(scenarioSchema),
});

export type ProjectInput = z.infer<typeof projectSchema>;

export function projectJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(projectSchema) as Record<string, unknown>;
}
