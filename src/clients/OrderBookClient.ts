import {
  type ReadContract,
  type ReadWriteContract,
  type ReadWriteAdapter,
  type Address,
  type Drift,
  createDrift,
} from "@delvtech/drift";
import { zeroAddress } from "viem";
import { OrderBookAbi } from "../abi/OrderBook";

export type OrderBookABI = typeof OrderBookAbi;

/** An order as the OrderBook stores it. */
export interface BookOrder {
  owner: Address;
  token: Address;
  referrer: Address;
  filler: Address;
  buy: boolean;
  amountPerFill: bigint;
  minOutPerFill: bigint;
  periodLeft: bigint;
  fillsLeft: number;
  interval: number;
  nextFillAt: number;
  expiresAt: number;
}

/**
 * Client for the OrderBook: limit orders and auto-buys on ubi.fun coins against USDC.
 *
 * Placing an order moves no funds: approve the OrderBook for the input (USDC for a
 * buy, the coin for a sell; see `orderAllowanceNeeded`), then `createOrder`. Each
 * fill pulls only what it swaps, through the same PoolSwap the app trades with, and
 * must pay the owner at least `minOutPerFill` per `amountPerFill`, pro rata, after the
 * swap fee and the filler's 0.1% tip (`minOutAtPrice` turns a price into that).
 */
export class ReadOrderBook {
  public readonly contract: ReadContract<OrderBookABI>;

  constructor(address: Address, drift: Drift = createDrift()) {
    if (!address) {
      throw new Error("Address is required");
    }
    this.contract = drift.contract({ abi: OrderBookAbi, address });
  }

  /** An order by id (a never-created id reads as zeros). */
  getOrder(orderId: bigint): Promise<BookOrder> {
    return this.contract.read("getOrder", { _orderId: orderId }) as Promise<BookOrder>;
  }

  /** Every order id a wallet has placed, oldest first, closed ones included. */
  ordersOf(owner: Address): Promise<readonly bigint[]> {
    return this.contract.read("ordersOf", { _owner: owner });
  }

  /** The filler's tip in basis points of each fill's USDC side (10 = 0.1%). */
  tipBps(): Promise<bigint> {
    return this.contract.read("tipBps");
  }
}

export class ReadWriteOrderBook extends ReadOrderBook {
  declare contract: ReadWriteContract<OrderBookABI>;

  constructor(address: Address, drift: Drift<ReadWriteAdapter> = createDrift()) {
    super(address, drift);
  }

  /**
   * Places an order for the connected wallet. Approve the OrderBook for the input first.
   * @param params.token - A ubi.fun coin paired with USDC
   * @param params.buy - True spends USDC on the coin, false sells the coin for USDC
   * @param params.amountPerFill - Input per fill (USDC 6 decimals, or coin 18 decimals)
   * @param params.minOutPerFill - Least output for a whole fill: the limit (see minOutAtPrice)
   * @param params.fills - 1 for a limit order, more for an auto-buy
   * @param params.interval - Seconds between an auto-buy's fills (0 for a limit order)
   * @param params.expiresAt - Unix seconds after which nothing fills, or 0 for never
   * @param params.referrer - Earns 5% of each fill's swap fee; zero for none
   * @param params.filler - The only address besides the owner that may fill: OrderFillerAddress
   *   to have ubi.fun fill it, or the zero address for anyone
   * @returns Transaction response
   */
  createOrder(params: {
    token: Address;
    buy: boolean;
    amountPerFill: bigint;
    minOutPerFill: bigint;
    fills: number;
    interval: number;
    expiresAt: number;
    referrer?: Address;
    filler: Address;
  }) {
    return this.contract.write("createOrder", {
      _token: params.token,
      _buy: params.buy,
      _amountPerFill: params.amountPerFill,
      _minOutPerFill: params.minOutPerFill,
      _fills: params.fills,
      _interval: params.interval,
      _expiresAt: params.expiresAt,
      _referrer: params.referrer ?? zeroAddress,
      _filler: params.filler,
    });
  }

  /** Closes an open order. Only its owner can; the approval stays theirs to revoke. */
  cancel(orderId: bigint) {
    return this.contract.write("cancel", { _orderId: orderId });
  }
}
