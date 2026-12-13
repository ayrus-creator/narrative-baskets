import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CgMarket } from "../src/clients/types.js";

export function fixture<T>(rel: string): T {
  return JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", rel), "utf8")) as T;
}

export function market(over: Partial<CgMarket> & { id: string }): CgMarket {
  return {
    symbol: over.id.slice(0, 3),
    name: over.id[0]!.toUpperCase() + over.id.slice(1),
    current_price: 1.5,
    market_cap: 50_000_000,
    market_cap_rank: 100,
    fully_diluted_valuation: 60_000_000,
    total_volume: 2_000_000,
    price_change_percentage_24h: 1,
    circulating_supply: 1,
    total_supply: 1,
    max_supply: null,
    last_updated: null,
    price_change_percentage_7d_in_currency: 5,
    ...over,
  };
}

export const NOW = Date.parse("2026-12-13T00:00:00Z");
