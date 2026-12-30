# Simulation model

NovaRipple v1 simulates directed acyclic supply networks with independent SKUs. Days are indexed from 1 through `horizonDays`. Disruption and recovery intervals are inclusive.

Results are estimates under the project assumptions. They are not operational forecasts.

## Randomness

The engine never calls `Math.random()`. Each uniform draw is derived from a 32-bit hash of the seed, run index, day, entity ID, SKU, and purpose.

Compared scenarios use common random numbers:

- Demand draws are keyed by customer, SKU, and day.
- Lead-time draws are keyed by lane, SKU, and dispatch day.

Adding a recovery action therefore does not shift unrelated random streams.

Demand generation:

- If variability is 0, daily demand is `max(0, round(mean))`.
- Otherwise demand is `max(0, round(mean × (1 + cv × z)))`, where `z` is a Box–Muller standard normal.

## Daily order

1. **Receive shipments.** Every shipment arriving today is added to the destination on-hand stock.
2. **Serve demand.** Integer customer demand is generated and fulfilled up to on-hand stock. Unmet demand is lost sales. v1 does not backorder.
3. **Emergency shipments, then replenishment.** Nodes are processed in a stable topological order, with ties broken by node ID. Inventory position is on-hand stock plus incoming shipments. If inventory position is at or below the effective reorder point, the node requests enough to reach the effective order-up-to level.
4. **Dispatch.** Requested units are allocated across incoming lanes. Only whole units ship.
5. **Close the day.** Holding cost is charged on ending on-hand stock.

If a warehouse or customer has no inventory record for a SKU, that node neither stores nor orders the SKU. Demand may exist only where a customer has an inventory record.

If demand is zero and inventory is sufficient, no unnecessary order is created.

## Allocation

- Supported incoming lanes are considered in ascending priority. A preferred lane created by a reroute or pre-position action is considered ahead of other lanes.
- Within one priority level, the remaining request is split in proportion to allocation weight. Integer remainders use the largest-remainder method, then lane ID.
- After capacity or stock caps, unmet units are redistributed to other lanes at the same priority, then to lower-priority levels.
- A lane cannot dispatch more than its remaining daily capacity, the source's available stock, or the supplier's remaining daily capacity.
- Customer and warehouse orders compete for capacity in the stable processing order.
- Dispatched units are deducted immediately from warehouse stock. Supplier dispatch reduces remaining daily capacity and incurs purchase cost.
- Zero-quantity shipments are not created.

Standby lanes carry no shipments unless a recovery action activates them.

## Lead times

- A shipment is late if a hashed uniform draw is below the lane late probability. If late, an integer extra delay from 1 to the maximum extra delay is added. If the maximum is zero, nothing is added.
- Active lead-time disruptions are added. Expediting reductions are subtracted.
- Arrival day = dispatch day + max(1, resulting lead time).
- Disruptions affect new dispatches only. A shipment already in transit continues to its scheduled arrival.

## Disruptions

| Type | Effect |
|---|---|
| Supplier outage | No dispatches from that supplier during the interval |
| Lane closure | No new dispatches on that lane during the interval |
| Lead-time increase | Add days to a lane or to all lanes |
| Demand change | Multiply demand by a factor from 0 to 5 |
| Cost increase | Multiply purchase cost by a factor from 0 to 5 |

Overlapping demand changes and cost increases combine multiplicatively. Overlapping lead-time increases combine additively.

## Recovery actions

| Type | Effect |
|---|---|
| Reroute | Make a chosen lane preferred for its destination during an interval |
| Increase buffer stock | From a start day onward, raise reorder point and order-up-to by 0–300%, rounding up |
| Expedite lane | Reduce new-shipment lead time and add a surcharge per unit |
| Emergency shipment | On one day, request a quantity along an existing lane before regular replenishment |
| Pre-position alternate supplier | Activate a standby lane, make it preferred, and charge an optional one-time activation cost |

Overlapping buffer increases at the same node use the largest percentage. If two actions conflict over the preferred lane for the same destination on the same day, the later action in the scenario list wins. Validation emits a warning for such conflicts.

Emergency shipments that cannot be fully dispatched are partially dispatched. The unfulfilled quantity is not retried automatically.

## Metrics

For each run:

- Fill rate = fulfilled units / demand. If demand is zero, fill rate is 100%.
- Lost units and lost margin
- Sales revenue and lost-sales revenue. Selling price is `unitPrice` when present. Otherwise it is estimated as lost margin plus the highest supplier unit cost for that SKU.
- Purchase, transport, expediting, activation, and holding cost
- Operating total cost = purchase + transport + expediting + activation + holding + lost margin
- Cost of goods sold = opening inventory value + purchases − ending on-hand value − ending in-transit value. Opening stock is valued at the lowest supplier unit cost for that SKU. Purchases and later transfers carry their actual unit cost. Buying stock that remains on hand or in transit is therefore not treated as a loss.
- Economic cost = cost of goods sold + transport + expediting + activation + holding + lost-sales revenue. This is the decision cost: a disruption that stops purchasing can lower spend while destroying sales.
- Profit = revenue − cost of goods sold − transport − expediting − activation − holding
- Stockout days and first stockout day
- Per-node and per-SKU stockouts and lost units

Monte Carlo aggregates:

- Mean profit and P10 / P50 / P90 profit. P10 profit is the unlucky tenth of simulated futures; P90 is the fortunate tenth.
- Mean economic cost and P10 / P50 / P90 economic cost
- Mean operating total cost and P10 / P50 / P90 operating total cost
- Mean fill rate and P10 fill rate (the worse-service tail)
- Probability of any customer stockout
- Daily P10 / P50 / P90 bands for total warehouse and customer inventory and for daily unmet demand

Percentiles use linear interpolation on the sorted sample.

Reference scenarios:

1. Normal: no disruptions and no recovery actions
2. Disrupted: selected disruptions and no recovery actions
3. Recovery plans: selected disruptions plus each plan's actions

Deltas against both references use paired per-run differences.

## Candidate plans

Recommendations are bounded heuristics, not guaranteed optimal solutions. The generator considers alternate lanes, expediting, buffer increases of 25% and 50%, and a small second-stage combination set. It screens with up to 30 runs, then fully reruns the best three candidates plus "do nothing".

Default target: mean fill rate at least the minimum of 95% and the normal scenario's mean fill rate. Plans that meet the target are ranked by mean profit, then by identifier. Plans that miss the target are ranked by fill rate, then by profit.

## Limits

- 40 nodes, 100 lanes, 10 SKUs
- Horizon 14–180 days
- At most 500 Monte Carlo runs
- At most 10 scenarios per comparison
- 10 MB per uploaded file
- Computation budget: nodes × SKUs × days × runs ≤ 5,000,000

If a request exceeds the budget, NovaRipple shows a clear message. It never silently reduces the requested run count.
