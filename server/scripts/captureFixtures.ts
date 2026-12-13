/**
 * Record every API response a basket build needs, trimmed to the fields the
 * engine reads, into test/fixtures/integration/<categoryId>.json.
 *
 *   npm run capture-fixtures -- <categoryId> [--size=100]
 *
 * The file holds market data only (no API key, no request headers).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  CgMarket,
  JupiterQuote,
  MarketDataSource,
  MintAccountSource,
  OnchainPools,
  OnchainTopHolders,
  QuoteSource,
} from "../src/clients/types.js";
import { config } from "../src/config.js";
import { liveDeps } from "../src/context.js";
import { buildBasket } from "../src/engine/basket.js";

export interface IntegrationFixture {
  recordedAt: string;
  categoryId: string;
  basketUsd: number;
  calls: Record<string, unknown>;
}

const args = process.argv.slice(2);
const categoryId = args.find((a) => !a.startsWith("--"));
const size = Number(args.find((a) => a.startsWith("--size="))?.split("=")[1] ?? config.exitTest.defaultBasketUsd);
if (!categoryId) {
  console.error("usage: npm run capture-fixtures -- <categoryId> [--size=100]");
  process.exit(1);
}

const live = liveDeps();
const calls: Record<string, unknown> = {};
const exclusionRows: CgMarket[] = [];

const trimPools = (p: OnchainPools): OnchainPools => ({
  data: p.data.map((x) => ({
    id: x.id,
    type: x.type,
    attributes: {
      address: x.attributes.address,
      name: x.attributes.name,
      pool_created_at: x.attributes.pool_created_at,
      base_token_price_usd: x.attributes.base_token_price_usd,
      fdv_usd: x.attributes.fdv_usd,
      market_cap_usd: x.attributes.market_cap_usd,
      volume_usd: { h24: x.attributes.volume_usd?.h24 ?? null },
      reserve_in_usd: x.attributes.reserve_in_usd,
    },
  })),
});

const trimHolders = (h: OnchainTopHolders): OnchainTopHolders => ({
  data: {
    ...h.data,
    attributes: {
      last_updated_at: h.data.attributes.last_updated_at,
      holders: h.data.attributes.holders.map(({ rank, address, label, amount, percentage, value }) => ({
        rank, address, label, amount, percentage, value,
      })),
    },
  },
});

const exclusion = new Set<string>(config.universe.exclusionCategories);

const recorder: MarketDataSource = {
  categories: async () => {
    const r = await live.src.categories();
    calls["categories"] = r.filter((c) => c.id === categoryId);
    return r;
  },
  categoryMarkets: async (id, page = 1) => {
    const r = await live.src.categoryMarkets(id, page);
    if (exclusion.has(id)) exclusionRows.push(...r);
    else calls[`categoryMarkets:${id}:${page}`] = r;
    return r;
  },
  coinList: async () => live.src.coinList(),
  marketChart: async (id, days) => {
    const r = await live.src.marketChart(id, days);
    calls[`marketChart:${id}:${days}`] = r;
    return r;
  },
  globalMarketCapChart: async (days) => {
    const r = await live.src.globalMarketCapChart(days);
    calls[`globalMarketCapChart:${days}`] = r;
    return r;
  },
  tokenInfo: async (mint) => {
    const r = await live.src.tokenInfo(mint);
    calls[`tokenInfo:${mint}`] = r;
    return r;
  },
  tokenPools: async (mint) => {
    const r = await live.src.tokenPools(mint);
    calls[`tokenPools:${mint}`] = trimPools(r);
    return r;
  },
  topHolders: async (mint, n) => {
    const r = await live.src.topHolders(mint, n);
    calls[`topHolders:${mint}:${n}`] = trimHolders(r);
    return r;
  },
};

const quoteRecorder: QuoteSource = {
  quote: async (inMint, outMint, amount) => {
    const key = `quote:${inMint}:${outMint}:${amount}`;
    try {
      const r: JupiterQuote = await live.jup.quote(inMint, outMint, amount);
      calls[key] = r;
      return r;
    } catch (e) {
      calls[key] = { __error: (e as Error).message };
      throw e;
    }
  },
};

const rpcRecorder: MintAccountSource = {
  mintAuthorities: async (mint) => {
    const key = `mintAuthorities:${mint}`;
    try {
      const r = await live.rpc.mintAuthorities(mint);
      calls[key] = r;
      return r;
    } catch (e) {
      calls[key] = { __error: (e as Error).message };
      throw e;
    }
  },
};

const now = Date.now();
const basket = await buildBasket(recorder, quoteRecorder, categoryId, size, now, rpcRecorder);

// Keep only the coin-list entries and exclusion rows that matter to this category.
const ids = new Set(
  Object.entries(calls)
    .filter(([k]) => k.startsWith(`categoryMarkets:${categoryId}:`))
    .flatMap(([, v]) => (v as CgMarket[]).map((m) => m.id)),
);
calls["coinList"] = (await live.src.coinList()).filter((c) => ids.has(c.id));
for (const cat of exclusion) {
  calls[`categoryMarkets:${cat}:1`] = exclusionRows.filter((r) => ids.has(r.id));
}

const fixture: IntegrationFixture = { recordedAt: new Date(now).toISOString(), categoryId, basketUsd: size, calls };
const dir = join(import.meta.dirname, "..", "test", "fixtures", "integration");
mkdirSync(dir, { recursive: true });
const file = join(dir, `${categoryId}.json`);
writeFileSync(file, JSON.stringify(fixture));
console.log(`wrote ${file}: ${Object.keys(calls).length} responses; basket status ${basket.status}, tokens ${basket.tokens.map((t) => t.symbol).join(",")}`);
