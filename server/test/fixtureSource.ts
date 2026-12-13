import type { ChainSource, MarketDataSource, QuoteSource } from "../src/clients/types.js";
import type { IntegrationFixture } from "../scripts/captureFixtures.js";
import { fixture } from "./helpers.js";

export class MissingFixtureError extends Error {}

/** Replays recorded API responses. Any call that was not recorded throws (so tests never touch the network). */
export function fixtureDeps(categoryId: string): { src: MarketDataSource; jup: QuoteSource; rpc: ChainSource; fx: IntegrationFixture } {
  const fx = fixture<IntegrationFixture>(`integration/${categoryId}.json`);
  const get = async <T>(key: string): Promise<T> => {
    if (!(key in fx.calls)) throw new MissingFixtureError(`no fixture for ${key}`);
    const v = fx.calls[key] as { __error?: string };
    if (v && typeof v === "object" && "__error" in v) throw new Error(v.__error);
    return v as T;
  };
  const src: MarketDataSource = {
    categories: () => get("categories"),
    categoryMarkets: (id, page = 1) => (page > 1 && !(`categoryMarkets:${id}:${page}` in fx.calls) ? Promise.resolve([]) : get(`categoryMarkets:${id}:${page}`)),
    coinList: () => get("coinList"),
    marketChart: (id, days) => get(`marketChart:${id}:${days}`),
    globalMarketCapChart: (days) => get(`globalMarketCapChart:${days}`),
    tokenInfo: (mint) => get(`tokenInfo:${mint}`),
    tokenPools: (mint) => get(`tokenPools:${mint}`),
    topHolders: (mint, n) => get(`topHolders:${mint}:${n}`),
  };
  const jup: QuoteSource = { quote: (i, o, amount) => get(`quote:${i}:${o}:${amount}`) };
  const rpc: ChainSource = {
    mintAuthorities: (mint) => get(`mintAuthorities:${mint}`),
    accounts: (addrs) => Promise.all(addrs.map((a) => get<null>(`account:${a}`))),
    signatures: (addr, limit) => get(`signatures:${addr}:${limit}`),
    transactionAccountKeys: (sig) => get(`txKeys:${sig}`),
    accountData: async (a) => {
      const r = await get<{ owner: string; data64: string } | null>(`data:${a}`);
      return r ? { owner: r.owner, data: Buffer.from(r.data64, "base64") } : null;
    },
  };
  return { src, jup, rpc, fx };
}
