/**
 * Record every API response a basket build needs, trimmed to the fields the
 * engine reads, into test/fixtures/integration/<categoryId>.json.
 *
 *   npm run capture-fixtures -- <categoryId> [--size=100]
 *   npm run capture-fixtures -- <categoryId> --add-benchmark
 *       keep everything recorded; add the Solana-ecosystem markets used as the heat benchmark
 *       (and their stablecoin/wrapped exclusion rows).
 *   npm run capture-fixtures -- <categoryId> --chain-only
 *       keep the recorded market data and quotes; record only the Solana RPC calls the
 *       current engine makes (use after changing the authority logic).
 *
 * The file holds market data only (no API key, no request headers).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  CgMarket,
  JupiterQuote,
  ChainSource,
  MarketDataSource,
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

async function record<T>(key: string, load: () => Promise<T>): Promise<T> {
  try {
    const r = await load();
    calls[key] = r;
    return r;
  } catch (e) {
    calls[key] = { __error: (e as Error).message };
    throw e;
  }
}

const rpcRecorder: ChainSource = {
  mintAuthorities: (mint) => record(`mintAuthorities:${mint}`, () => live.rpc.mintAuthorities(mint)),
  // Recorded one address at a time so replays work whatever the batching.
  accounts: (addrs) => Promise.all(addrs.map((a) => record(`account:${a}`, async () => (await live.rpc.accounts([a]))[0] ?? null))),
  signatures: (addr, limit) => record(`signatures:${addr}:${limit}`, () => live.rpc.signatures(addr, limit)),
  transactionAccountKeys: (sig) => record(`txKeys:${sig}`, () => live.rpc.transactionAccountKeys(sig)),
  accountData: async (a) => {
    const r = await record(`data:${a}`, async () => {
      const d = await live.rpc.accountData(a);
      return d ? { owner: d.owner, data64: Buffer.from(d.data).toString("base64") } : null;
    });
    return r ? { owner: r.owner, data: Buffer.from(r.data64, "base64") } : null;
  },
};

/** Only the fields the benchmark reads. */
const trimMarket = (m: CgMarket) => ({
  id: m.id, symbol: m.symbol, name: m.name, current_price: m.current_price, market_cap: m.market_cap,
  price_change_percentage_7d_in_currency: m.price_change_percentage_7d_in_currency,
}) as CgMarket;

async function benchmarkCalls(): Promise<Record<string, unknown>> {
  const rows = await live.src.categoryMarkets("solana-ecosystem");
  const ids = new Set(rows.map((r) => r.id));
  const out: Record<string, unknown> = { "categoryMarkets:solana-ecosystem:1": rows.map(trimMarket) };
  for (const cat of exclusion) {
    const ex: CgMarket[] = [];
    for (let page = 1; page <= 10; page++) {
      const r = await live.src.categoryMarkets(cat, page);
      ex.push(...r.filter((x) => ids.has(x.id)).map(trimMarket));
      if (r.length < config.universe.marketsPerPage) break;
    }
    out[`categoryMarkets:${cat}:1`] = ex;
  }
  return out;
}

if (args.includes("--add-benchmark")) {
  const { fixtureDeps } = await import("../test/fixtureSource.js");
  const old = fixtureDeps(categoryId);
  const add = await benchmarkCalls();
  for (const [k, v] of Object.entries(add)) {
    const prev = (old.fx.calls[k] as CgMarket[] | undefined) ?? [];
    old.fx.calls[k] = k.startsWith("categoryMarkets:solana-ecosystem") ? v : [...prev, ...(v as CgMarket[]).filter((x) => !prev.some((p) => p.id === x.id))];
  }
  const file = join(import.meta.dirname, "..", "test", "fixtures", "integration", `${categoryId}.json`);
  writeFileSync(file, JSON.stringify(old.fx));
  console.log(`added the solana-ecosystem benchmark to ${file}`);
  process.exit(0);
}

if (args.includes("--chain-only")) {
  const { fixtureDeps } = await import("../test/fixtureSource.js");
  const old = fixtureDeps(categoryId);
  for (const k of Object.keys(old.fx.calls)) if (!/^(mintAuthorities|account|signatures|txKeys|data):/.test(k)) calls[k] = old.fx.calls[k];
  const b = await buildBasket(old.src, old.jup, categoryId, old.fx.basketUsd, Date.parse(old.fx.recordedAt), rpcRecorder);
  const file = join(import.meta.dirname, "..", "test", "fixtures", "integration", `${categoryId}.json`);
  writeFileSync(file, JSON.stringify({ ...old.fx, calls }));
  console.log(`updated chain calls in ${file}; basket status ${b.status}, tokens ${b.tokens.map((t) => `${t.symbol}(${t.authority.label})`).join(",")}`);
  process.exit(0);
}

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
// Heat benchmark (solana-ecosystem): its markets plus their exclusion rows, trimmed.
for (const [k, v] of Object.entries(await benchmarkCalls())) {
  const prev = (calls[k] as CgMarket[] | undefined) ?? [];
  calls[k] = k.startsWith("categoryMarkets:solana-ecosystem") ? v : [...prev, ...(v as CgMarket[]).filter((x) => !prev.some((p) => p.id === x.id))];
}

const fixture: IntegrationFixture = { recordedAt: new Date(now).toISOString(), categoryId, basketUsd: size, calls };
const dir = join(import.meta.dirname, "..", "test", "fixtures", "integration");
mkdirSync(dir, { recursive: true });
const file = join(dir, `${categoryId}.json`);
writeFileSync(file, JSON.stringify(fixture));
console.log(`wrote ${file}: ${Object.keys(calls).length} responses; basket status ${basket.status}, tokens ${basket.tokens.map((t) => t.symbol).join(",")}`);
