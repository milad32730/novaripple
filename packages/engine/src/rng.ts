/**
 * Seeded, hash-derived randomness. The engine never calls Math.random().
 * Independent streams are keyed by seed, run index, day, entity, SKU, and purpose
 * so common random numbers stay aligned across scenarios.
 */

function mix32(value: number): number {
  let h = value >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

function hashString(input: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function hashKey(
  seed: number,
  runIndex: number,
  day: number,
  entityId: string,
  skuId: string,
  purpose: string,
): number {
  let h = mix32((seed >>> 0) + 0x9e3779b9);
  h = mix32(h ^ Math.imul(runIndex + 1, 0x85ebca6b));
  h = mix32(h ^ Math.imul(day + 1, 0xc2b2ae35));
  h = hashString(entityId, h);
  h = hashString(skuId, h);
  h = hashString(purpose, h);
  return mix32(h);
}

/** Uniform value in [0, 1). */
export function uniform01(
  seed: number,
  runIndex: number,
  day: number,
  entityId: string,
  skuId: string,
  purpose: string,
): number {
  return hashKey(seed, runIndex, day, entityId, skuId, purpose) / 0x1_0000_0000;
}

/** Inclusive integer uniform in [min, max]. */
export function uniformInt(
  seed: number,
  runIndex: number,
  day: number,
  entityId: string,
  skuId: string,
  purpose: string,
  min: number,
  max: number,
): number {
  if (max <= min) return min;
  const span = max - min + 1;
  return min + (hashKey(seed, runIndex, day, entityId, skuId, purpose) % span);
}

/**
 * Standard normal via Box–Muller, using two independent hashed uniforms.
 */
export function standardNormal(
  seed: number,
  runIndex: number,
  day: number,
  entityId: string,
  skuId: string,
  purpose: string,
): number {
  const u1 = Math.max(uniform01(seed, runIndex, day, entityId, skuId, `${purpose}:u1`), 1e-12);
  const u2 = uniform01(seed, runIndex, day, entityId, skuId, `${purpose}:u2`);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Integer daily demand. When variability is 0 the draw is round(mean).
 * Otherwise demand is max(0, round(mean × (1 + cv × z))) with z ~ N(0, 1).
 */
export function drawDemand(
  seed: number,
  runIndex: number,
  day: number,
  customerId: string,
  skuId: string,
  mean: number,
  variability: number,
): number {
  if (mean <= 0) return 0;
  if (variability <= 0) return Math.max(0, Math.round(mean));
  const z = standardNormal(seed, runIndex, day, customerId, skuId, "demand");
  return Math.max(0, Math.round(mean * (1 + variability * z)));
}

export function drawLeadTimeExtra(
  seed: number,
  runIndex: number,
  dispatchDay: number,
  laneId: string,
  skuId: string,
  lateProbability: number,
  maxExtraDelayDays: number,
): number {
  if (lateProbability <= 0 || maxExtraDelayDays <= 0) {
    if (lateProbability > 0 && maxExtraDelayDays <= 0) return 0;
    if (lateProbability <= 0) return 0;
  }
  const lateDraw = uniform01(seed, runIndex, dispatchDay, laneId, skuId, "late");
  if (lateDraw >= lateProbability) return 0;
  if (maxExtraDelayDays <= 0) return 0;
  return uniformInt(seed, runIndex, dispatchDay, laneId, skuId, "delay", 1, maxExtraDelayDays);
}
