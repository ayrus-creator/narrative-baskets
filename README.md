# narrative-baskets

A basket engine that builds safe, diversified token baskets for Solana narratives (CoinGecko categories), using the CoinGecko Pro API and Jupiter quotes.

## Setup

```bash
cd server
npm install
# COINGECKO_API_KEY is read from ~/.env (or the environment). It is never logged or committed.
```

## Commands (run in `server/`)

| Command | What it does |
| --- | --- |
| `npm start` | API on `http://localhost:8787` (`PORT` to change) |
| `npm run scan -- <categoryId> [...] [--size=100] [--all] [--json]` | Included and rejected tokens with reasons |
| `npm run narratives -- [--top=25]` | Eligible narratives ranked by heat (the first run scans all ~785 categories, about 3–4 min) |
| `npm test` | Vitest, offline (recorded fixtures) |
| `npm run capture-fixtures -- <categoryId>` | Re-record the integration fixture |

## API

- `GET /health`
- `GET /narratives`: `narratives` lists the basketable categories, where at least 4 Solana tokens pass the market-level gates, ranked by heat (HOT / WARM / COOLING). `hotNoSafeBasket` lists HOT categories below that bar, flagged `hot_no_safe_basket`, with passed/failed counts and the top failure reasons. All other categories are omitted.
- `GET /baskets/:categoryId?size=100`: tokens, weights, every check (pass/fail/skipped), rejected tokens with reasons, exit cost, stress quotes and the riskometer. Returns 404 for an unknown category and 422 for an ineligible one.

## Pipeline (`server/src/engine/`)

1. **universe**: categories, then markets per category, then Solana mints from `/coins/list?include_platform=true` (cached 24h). A category is eligible with 4+ Solana tokens that have a market cap.
2. **safety**: stablecoin/wrapped exclusion, 24h volume, FDV/market cap, mint and freeze authority (CoinGecko's `"no"`/`"yes"` is used as is; when CoinGecko returns `null`, the mint account is read with Solana RPC `getAccountInfo`, where a null authority means revoked. Set `SOLANA_RPC_URL` to use another RPC endpoint. A token is rejected as unknown only if both sources fail.), honeypot flag, best-pool liquidity, DEX volume/liquidity (wash trading), oldest major pool age, and top-10 holders. Holder concentration excludes pool, AMM, exchange and burn addresses. Market-level gates run for every token. Onchain gates run for the top 40 by market cap that pass the market gates.
3. **exitTest**: Jupiter `lite-api.jup.ag/swap/v1/quote` sells each position to USDC. A token is rejected above 1% price impact. A 10x stress quote is stored.
4. **weights**: inverse 30d volatility, at most 30% per token and at most 0.5% of the token's best-pool liquidity per position, 4–6 tokens. Tokens are ranked by a quality score (liquidity, age, holder spread, volatility). Tokens that fail the exit test are replaced and the weights recomputed.
5. **heat**: the 7d market-cap change of the category's Solana members against `/global/market_cap_chart`, breadth, volume trend (last 7d against the prior 23d), and a one-coin flag (>60% of the gross gain).
6. **riskometer**: covariance-based basket volatility, raised one level for thin liquidity or high stress impact.

All thresholds are in `server/src/config.ts`.
