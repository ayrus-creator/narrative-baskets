<p align="center"><img src="app/assets/images/icon.png" width="96" alt="Orbit icon"/></p>

<h1 align="center">Orbit</h1>
<p align="center"><b>Buy a crypto narrative, safely, in one tap.</b><br/>
Pick a theme (AI, memes, DePIN…). Orbit finds its Solana coins on CoinGecko, rejects the dangerous ones and tells you why, and launches you into a balanced set of safe coins with <b>one wallet approval</b>.</p>

<p align="center">
<b>📱 <a href="https://github.com/ayrus-creator/orbit/releases/latest">Download the APK</a></b> &nbsp;·&nbsp;
<b>🎬 <a href="https://youtu.be/s1nw9wasmaA">Watch the 3-minute demo</a></b> &nbsp;·&nbsp;
<b>🧪 No wallet, no SOL, no sign-up needed</b>
</p>

Data provided by [CoinGecko](https://www.coingecko.com).

<p align="center">Built for the <b>Solana Seeker</b> · Long Tail hackathon (CoinGecko × Superteam), Seeker Mobile Apps track</p>

---

## For judges: try it in 60 seconds

1. Download **orbit-judge.apk** from the [latest release](https://github.com/ayrus-creator/orbit/releases/latest) and install it on any Android phone (Android 7+, a Seeker is ideal).
2. Open **Orbit**. Watch the word ORBIT turn into coins and settle into orbit.
3. Tap **Try it now (no wallet needed)**. The app creates a devnet demo account on the phone and gives it **10 demo USDC**. Every network fee is paid for you.
4. Open **Explore**, filter by heat (**Giant stars · Suns · Cooling stars · Cold planets**) and open a theme. Tap any moon (coin) to see why it's in; scroll to **Why the others don't** for every rejected coin and its reason, and to **In the news** for live headlines.
5. Tap **Launch into orbit**, choose an amount, check the preview (every coin, its share, a live Jupiter quote) and approve **once**.
6. Go to **Orbits**: value, heat, guardian warnings. **Leave orbit** sells the whole theme back to demo USDC in one approval and moves it to **Past orbits**.

Prefer a real wallet? **Connect wallet** works with Solflare, Phantom or the Solana Mobile Fake Wallet through Mobile Wallet Adapter, with Sign In With Solana. In demo mode the wallet needs **zero SOL**: Orbit's devnet treasury pays every fee and account rent; the wallet only approves.

> **Why devnet for judging?** Orbit's engine reads **live mainnet data** from CoinGecko and prices every coin with a **real Jupiter mainnet quote**; only the settlement is play money on devnet. Judges can test the full flow risk-free, and no wallet has to trust a brand-new app identity with real funds. **Real (mainnet)** mode is in Profile and buys real coins through Jupiter.

If the very first load takes a moment, the free server is waking up; the app shows a bundled theme list at once and swaps in live data when the server answers.

## Demo video

[![Orbit demo video](docs/screens/02-home.png)](https://youtu.be/s1nw9wasmaA)

2 min 48 s: the problem, Explore, the six-layer safety engine ("250 coins in, 6 moons out"), a one-approval launch from a wallet holding zero SOL, Leave orbit, and the extras.

## Screenshots

| | | | | |
| :---: | :---: | :---: | :---: | :---: |
| <img src="docs/screens/01-intro.png" width="150"/><br/>Intro | <img src="docs/screens/02-home.png" width="150"/><br/>Home | <img src="docs/screens/03-explore.png" width="150"/><br/>Explore by heat | <img src="docs/screens/04-theme.png" width="150"/><br/>A theme (planet + moons) | <img src="docs/screens/05-verdict.png" width="150"/><br/>Why a coin is in |
| <img src="docs/screens/06-rejected.png" width="150"/><br/>Why the others don't | <img src="docs/screens/07-launch-preview.png" width="150"/><br/>Launch preview | <img src="docs/screens/08-in-orbit.png" width="150"/><br/>Launched: 6 moons | <img src="docs/screens/09-left-orbit.png" width="150"/><br/>Leave orbit | <img src="docs/screens/10-coin-chart.png" width="150"/><br/>Any coin + verdict |

## The problem

Crypto moves in **narratives**: AI, memes, real-world assets, DePIN. When a story heats up, its coins tend to rise together; when it cools, they fall together. Buying a narrative today means:

- picking from dozens of coins, many of them traps: too little liquidity to sell, one wallet holding half the supply, a team that can still mint or freeze, or a coin you can buy but **can't sell**;
- doing five separate swaps, approvals and fees;
- having no idea when the story is cooling off.

## What Orbit does

| | |
| --- | --- |
| 🪐 **Themes become planets** | Every CoinGecko category is a body in space. A heat score (0–100) morphs it: **giant star** (red-hot) → **sun** → **cooling star** → **cold planet**. Explore filters and sorts by it. |
| 🛡️ **Six-layer safety engine** | Every Solana coin in a theme is checked; each coin in or out gets a plain-English reason ("Top 10 holders own 35% (under 50%)."). |
| ⚖️ **Smart weights** | Calmer coins get more. At most 30% per coin (40% in a 3-coin *Small orbit*), never more than 0.5% of a coin's best pool. |
| ✍️ **One approval** | The whole orbit is bought in one wallet request (one treasury-co-signed transaction on devnet; one MWA request for every Jupiter swap on mainnet). |
| ⏳ **Staying power** | A chip from real data (size, 30-day volatility, meme category): "Big theme · usually months", "Mid wave · usually weeks", "Fast hype · often days". Not a promise. |
| 📰 **Live news** | Latest CoinGecko news for the theme's coins, plus a "N stories this week" chip on the star. |
| 🚨 **Guardian** | Re-checks every coin you hold; warns you if one stops passing or the theme starts fading, with a one-tap exit. |
| 🚀 **Leave orbit** | Sell the whole theme back to USDC in one approval; it moves to **Past orbits** with what you paid and got back. |
| 🔍 **Any coin** | Search every CoinGecko coin on any chain: line or candles, press-and-drag to trace, and an instant "Orbit-safe ✓ / Can't hold orbit ✗" verdict for Solana coins. |
| 🌍 **Made for you** | USD / INR / EUR, hide amounts, weekly digest (Sunday 6 pm), home-screen widgets, shareable orbit cards, Seeker badge and .skr name. |

## The six layers

| # | Layer | What it checks |
| --- | --- | --- |
| 1 | **Universe** | Only Solana coins in the CoinGecko category; stablecoins, wrapped tokens and LSTs out; non-narrative lists (launchpads, VC portfolios, chain lists…) blocklisted. |
| 2 | **Market gates** | Best-pool liquidity ≥ $250k · 24 h volume ≥ $100k · DEX volume/liquidity ≤ 20 (wash trading) · oldest major pool ≥ 30 days · top-10 holders < 50% (pools, exchanges and burn addresses excluded) · FDV ≤ 3× market cap · honeypot flag. |
| 3 | **Who controls it** | Mint and freeze authority classified on-chain: revoked ✅ · Wormhole-bridged (cap 20%) · real multisig m ≥ 2 (must clear every gate by 1.5×, cap 20%) · single wallet ❌ · unknown program ❌. |
| 4 | **Exit test** | A real Jupiter sell quote for your position: more than 1% price impact = out. A 10× stress quote is stored. |
| 5 | **Smart weights** | Inverse 30-day volatility, ≤ 30% per coin (40% in a 3-coin orbit), ≤ 0.5% of the best pool, 4–6 coins (3 = Small orbit). |
| 6 | **Heat** | The theme vs the whole Solana ecosystem (7 d and 24 h relative strength, breadth, volume trend) → 0–100 → Rising / Steady / Fading. |

Themes with only 1–2 safe coins appear as **Forming planets**: viewable, not launchable. Full detail in [Pipeline](#pipeline-serversrcengine).

> "Safe" means **the obvious traps are removed**. It does not mean prices can't fall: if a narrative dies, the whole orbit can drop. Orbit is not financial advice.

## How the CoinGecko API is used

All calls go through the server (`server/src/clients/coingecko.ts`) with the Pro API key, a rate limiter and an
on-disk cache. The app never calls CoinGecko itself.

| Endpoint | Why | Cached |
| --- | --- | --- |
| `GET /coins/categories` | The list of themes (narratives) to consider, minus a blocklist of non-narratives | 1 h |
| `GET /coins/markets?category=…&price_change_percentage=…` | Every coin in a theme: price, market cap, FDV, 24 h volume, 24 h and 7 d change. Feeds the market safety gates, heat, the guardian's prices and "today's change" in My orbits | 30 min |
| `GET /coins/list?include_platform=true` | Maps each coin to its Solana mint address | 24 h |
| `GET /coins/{id}/market_chart` | Daily price history: 30-day volatility for the weights and covariance for the riskometer | 1 h |
| `GET /global/market_cap_chart` | The optional "global" heat benchmark (`npm run heat`) | 30 min |
| `GET /simple/price?ids=solana` | SOL price, to size a mainnet buy paid in SOL | 1 min |
| `GET /exchange_rates` | USD → INR / EUR for the app's display currency (`GET /fx`) | 1 h |
| `GET /onchain/networks/solana/tokens/{mint}/info` | Mint and freeze authority as CoinGecko reports them (both "no" skips the RPC lookup), honeypot flag | 6 h |
| `GET /onchain/networks/solana/tokens/{mint}/pools` | Best-pool liquidity, DEX volume vs liquidity (wash trading), oldest major pool's age | 1 h |
| `GET /onchain/networks/solana/tokens/{mint}/top_holders` | Top-10 holder concentration (pools, AMMs, exchanges and burn addresses excluded) | 6 h |
| `GET /search?query=…` | "Search any coin" on Explore: every coin on every chain. CoinGecko's matches (it returns up to 25) plus the other name and symbol matches from `/coins/list`, ordered by market cap rank, 25 a page with "Show more"; each marked on Solana or not (via `/coins/list` mints). The last good results are served while CoinGecko rate-limits | 10 min |
| `GET /coins/markets?ids=…&per_page=250` | Prices, logos and ranks for all of a search's matches in one call; price, 24 h / 7 d / 30 d change, market value, 24 h volume and logo for the coin screen. The coin screen's verdict reruns the safety gates above on that one coin (token info, pools, top holders, plus a $100 Jupiter exit quote) | 5 min |
| `GET /coins/{id}/ohlc?days=…` | The coin screen's candles, for any coin: 1D = 48 × 30 min, 7D = 42 × 4 h, 1M = 30 × 1 day and 3M = 90 × 1 day (`interval=daily`), 1Y = ~92 × 4 days | 5 min (1D), 15 min (7D), 1 h |
| `GET /coins/{id}/market_chart?days=…` | The coin screen's line (the default), thinned to at most 180 points | 5 min (1D), 15 min (7D), 1 h |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/{hour\|day}?aggregate=…&limit=…&token={mint}` | Orbit charts, on request: candles of each coin's most liquid pool (from `…/tokens/{mint}/pools`). 1D = 24 hourly candles, 7D = 42 four-hour candles, 30D = 30 daily candles. `token` makes the candles price our coin whichever side of the pool it is on. The same candles build the orbit index for "This orbit vs SOL" and the sparklines in My orbits | 5 min (1D), 1 h (7D, 30D) |
| `GET /news?coin_id=…` | "In the news" on a theme screen: latest headlines (title, source, time ago, link) for the theme's coins, and the "N stories this week" chip on its star. Display only; heat is never changed by news | 30 min |

Budget: about 75k calls a month for the background refresh (details under [API](#api)). Charts, search and coin
checks cost calls only when someone uses them and the cache is cold (a coin check is about 5 calls): 1 per coin chart (OHLC or market chart, per range and kind) and 2 per coin plus 2 for SOL
per orbit chart, per time range per cache period.

## How Solana Mobile is used

- **Mobile Wallet Adapter**: connect, and sign every swap of an orbit in one wallet request (mainnet), or the
  single treasury-co-signed transaction of a demo buy or leave orbit (devnet). The app's identity is verified on
  GitHub Pages; reauthorization is silent.
- **Sign In With Solana**: on connect the app asks the server for a one-time payload (`GET /siws/payload`) and
  passes it to MWA `authorize` as `sign_in_payload`. The server verifies the wallet's `sign_in_result` and spends
  the nonce (`POST /siws/verify`). Wallets without Sign In With Solana fall back to a plain `authorize`.
- **Seeker identity**: `GET /identity/:owner` checks, on mainnet, whether the wallet holds a Seeker Genesis
  Token (`@solana-mobile/skr-genesis-token`) and reads its `.skr` name (`@solana-mobile/skr-domain`), following
  docs.solanamobile.com. The app shows a **Seeker** badge and the name; Seeker owners get 25 demo USDC from the
  faucet instead of 10.
- **Home-screen widgets** (`react-native-android-widget`, via its config plugin): **My orbits** (total value,
  today's change) and **Planet of the day** (the top Rising theme you can buy). Tapping opens the app.
- **Notifications** (`expo-notifications`, local): a weekly digest on Sunday at 18:00 with your orbits' week
  and any guardian warnings, plus guardian alerts.
- **Share sheet**: an image card of the planet and its moons ("Check out the Parody Meme orbit: 3 moons, 51 couldn't hold orbit")
  captured with `react-native-view-shot` and shared with `expo-sharing`.

## Proof it works

Real devnet transactions recorded for the demo video (Solscan, devnet):

- **Launch into orbit**: 6 coins in **one** transaction, the user's wallet held **0 SOL**: [V3bJds…XeAG](https://solscan.io/tx/V3bJdsL5KwSZ6S2k4won3Py3D3ypFoSsVYsGqxWGKDo3tmhj9ab6QovYTw9E9HngpWn45xmSMbXwnPBBcTaXeAG?cluster=devnet)
- **Leave orbit**: all 6 coins sold back to demo USDC in one transaction: [4juvij…7DG](https://solscan.io/tx/4juvijXrwS2hb6h8VjTBRyEUWW43wqQNzLo1ztbvExpR8RPjHt8K2QFCYkCUJFNc5btt99b4SoTgSFvk7MkT77DG?cluster=devnet)
- **Faucet** (Get 10 demo USDC): [5ZvxnJ…ai8V](https://solscan.io/tx/5ZvxnJwyUkkgSWAPvTK1sn5MZXA8jXKHzgaaNUxda1JFzbjkrBudHruyxkZv5kssDvYX24WhYcRmuJyGVZ6aAi8V?cluster=devnet)
- Demo treasury (pays every fee and account rent): [9ofmna…XNS2](https://solscan.io/account/9ofmnaYoDjmQ2S5q86CJEwFk3oYfgTNeH673xUpKNXS2?cluster=devnet)

Tests: `npm test` in `server/` (**224 tests**, offline fixtures recorded from the live APIs) and in `app/` (**287 tests**: screens, MWA flow, Skia safety, widgets, digest, currency, leave-orbit reconciliation).

## Built during the hackathon

Everything in this repository was written during the hackathon: the first commit (server scaffold) is dated
2026-12-13, and the commit history shows the build step by step: CoinGecko and Jupiter clients, safety gates,
authority classes, weights and heat, the snapshot API, the Android app, Mobile Wallet Adapter buys, devnet demo
mode, the guardian, the Seeker features, the Orbit redesign (Skia-drawn space, planets by heat, metal coins),
coin search and charts, CoinGecko news, and the GitHub Actions APK build (`.github/workflows/android-apk.yml`).

## Limitations (honest)

- **Demo mode is play money.** Coins, weights and prices are live mainnet data, but demo buys mint mock tokens
  on devnet at the price a live Jupiter quote gives; nothing trades on a real market.
- **Real (mainnet) mode** buys real coins through Jupiter, one swap per coin. Wallets may warn about an app
  identity they haven't reviewed yet.
- **Safety checks reduce risk, they don't remove it.** They read the latest snapshot (rebuilt every 10 min);
  a coin can change between snapshots. Tokens behind bridges other than Wormhole Token Bridge show as an
  unknown program and are rejected.
- **Free server.** The API runs on Render's free plan, kept awake by a scheduled health ping. After a deploy or
  restart it rebuilds its theme list for a few minutes; meanwhile the app shows the list it saved last time, or a
  list bundled into the APK on a first launch.
- **Unknown-site warning.** Wallets such as Solflare show "Unknown site" for Orbit's new identity
  (`ayrus-creator.github.io`) until they review it; approving works, and demo mode needs no SOL.
- **Widgets and the digest use the last data the app saw.** My orbits on the home screen updates when the app
  has fresh numbers; the weekly digest is scheduled with this week's figures each time the app runs, so it can be
  out of date if the app hasn't been opened. Planet of the day fetches fresh data every 30 minutes.
- **The Seeker perk needs a connected wallet.** The in-app demo account is a new keypair, so it never holds a
  Seeker Genesis Token.
- **Android only.** No iOS build.

## What's next

- **Gasless mainnet**: sponsor network fees for real launches, as the devnet treasury already does in the demo.
- **Follow the narrative**: alerts when a theme you hold turns Fading, and optional auto-rebalance.
- **Solana dApp Store** release for Seeker.
- **More chains**, once one-approval buys can work safely across them.

## Architecture

```
 CoinGecko Pro API ─┐                    ┌─ Jupiter (quotes, swap build)
 Solana RPC (mainnet)┼─► server (Node, Hono) ◄┤
 Seeker / .skr libs ─┘   snapshot every 15 min└─ Solana devnet (demo treasury)
                              │  REST (JSON)
                              ▼
                  Android app (Expo, React Native)
          MWA · SIWS · widgets · notifications · share sheet
```

- **Server** (`server/`): builds a snapshot of every orbit-ready theme every 15 minutes (pipeline below) and
  serves it; requests make no upstream calls. It builds unsigned swap transactions for wallets, runs the devnet
  demo treasury, the guardian, Seeker identity lookups and Sign In With Solana verification. It holds no user
  keys.
- **App** (`app/`): Expo Router screens (Home, factsheet, buy, My orbits, leave orbit, settings), a wallet layer
  over Mobile Wallet Adapter, and a sync component that keeps the widgets and the weekly digest up to date. See
  `app/README.md`.
- **Deploy**: one Render web service from `render.yaml`.

## Reference

### Setup

```bash
cd server
npm install
# COINGECKO_API_KEY is read from ~/.env (or the environment). It is never logged or committed.
```

### Commands (run in `server/`)

| Command | What it does |
| --- | --- |
| `npm start` | API on `http://localhost:8787` (`PORT` to change); builds the first snapshot on start |
| `npm run scan -- <categoryId> [...] [--size=100] [--all] [--json]` | Included and rejected tokens with reasons |
| `npm run narratives -- [--top=25]` | Prints the blocklisted categories, then the orbit-ready narratives ranked by heat. The first run gates every token of every eligible category; later runs mostly hit the cache. |
| `npm run heat -- [categoryId ...]` | Heat diagnostics: raw inputs, component scores and the label under each benchmark (global, solana-ecosystem, sol). Read-only. |
| `npm test` | Vitest, offline (recorded fixtures) |
| `npm run capture-fixtures -- <categoryId> [--chain-only]` | Re-record the integration fixture (`--chain-only` keeps market data and quotes, re-records only Solana RPC calls) |
| `node scripts/diagnoseSwaps.mjs [categoryId] [amountUsd] [wallet]` | Builds an orbit's swaps on the live API and checks each one the way a wallet would, signing and sending nothing: lookup tables, compute budget, token program, simulation with program logs, blocks left on the blockhash |
| `npm run demo:treasury` | Devnet demo: creates (or reuses) the treasury keypair in `server/.devnet-treasury.json` (gitignored), asks for devnet SOL, and prints the value to paste into Render as `DEVNET_TREASURY_SECRET` |
| `npm run demo:smoke -- [categoryId] [amountUsd]` | Devnet demo end to end with a throwaway wallet: faucet, build an orbit buy, sign, send, portfolio (`DEVNET_RPC_URL=http://127.0.0.1:8899` runs it on `solana-test-validator`) |
| `npx tsx scripts/captureAuthorityFixtures.ts` | Re-record the real-token authority cases (RENDER, Wormhole WETH, AIXBT, BONK, ATH, GRASS, VIRTUAL) |

### API

The API serves a snapshot; requests make no upstream calls, except the chart, search and coin-check endpoints (cached, below). On start, and every 15 minutes after, the server rebuilds the full orbit of every orbit-ready theme, Jupiter exit quotes included (about 1 RPC call and a few dozen CoinGecko calls). Every 3 hours it first rescans every category to find which themes are orbit-ready (about 265 CoinGecko calls; blocklisted categories are not fetched). The snapshot is kept in memory and written to `server/.cache/snapshot.json` (`SNAPSHOT_FILE`), and is reloaded from there on restart. Until the first snapshot exists, `/narratives` and `/baskets/:id` return 503 with `Retry-After: 60`. CORS is open to every origin unless `CORS_ORIGIN` lists the allowed ones.

At those intervals, background refreshes use about 75k CoinGecko calls a month (25k for the rescans, 50k for the 15-minute rebuilds). Check that against your plan's monthly credits.

- `GET /health`: status and the snapshot's `updatedAt`.
- **First-launch fallback (for judges).** The app bundles a recent lean theme list (`app/assets/themes-fallback.json`). With no list saved on the phone it is shown at once ("saved list · updating…") and replaced by live data as soon as the server answers; it is never saved as the phone's own copy. Refresh it before a final build with `cd app && npm run snapshot:themes` (asks the live server, waiting up to 6 min while it prepares), or from a saved server snapshot with `cd server && npm run lite-snapshot`. The server starts its first scan the moment it boots and logs what it serves meanwhile and how long the first snapshot took (`boot: first snapshot ready Ns after boot`).
- `GET /narratives?lite=1` (what the app uses): the same lists, answered from the in-memory snapshot (never a scan inside a request), with only the fields the cards draw and each buyable theme's 7-day `spark` (≤42 values scaled 0..1, plus `change`), precomputed in the background after every rebuild. All responses are gzipped. The snapshot rebuilds every 10 min and is saved to disk; note that on a host without a persistent disk (Render's free plan), a restart starts empty until the first rebuild finishes.
- `GET /narratives`: `updatedAt` (orbits rebuilt) and `universeUpdatedAt` (themes rediscovered). `narratives` lists the orbit-ready themes, ranked by heat (HOT / WARM / COOLING). A theme is orbit-ready when at least 3 Solana tokens pass every gate except the Jupiter quote (market gates and onchain gates, the authority classification included) and its full orbit then forms. Each theme carries `basket`, its full orbit (tokens and weights). A 3-coin orbit is a "Small orbit" (`small: true`): the same gates and caps, and at most 40% in any one coin (4 or more coins: the usual cap). The category scan covers every Solana-relevant CoinGecko category with at least 2 Solana coins; it runs every 3 h and is saved with the snapshot, so a restart reuses it instead of rescanning. `gates.passedBy` counts the passing tokens by authority label.
  - `noSafeBasket`: themes that passed the pre-filter but whose orbit failed to form, for instance when exit tests fail. They are flagged `no_safe_basket` with a `reason`.
  - `hotNoSafeBasket`: HOT themes below the pre-filter bar, flagged `hot_no_safe_basket`, with passed/failed counts and the top failure reasons.
  - `excluded`: blocklisted categories, each with a reason.
  - Duplicates: when two orbits share at least 50% of their weight (summing the smaller weight of each shared token), the theme with more Solana tokens gets `duplicate_of: <id>` and is hidden. `?all=1` shows it.

  All other categories are omitted.
- `GET /baskets/:categoryId`: the snapshot orbit with `updatedAt` and `source: "snapshot"`. It holds tokens, weights, every check (pass/fail/skipped), rejected tokens with their stage and reasons, the exit cost, the stress quotes and the riskometer. Every token, included or rejected, carries `plain`, one short sentence per check for the app's factsheet ("Nobody can create new coins or freeze wallets (revoked).", "Top 10 holders own 35% (under 50%).", "Selling your share now costs 0.27%."). The technical `checks` and `metrics` are kept. Status codes:
  - 404: a category that isn't orbit-ready in the snapshot, or an unknown one.
  - 400: a `size` other than the snapshot's ($100).
  - With `ALLOW_LIVE_BASKETS=1`, any theme and size is built on request instead (this costs API calls).

- `GET /coin-color?image=` (a `coin-images.coingecko.com` logo URL): `{ color: "#rrggbb" | null }`, the logo's dominant vivid colour, used to tint coins without a hand-picked colour. PNG logos are decoded with `node:zlib` (no image library); grey logos and other formats give `null`. Cached 30 days (server and phone), 240 per IP per minute.
- `GET /chart/price/:id?range=1d|7d|1m|3m|1y&kind=line|candles` (any CoinGecko id, defaults 1d and line): `candles` `{ t, o, h, l, c }` (close time in unix ms, USD) or line `points` `{ t, p }`, oldest first, with `stats` `{ first, last, high, low, change }` for the range and `candleMs`. No history, or CoinGecko busy, gives empty data, `stats: null` and a plain `message` (not cached). Rate-limited per IP.
- `GET /chart/coin/:mint?tf=1d|7d|30d` (kept for older app builds): OHLCV candles `{ t, o, h, l, c, v }` (unix ms, USD) of the coin's most liquid Solana pool, oldest first, with `change` (first open to last close). No pool or no history gives `candles: []` and a plain `message`. Rate-limited per IP.
- `GET /chart/basket/:categoryId?tf=7d|30d`: the snapshot orbit as an index that starts at 100. At each candle time it is the weighted average of every coin's close divided by its first close (weights as in the orbit today; a missing candle carries the last close forward; the line starts once every coin has a price). `points` also carries SOL re-based to 100 on the same times, and `change` gives both. Coins with no history are listed with `included: false` and the others re-weighted; under half the weight with history gives `points: []` and a `message`. 404 for themes without an orbit.
- `GET /search?q=…&page=…` (2–50 characters, page 1–20): every CoinGecko coin matching, on any chain, by market cap rank, 25 a page: `{ query, results, page, perPage, total, hasMore }`, each result `{ id, name, symbol, thumb, marketCapRank, priceUsd, change24h, mint, onSolana }`. Coins without a Solana address have `mint: null` (price and chart only). While CoinGecko rate-limits, the last good results come back with `stale: true`; with none, 503 `code: "search_busy"` and `Retry-After`. Cached 10 min, 60 per IP per minute.
- `GET /coin/:id` (a CoinGecko id): price, 24 h / 7 d / 30 d change, market value, 24 h volume, and `verdict`: the orbit engine's gates run on this one coin (asset type, 24 h volume, FDV, authority class, honeypot, best-pool liquidity, wash trading, pool age, top-10 holders, and a $100 Jupiter exit quote), each with its `plain` sentence, and `basketSafe` when all pass. `themes` lists the buyable themes whose current orbit holds it. A coin not on Solana gets `verdict: null` and the `message` "Not on Solana, so it can't join an orbit. Price and chart only."; an unknown id gives 404. Cached 5 min, 15 per IP per minute. Orbit-safe means it passes the gates; an orbit also needs 30 days of price history and three safe coins in the theme.

#### Forming planets (`watchlist`)

`/narratives` also returns `watchlist`, shown in the app as Forming planets: themes where 1–2 coins pass every gate (an orbit needs 3). This includes themes whose full orbit failed at the exit test with 1–2 coins left. Themes with the same set of passing coins are shown once (the narrowest category). Sorted by heat. Each entry has `passingTokens`, `needed` and the top failure reasons of the other coins. Each reason has a `plain` sentence ("20 coins trade too little each day."). Forming themes are viewable but not buyable. Orbit-ready entries also carry `riskometer` and `basketExitCost`.

`GET /watchlist/:id`: one watchlist theme coin by coin. `passed` holds the coins that pass every check (with
one plain sentence per check); `failedGroups` holds the rest, grouped by the first check each one fails, with a
plain title ("3 coins have trading pools that are too small."). `banner` reads "Not buyable yet: needs 4 safe
coins, has 3". Heat labels are HOT / WARM / COOLING in the API; the app shows them as Rising / Steady / Fading.

#### Buying an orbit

- `POST /swap/build`, body `{ userPublicKey, inputMint, amountUsd, categoryId }`:
  - `inputMint` is USDC or SOL (`So111…112`). `amountUsd` must be between 1 and 1,000. `categoryId` must be a buyable theme in the current snapshot.
  - For each orbit coin (snapshot weights), the server calls Jupiter Swap API V2 `GET https://api.jup.ag/swap/v2/build` with `slippageBps=100` and the user as `taker`. That call returns the route's instructions, not a transaction.
  - The server compiles them into an **unsigned v0 transaction**: the user is fee payer, plus Jupiter's lookup tables and blockhash, and a compute-unit limit.
  - The tip instruction (only for Jupiter's `/submit`) is left out. Jupiter documents `/build` transactions for signing and sending yourself (they can't go through `/execute`), which is what the wallet does.
  - Jupiter sometimes references an address lookup table that no longer exists on-chain. The server checks every table. It drops a dead table when the transaction still fits in 1232 bytes; otherwise it rebuilds, excluding the DEXes whose pools sit in that table (`excludeDexes`), for up to 3 builds.
  - Each transaction is simulated (`sigVerify: false`) to set its compute-unit limit (1.2x the used units, capped at 1.4M, as in Jupiter's `/build` guide) and to catch failures before signing.
  - Returns `transactions` (base64, in leg order) and, per coin, the USD in, the expected tokens out, the minimum after slippage, the price impact, the route, and a status (`ready`/`failed` with the reason).
  - Totals cover network fees and rent for new token accounts. `warnings` flags any coin that couldn't be prepared.
  - Errors:
    - 400: invalid input.
    - 404: the theme isn't buyable.
    - 422: not enough of the input token, not enough SOL for fees and rent, or no swap could be prepared.
    - 429: more than 6 builds a minute from one IP.
  - The server holds no user keys and signs nothing. Keyless Jupiter works at 0.5 requests/s; `JUPITER_API_KEY` (server-side only) raises that.
- `POST /swap/status`, body `{ signatures: [...] }` (1–20): each signature's `state` (`confirmed`, `pending`, `failed` with `err`, or `not_found`).

#### Demo mode (devnet)

Wallets refuse to sign for an app identity they haven't reviewed yet (Solflare flags it as a scam), so the app
also has a **Demo mode** on Solana devnet. The selection is unchanged: themes, safety checks, orbits, weights
and prices are the same live mainnet data. Only the execution is play money:

- A **treasury** keypair (`DEVNET_TREASURY_SECRET`, set on Render, never committed) pays every network fee and
  account rent and is the mint authority of all demo tokens. Users need **no SOL**.
- **Demo USDC** and one **mock token per orbit coin** are Token-2022 mints with on-chain name and symbol
  (`"<name> (demo)"`, the coin's symbol, the coin's decimals). Each mock mint's keypair is derived from the
  treasury secret and the coin's mainnet mint (HMAC-SHA256), so the mainnet → devnet mapping needs no storage and
  survives restarts. Mints are created on demand, and ahead of time for the current orbits.
- `GET /demo/info`: cluster, treasury address and SOL, demo USDC mint.
- `POST /demo/faucet`, body `{ userPublicKey }`: mints 10 demo USDC to the wallet (25 if it holds a Seeker Genesis Token), creating its token account. The response says whether the Seeker perk applied (`seeker`).
  At most 6 per wallet and 60 per IP per hour (generous: judges may share a venue's IP), and only while the
  wallet holds under 50.
- `POST /demo/swap/build`, body `{ userPublicKey, categoryId, amountUsd }`: ONE legacy transaction (≈800 bytes
  for 4 coins) in which the user transfers `amountUsd` demo USDC to the treasury and the treasury creates the
  user's token accounts and mints each coin. Each coin gets `amountUsd × weight`, and the amount minted is what a
  **live mainnet Jupiter quote** gives for that much USDC (the CoinGecko price if Jupiter can't quote it). The
  transaction is simulated, then signed by the treasury (fee payer, slot 0) with a fresh devnet blockhash
  (~60 s); the wallet adds the user's signature (slot 1) and sends it.
- `POST /demo/cashout/build`, body `{ userPublicKey, coins: [{ mainnetMint, amountRaw }] }` (1–10 coins):
  ONE transaction selling demo coins back for demo USDC. The user burns each coin (capped at what the wallet
  holds; an emptied token account is closed, its rent back to the treasury). The treasury mints the demo USDC
  that a **live Jupiter mainnet quote** (coin → USDC) gives for them, or the CoinGecko price if Jupiter can't
  quote. Treasury-signed and fee-paying, like a buy (≈760 bytes for 4 coins). 422 `nothing_to_sell` if the wallet
  holds none of them.
- `POST /demo/swap/status`, body `{ signatures }`: devnet confirmation status.
- `GET /demo/portfolio/:owner`: the wallet's demo coins, valued at the snapshot's mainnet prices, with the
  themes holding each coin, plus its demo USDC.
- `POST /demo/check`, body `{ categoryIds, mints }` (the guardian): for each mainnet mint, its price and
  whether it still passes every safety check in the latest snapshot, with a short and a plain reason when it
  doesn't (`"pool too small"`, "Its biggest trading pool holds only $120k (minimum $250k)."); for each theme,
  its trend (Rising / Steady / Fading), its 7-day change vs Solana, and whether it's still buyable.

Builds (buy and leave orbit) allow 60 a minute per IP. Without `DEVNET_TREASURY_SECRET` the demo endpoints
answer 501; a treasury under 0.05 SOL answers 503 (`treasury_empty`, which the app shows as a polite "try
again later"). Below 0.5 SOL the server logs `WARNING: demo treasury is low on devnet SOL … Refill <address>`
(checked every 5 minutes, logged at most every 10).

**Setting up the treasury.** In `server/`, run `npm run demo:treasury`. Devnet's RPC airdrop is closed, so the
script tells you to fund the printed address at https://faucet.solana.com (devnet, 5 SOL; signing in with GitHub
raises the limit). A user's first buy costs the treasury ≈0.002 SOL of rent per coin (Token-2022 accounts), and
each new mock mint ≈0.003 SOL. Paste the printed value into Render as `DEVNET_TREASURY_SECRET`.

### App (`app/`)

An Android app (Expo, from the official Solana Mobile `expo-kit-minimal` template), shown to users as **Orbit**:
*Put your money in orbit, only around safe coins.* Each theme is a **planet**; the coins that pass every safety
check are its **moons**, together an **orbit** ("Your AI orbit: 4 moons"); buying is "Launch into orbit",
selling is "Leave orbit", and rejected coins "couldn't hold orbit". (Code, API paths and the package id keep the
project's original "basket" names, e.g. `/baskets/:id` and `com.ayruscreator.narrativebaskets`.) Four tabs in a floating glass tab bar, with detail screens sliding up
over them:
- **Home**: "Your money" over a turning wheel of chrome coins, the planets you can orbit (by heat), then the Forming planets.
- **Explore**: "Search any coin…" (debounced, logos and prices, coins not on Solana greyed, recent searches kept on
  the phone) and the trending planets.
- **Orbits**: My orbits (Demo mode): value, P&L, a 7-day sparkline, guardian warnings and Leave orbit.
- **Profile**: wallet or demo account, Seeker badge and .skr name, Demo / Real mode, currency, hide amounts,
  widgets, the weekly digest, and a link to this README.
- Coin screen: price and changes, the candlestick chart, an "Orbit-safe ✓" / "Can't hold orbit ✗" card with every
  check and its reason, and "Found in" links to the orbits it is a moon of.
- Orbit factsheet (the planet with its moons circling), with a "This orbit vs SOL" line chart (7D / 30D). Tap a coin for its candlestick chart (1D /
  7D / 30D, volume bars, press and hold for O/H/L/C and time).
- Buy: signs all of an orbit's swaps in one Mobile Wallet Adapter request. Demo mode (devnet, the default) adds a
  faucet and a one-transaction demo buy.

It reads the server URL from `EXPO_PUBLIC_API_URL` and holds no keys. See `app/README.md`.

**Design ("Crimson Chrome" in space).** Near-black space with crimson and wine glows; Space Grotesk for numbers and
headings, Inter for body text; green and red only for gains and losses. Everything that moves is drawn with
**Skia on the GPU** (`@shopify/react-native-skia`), driven by Reanimated shared values on the UI thread, so
nothing animates through JavaScript per frame:

- **Space background**: one Skia canvas behind every screen (gradient, nebula, twinkling stars and a slowly
  turning ring of coins). It keeps moving while lists scroll and screens change; it pauses only in the
  background or with reduce motion.
- **Metal coins**: each coin face is drawn once into a cached image (polished, tinted metal, bevelled reeded
  rim, the token's real CoinGecko logo) and only transformed per frame: back disc, visible thickness as it turns,
  face and a sweeping highlight. Tints per coin (BTC gold, ETH silver, SOL purple-to-teal; others from the
  logo's dominant colour via `GET /coin-color`). Size follows market cap.
- **Planets by heat**: the theme's body morphs with its 0–100 heat: cold blue-grey planet, cooling ember,
  glowing sun, then a giant star with corona and flares. Its moons orbit on tilted ellipses, passing behind and
  in front of it; hotter bodies spin faster.
- **Intro**: the splash is the ORBIT wordmark; the letters flip into coins, spread into the ring and the ring
  settles behind Home (about 11 s on first launch, 3 s after; tap to skip).
- **Launch / Leave orbit**: a USDC coin splits into the moons that settle into orbit (Lottie confetti); leaving,
  the moons fall back into one USDC coin.
- **Lists**: FlashList; cards keep orbiting while you scroll (offscreen ones pause). Every Skia canvas sits in
  its own error boundary that falls back to a plain view, so a drawing bug can never blank the app.

With the system's reduce motion setting on, every animation is skipped or becomes a fade. Text meets WCAG AA
contrast (tested) and tap targets are at least 44 dp.

### Deploy (Render)

`render.yaml` at the repo root is a Render Blueprint for one Node web service (root `server/`, `npm ci --include=dev`, `npm start`, health check `/health`).

1. Push the repo to GitHub.
2. In Render, go to **New → Blueprint** and pick the repo. Render reads `render.yaml`.
3. When prompted, set `COINGECKO_API_KEY` (it is never stored in the repo). Optionally set `CORS_ORIGIN` to the app's URL.
4. Deploy. The first snapshot is ready about 2 minutes after start. `GET /health` shows its `updatedAt`.

`server/.env.example` lists every variable the server reads (names only).

Notes:
- Render's free instances sleep after 15 minutes without traffic, which stops the background refresh. On wake-up the server serves the old snapshot while it rebuilds. A paid instance stays awake.
- Render's disk is ephemeral. Without a persistent disk, the snapshot and the API cache are rebuilt after each deploy or restart.

### Pipeline (`server/src/engine/`)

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
5. **heat**: the 7d market-cap change of the category's Solana members against a benchmark (`config.heat.benchmark`: `solana-ecosystem`, the default, is the 7d change of the Solana-ecosystem market cap without stablecoins and wrapped tokens; `global` (`/global/market_cap_chart`) and `sol` are also available, see `npm run heat`), the same over 24 h, breadth, volume trend (last 7d against the prior 23d), and a one-coin flag (>60% of the gross gain). They blend into one `temperature`, 0–100, on smooth curves (level with the benchmark is mid-scale; no hard steps); the labels are bands of it: HOT (Rising) 55+, WARM (Steady) 30–55, COOLING (Fading) under 30, and HOT also needs a 7d lead and over half the coins up. The app draws the theme's body from the temperature: a cold planet under 30, a cooling star, a sun from 55, a giant star from 85, morphing smoothly (and once, on the theme screen, when it changed since the last visit). Hotter bodies have faster coin orbits.
   **Staying power** (`staying`, a text chip only): "Big theme · usually months" for large, calmer, non-meme categories (market cap ≥ $5B, 30-day volatility under 120%); "Fast hype · often days" for small (under $300M), very volatile (180%+) or small-to-mid meme categories; "Mid wave · usually weeks" otherwise. Volatility is the median annualized daily volatility of the top 5 coins over 30 days. Based on size and past swings, not a promise.
6. **riskometer**: covariance-based orbit volatility, raised one level for thin liquidity or high stress impact.

**Narrative blocklist.** `config.categoryFilter` holds regex patterns, each with a reason, plus an allow list. It removes lists that are not narratives: exchange, launchpool and launchpad lists, launch venues (pump.fun and other *.fun platforms), VC portfolios, chain ecosystems, "made in X" lists, stablecoins, wrapped and bridged tokens, and LSTs. It also removes tokenized-securities issuers, receipt and vault tokens, token standards and regulatory lists; these extras are marked `(extra)` in the config. `npm run narratives` prints every exclusion, grouped by reason.

**Caching.** Responses are cached on disk in `server/.cache`: categories 1h, markets 30 min, token info and holders 6h, pools 1h, mint accounts 6h, account owners and signature lists 24h, and finalized transactions 30 days. A token that appears in many categories is fetched once.

All thresholds are in `server/src/config.ts`.

