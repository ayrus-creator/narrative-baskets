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
| `npm run narratives -- [--top=25]` | Prints the blocklisted categories, then the basketable narratives ranked by heat. The first run gates every token of every eligible category; later runs mostly hit the cache. |
| `npm run heat -- [categoryId ...]` | Heat diagnostics: raw inputs, component scores and the label under each benchmark (global, solana-ecosystem, sol). Read-only. |
| `npm test` | Vitest, offline (recorded fixtures) |
| `npm run capture-fixtures -- <categoryId> [--chain-only]` | Re-record the integration fixture (`--chain-only` keeps market data and quotes, re-records only Solana RPC calls) |
| `npx tsx scripts/captureAuthorityFixtures.ts` | Re-record the real-token authority cases (RENDER, Wormhole WETH, AIXBT, BONK, ATH, GRASS, VIRTUAL) |

## API

- `GET /health`
- `GET /narratives`: `narratives` lists the basketable categories, ranked by heat (HOT / WARM / COOLING). A category is basketable when at least 4 Solana tokens pass every gate except the Jupiter quote: market gates and onchain gates, the authority classification included. `gates.passedBy` counts the passing tokens by authority label. `hotNoSafeBasket` lists the HOT categories below that bar, flagged `hot_no_safe_basket`, with passed/failed counts and the top failure reasons. `excluded` lists the blocklisted categories with a reason for each. Each basketable theme carries `basket`, its basket before the Jupiter exit quotes. When two themes' baskets share at least 50% of their weight (summing the smaller weight of each shared token), the theme with more Solana tokens gets `duplicate_of: <id>` and is hidden; `?all=1` shows it. All other categories are omitted.
- `GET /baskets/:categoryId?size=100`: tokens, weights, every check (pass/fail/skipped), rejected tokens with reasons, exit cost, stress quotes and the riskometer. Returns 404 for an unknown category and 422 for an ineligible one.

## Pipeline (`server/src/engine/`)

1. **universe**: categories, then markets per category, then Solana mints from `/coins/list?include_platform=true` (cached 24h). A category is eligible with 4+ Solana tokens that have a market cap.
2. **safety**: stablecoin/wrapped/LST exclusion, 24h volume, FDV/market cap, mint and freeze authority (see below), honeypot flag, best-pool liquidity, DEX volume/liquidity (wash trading), oldest major pool age, and top-10 holders. Holder concentration excludes pool, AMM, exchange and burn addresses. Market-level gates run for every token. Onchain gates run for the top 40 by market cap that pass the market gates.
   **Authority classes** (`engine/authority.ts`, program IDs in `engine/knownPrograms.ts`). If CoinGecko reports `"no"` for both authorities, the token is REVOKED and no RPC call is made. Otherwise the mint account is read over Solana RPC (`SOLANA_RPC_URL` to override) and each authority address is classified:

   | Class | Rule | Result |
   | --- | --- | --- |
   | REVOKED | null, or the System Program | pass |
   | BRIDGED | the Wormhole Token Bridge `mint_signer` PDA (`wormDTUJ…`, seed from the bridge source; it matches Wormhole WETH on mainnet) | pass, labelled with the bridge, weight ≤ 20% |
   | MULTISIG | a multisig that needs at least 2 distinct keys: a Squads v4 (`SQDS4…`) or v3 (`SMPLec…`) account or vault, or an SPL Token / Token-2022 native multisig. A vault is matched by reading its recent transactions, finding the Squads-owned multisig account and re-deriving the vault (index 0–15). The threshold is read from the account and shown as "m-of-n". A Squads v4 multisig with `config_authority` set ("controlled") takes the class of that authority | pass only if every other gate clears its threshold by 1.5x (exit impact included), weight ≤ 20% |
   | SINGLE_WALLET | on-curve address with no program data, or a multisig one key can satisfy (m = 1, or one key listed at enough positions) | reject |
   | UNKNOWN_PROGRAM | anything else; the owner program is recorded, with its Anchor IDL name if it publishes one | reject |
   | UNRESOLVED | the RPC lookup failed | reject |

   RENDER stays UNKNOWN_PROGRAM. Its mint authority is an account of Render's own `circuit_breaker` program (`circiq…`) and its freeze authority an account of its `emission_distributor` (`distZX…`); both names come from the programs' on-chain IDLs. Neither program is a DAO governance program. Both are upgradeable by a Squads v4 4-of-14 vault, but the distributor's `authority` field is a single wallet. Its powers cannot be verified without the program source, so RENDER is not treated as a multisig.

   Only the Wormhole Token Bridge is listed as a bridge. Wormhole NTT and LayerZero OFT deploy one program per token, and no official source states a fixed mint PDA for Allbridge or deBridge. Tokens on those bridges show as UNKNOWN_PROGRAM, with the owner program recorded.
3. **exitTest**: Jupiter `lite-api.jup.ag/swap/v1/quote` sells each position to USDC. A token is rejected above 1% price impact. A 10x stress quote is stored. `basketExitCost` is floored at 0; when the quote beats the CoinGecko price, the negative value is kept in `basketExitCostRaw` (likewise `stressBasketExitCostRaw`).
4. **weights**: inverse 30d volatility, at most 30% per token (20% for bridged or multisig authority) and at most 0.5% of the token's best-pool liquidity per position, 4–6 tokens. Tokens are ranked by a quality score (liquidity, age, holder spread, volatility). Tokens that fail the exit test are replaced and the weights recomputed.
5. **heat**: the 7d market-cap change of the category's Solana members against a benchmark (`config.heat.benchmark`: `global` = `/global/market_cap_chart`, the default; `solana-ecosystem` and `sol` are also available, see `npm run heat`), breadth, volume trend (last 7d against the prior 23d), and a one-coin flag (>60% of the gross gain).
6. **riskometer**: covariance-based basket volatility, raised one level for thin liquidity or high stress impact.

**Narrative blocklist.** `config.categoryFilter` holds regex patterns, each with a reason, plus an allow list. It removes lists that are not narratives: exchange, launchpool and launchpad lists, launch venues (pump.fun and other *.fun platforms), VC portfolios, chain ecosystems, "made in X" lists, stablecoins, wrapped and bridged tokens, and LSTs. It also removes tokenized-securities issuers, receipt and vault tokens, token standards and regulatory lists; these extras are marked `(extra)` in the config. `npm run narratives` prints every exclusion, grouped by reason.

**Caching.** Responses are cached on disk in `server/.cache`: categories 1h, markets 30 min, token info and holders 6h, pools 1h, mint accounts 6h, account owners and signature lists 24h, and finalized transactions 30 days. A token that appears in many categories is fetched once.

All thresholds are in `server/src/config.ts`.
