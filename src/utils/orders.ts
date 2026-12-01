import { formatUnits, parseUnits, type Address } from "viem";
import type { BookOrder } from "../clients/OrderBookClient";

/**
 * Order maths for the OrderBook (limit orders and auto-buys), the same the ubi.fun app and
 * MCP use. Prices are USDC per whole coin, carried at 30 decimals so a typed decimal is exact.
 */

const PRICE_DECIMALS = 30;
const PRICE_SCALE = 10n ** 30n;
const USDC_TO_COIN = 10n ** 12n;
const USDC = "0x3600000000000000000000000000000000000000";

/** The least USDC side of one fill ubi.fun's filler takes on (a buy's spend, a sell's limit). */
export const MIN_ORDER_FILL_USDC = 15n * 10n ** 6n;

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

/**
 * The least output a whole fill must bring at `price` (USDC per whole coin, a decimal string):
 * coin units (18 decimals) for a buy, USDC units (6 decimals) for a sell. Rounded up, so a fill
 * never pays under the price. Pass the result as `minOutPerFill`.
 */
export function minOutAtPrice(params: { buy: boolean; amountPerFill: bigint; price: string }): bigint {
  const scaled = parseUnits(params.price, PRICE_DECIMALS);
  if (scaled <= 0n || params.amountPerFill <= 0n) {
    throw new Error("price and amountPerFill must be above 0");
  }
  return params.buy
    ? ceilDiv(params.amountPerFill * USDC_TO_COIN * PRICE_SCALE, scaled)
    : ceilDiv(params.amountPerFill * scaled, PRICE_SCALE * USDC_TO_COIN);
}

/** An order's limit as USDC per whole coin: the most a buy pays, the least a sell takes. */
export function orderLimitPrice(order: Pick<BookOrder, "buy" | "amountPerFill" | "minOutPerFill">): string {
  const [usdc, coin] = order.buy
    ? [order.amountPerFill, order.minOutPerFill]
    : [order.minOutPerFill, order.amountPerFill];
  return coin === 0n ? "0" : formatUnits((usdc * USDC_TO_COIN * PRICE_SCALE) / coin, PRICE_DECIMALS);
}

/** Input an order can still spend: the rest of this period and every period after it. */
export function orderInputLeft(order: Pick<BookOrder, "fillsLeft" | "periodLeft" | "amountPerFill">): bigint {
  return order.fillsLeft === 0 ? 0n : order.periodLeft + BigInt(order.fillsLeft - 1) * order.amountPerFill;
}

/** Open: fills left and not expired at `now` (unix seconds). */
export function isOrderOpen(order: Pick<BookOrder, "fillsLeft" | "expiresAt">, now: number): boolean {
  return order.fillsLeft > 0 && (order.expiresAt === 0 || now < order.expiresAt);
}

/**
 * The approval the OrderBook needs on `input` (USDC for buys, the coin for sells) once a new order
 * of `newTotal` is placed: what the wallet's open orders on that token can still take, plus the new
 * order. Approve exactly this; a short approval makes fills fail.
 */
export function orderAllowanceNeeded(params: {
  orders: readonly BookOrder[];
  input: Address;
  newTotal: bigint;
  now: number;
}): bigint {
  const input = params.input.toLowerCase();
  return (
    params.orders
      .filter((order) => isOrderOpen(order, params.now))
      .filter((order) => (order.buy ? USDC : order.token).toLowerCase() === input)
      .reduce((sum, order) => sum + orderInputLeft(order), 0n) + params.newTotal
  );
}
