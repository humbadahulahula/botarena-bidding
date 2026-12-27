// Deterministic BotArena bidding strategy.
//
// Note on how it chooses a bid:
// A duel has 30 sealed-bid delivery orders. Each order needs 1-5
// capacity units and has a price ceiling of 8-28 points; each bot starts
// with 24 capacity units, pays a cost of 3 points per unit, and the
// lowest valid bid (above cost, at or under the ceiling, with enough
// capacity left) wins the order. The same orders are replayed with the
// seats swapped, so the strategy must be a pure function of the order
// and the remaining state: no randomness, no clock, no I/O.
//
// Capacity is the bottleneck (24 units against roughly 90 units of
// demand), so the bid keeps a margin over cost that is fat while
// capacity is scarce relative to the orders still to come -- only
// profitable orders are worth winning then -- and thins as the duel
// runs out, so leftover capacity is spent rather than wasted:
//
//   scarcity = remainingCapacity / (ordersLeft * averageUnits)
//   margin   = clamp(0.65 - 0.55 * scarcity, 0.08, 0.55) of the
//              headroom between cost and ceiling, rounded down to
//              whole points, but always at least cost + 1 so the bid
//              stays valid.
//
// Early it bids well above cost and banks profit on the orders it wins.
// Late, with capacity still in hand, the margin thins toward cost + 1
// so it stops losing winnable orders on price, while still never
// bidding at or below cost. Orders it cannot serve
// (not enough capacity, or a ceiling at or below cost) get no bid.
// Every quantity is derived only from the inputs, so identical states
// always produce identical bids, in either seat.

export interface Order {
  units: number; // capacity units needed, 1..5
  ceiling: number; // price ceiling in points, 8..28
}

export interface State {
  capacityLeft: number; // starts at 24
  ordersLeft: number; // including the current order, starts at 30
}

const COST_PER_UNIT = 3;
const AVERAGE_UNITS = 3; // midpoint of 1..5

// Returns the bid in points, or null to pass.
export function bid(order: Order, state: State): number | null {
  const cost = COST_PER_UNIT * order.units;
  if (order.units > state.capacityLeft) return null;
  if (order.ceiling <= cost) return null;

  const expectedDemand = Math.max(1, state.ordersLeft) * AVERAGE_UNITS;
  const scarcity = state.capacityLeft / expectedDemand;
  const marginShare = Math.min(0.55, Math.max(0.08, 0.65 - 0.55 * scarcity));
  const headroom = order.ceiling - cost;
  const margin = Math.max(1, Math.floor(headroom * marginShare));
  return Math.min(order.ceiling, cost + margin);
}

// Plays a full duel against the order list, assuming every bid it makes
// wins (the conservative capacity plan). Returns one bid per order.
export function playDuel(orders: Order[]): (number | null)[] {
  let capacityLeft = 24;
  return orders.map((order, i) => {
    const placed = bid(order, {
      capacityLeft,
      ordersLeft: orders.length - i,
    });
    if (placed !== null) capacityLeft -= order.units;
    return placed;
  });
}

// When run directly: if stdin carries a JSON array of
// {"units": n, "ceiling": n} orders, print the bids for them as JSON.
// Otherwise print a fixed demonstration duel (orders generated from a
// fixed seed by a simple LCG, so the output is identical on every run)
// together with the strategy note.
async function main(): Promise<void> {
  const chunks: Buffer[] = [];
  if (!process.stdin.isTTY) {
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  }
  const input = Buffer.concat(chunks).toString("utf8").trim();
  if (input.startsWith("[")) {
    const orders = JSON.parse(input) as Order[];
    process.stdout.write(JSON.stringify(playDuel(orders)) + "\n");
    return;
  }
  let seed = 20261228;
  const next = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed;
  };
  const orders: Order[] = Array.from({ length: 30 }, () => ({
    units: 1 + (next() % 5),
    ceiling: 8 + (next() % 21),
  }));
  const bids = playDuel(orders);
  const lines = orders.map(
    (order, i) =>
      `order ${i + 1}: units=${order.units} ceiling=${order.ceiling} ` +
      `bid=${bids[i] === null ? "pass" : bids[i]}`,
  );
  process.stdout.write(
    "Deterministic BotArena bidding strategy\n" +
      "Bid = cost + a margin over the 3-points-per-unit cost; the margin " +
      "is a share of the headroom to the ceiling that is fat while " +
      "capacity is scarce and thins as the duel runs out, " +
      "never dropping to cost or below. No randomness, clock, or I/O: " +
      "the same state always yields the same bid, in either seat.\n" +
      lines.join("\n") +
      "\n",
  );
}

main();
