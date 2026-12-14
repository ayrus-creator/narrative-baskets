# Narrative Baskets: Android app

Expo app, created from the official Solana Mobile template `expo-kit-minimal`
(`npx solana-mobile@latest create app --template expo-kit-minimal`, then its own `npm run reset-project`).
The wallet connects through Mobile Wallet Adapter, used directly (`lib/mwa.ts`,
`components/wallet-provider.tsx`; the template's Seeker Connect wrapper was replaced because Phantom on
ordinary Android phones declined its authorization). It works with Phantom, Solflare and Seed Vault on
Seeker (Real mode, mainnet), and with the Mock MWA Wallet in Demo mode (devnet). Android only.

The identity the wallet shows (connect and sign) is "Narrative Baskets" at `https://ayrus-creator.github.io`,
icon `/icon.png`. That's a GitHub Pages site (repo `ayrus-creator/ayrus-creator.github.io`) serving
`/.well-known/assetlinks.json`, which links the package `com.ayruscreator.narrativebaskets` to the SHA-256
fingerprint of the EAS signing certificate, so wallets can verify the app. If the EAS keystore ever changes,
add its fingerprint there. Earlier identities failed: Phantom blocks onrender.com subdomains, and it couldn't
verify github.com. The API base URL is still the Render server. A stored auth token issued to another
identity is cleared at app start.

The app holds **no API keys**. It only talks to the basket engine in `../server`, live at
https://narrative-baskets.onrender.com. That is the default URL, and both EAS profiles set it.
`EXPO_PUBLIC_API_URL` overrides it, e.g. `http://localhost:8787` in `.env.local`.

## Modes

A switch on Home: **Demo (devnet)** (the default, stored on the phone) or **Real (mainnet)**.

- **Demo**: a banner on every screen ("Demo mode: devnet play money"), MWA chain `solana:devnet`. Themes,
  checks and baskets are the same live mainnet data; buying uses demo USDC on devnet (server `POST /demo/*`, see
  the root README). The server's treasury pays every fee and token account, so the wallet needs **no SOL**.
  - **Get 10 demo USDC** (Home, Buy, My baskets): `POST /demo/faucet`.
  - **Buy** (`app/demo-buy/[id].tsx`): preview from `POST /demo/swap/build` (each coin's amount from a live
    Jupiter mainnet quote), then on confirm the app rebuilds it and sends the ONE treasury-signed transaction to
    the wallet (`sign_and_send_transactions`). The app never rewrites the blockhash of a transaction that is
    already co-signed (it would void the treasury's signature). If the wallet only signs, the app puts the
    wallet's signature into the co-signed transaction before sending it (`mergeSignatures`, `lib/blockhash.ts`).
    Results link to Solscan with `?cluster=devnet`.
  - **My baskets** (`app/portfolio.tsx`): each basket bought (theme, date, coins and amounts, kept on the phone
    per wallet in `lib/purchases.ts`), its value now at mainnet prices, and the profit or loss in $ and %. Coins
    the phone has no record of (older buys) show as "Earlier coins". **Cash out** (`app/cashout/[id].tsx`) sells
    a basket back to demo USDC in ONE treasury-signed transaction at live Jupiter prices.
  - **Guardian** (`components/guardian.tsx`): My baskets re-checks every held coin and theme against the latest
    snapshot (`POST /demo/check`). A coin that now fails a safety check, or a theme now Fading, gets a warning
    card ("GRIFFAIN no longer passes: pool too small. Consider cashing out.") with a one-tap cash out. When the
    app opens or returns to the foreground, each new warning also raises one local notification
    (expo-notifications).
  - **Try it now / Try instantly** (Demo only): an in-app devnet keypair in secure storage
    (`expo-secure-store`, `lib/instant.ts`). The first-run screen creates it and funds it with 10 demo USDC in
    one tap. Its transactions are approved in the app's own bottom sheet (what you pay, what you get, Approve /
    Cancel), signed in the app (Ed25519, `@noble/curves`) and sent to devnet. The key is never created, loaded
    or used on mainnet (`instantAllowed`). "Connect wallet" (MWA) stays the standard way in.
- **Real**: everything below (Jupiter swaps on mainnet).

The wallet authorization is stored per chain, so switching modes doesn't forget the other one.

### Demo wallet

Phantom and Solflare decline unreviewed app identities, so the demo uses a Solana Mobile test wallet. Both
below sign as a partial signer (they keep the treasury's signature). If a wallet ever returns a transaction
without it, the app's sign-only fallback puts it back (`mergeSignatures`, `lib/blockhash.ts`).

**Recommended: Fake Wallet** (from `solana-mobile/mobile-wallet-adapter`, prebuilt, minSdk 24 / Android 7+):

1. Install
   https://github.com/solana-mobile/mobile-wallet-adapter/releases/download/%40solana-mobile%2Fwallet-standard-mobile%400.7.2/fakewallet-v1-release.apk
   (the `v1` build speaks MWA 2, which the app uses; `legacy` is MWA 1).
2. Open it and tap **Generate** under "Seed phrase" once. Without a seed it makes a new random account on
   every fresh connect, and you'd lose sight of your demo coins.
3. In Narrative Baskets (Demo mode): **Connect wallet** → Fake Wallet → **Authorize** (the cluster shows
   devnet).
4. **Get 10 demo USDC**, then buy a theme. In Fake Wallet: **Authorize** (signs), then **Send transaction to
   cluster**. Don't press "Simulate submitted": it reports success without sending anything.

No screen lock or SOL needed.

**Alternative: Mock MWA Wallet** (fork
[ayrus-creator/mock-mwa-wallet](https://github.com/ayrus-creator/mock-mwa-wallet), built by GitHub Actions:
https://github.com/ayrus-creator/mock-mwa-wallet/releases/latest/download/mock-mwa-wallet-debug.apk). The fork
fixes partial signing (upstream dropped every other signature) and runs on Android 6+. On Android 11+ with a
screen lock, tap **Authenticate** in the wallet before signing (valid 15 minutes). On older Android, or without a
lock, there's no authentication step and you approve each request in the wallet's sheet (upstream crashed on
Android 9-10: androidx.biometric rejects BIOMETRIC_STRONG | DEVICE_CREDENTIAL there). Each CI build has a
different debug key: uninstall the old one before updating.

## Screens

- **Home** (`app/index.tsx`): first run in Demo mode shows **Try it now (no wallet needed)** and **Connect your
  wallet**. Then: your balance ("Your money: 10 demo USDC + $4.98 in baskets (−0.4%)", opens My baskets), the
  buyable themes (trend Rising / Steady / Fading with "−2.1% vs Solana this week" and an ⓘ explanation, number
  of coins, riskometer, "Cost to cash out now"), and the **Watchlist** (tap a theme for every coin:
  `app/watchlist/[id].tsx`).
- **Basket factsheet** (`app/basket/[id].tsx`): each coin's weight, its plain-English check results and
  what cashing it out costs now. Also the basket's riskometer and when the snapshot was updated. "See why N
  coins were left out" opens `app/rejected/[id].tsx`: every rejected coin with its plain reasons.
- Errors are plain sentences everywhere (`lib/errors.ts`); the technical text sits behind "Show details".
  A sleeping server or a dropped connection is retried quietly for about five minutes ("Loading live market
  data…").
- **Wallet test** (`app/debug.tsx`, hidden: long-press the "Narrative Baskets" title on Home): sends one memo
  transaction (legacy, no lookup tables) through the same signing path, showing each `[MWA]` step with
  timings. Its switches, saved on the phone, also apply to buying: visible authorize (skip the stored
  token), skip `get_capabilities`, sign-only then RPC send, leave out `min_context_slot`, and simple swap
  routes (legacy transactions without lookup tables).
- **Buy** (`app/buy/[id].tsx`):
  1. Pick USDC or SOL and enter an amount ($1–$1,000).
  2. The server's `POST /swap/build` returns one unsigned transaction per coin. The app shows the summary:
     what you pay, the estimated tokens out with the 1% slippage floor, the price impact, fees and rent,
     and any coin that couldn't be prepared.
  3. On confirm, the app rebuilds the swaps first. The server compiles them all with one fresh
     `confirmed` blockhash, fetched after every leg is built, which gives the wallet the most time. If a
     coin's guaranteed minimum dropped by more than 1% (or the coins changed), the new preview is shown
     instead.
  4. **All** transactions go to the wallet in **one** Mobile Wallet Adapter session (raw native session,
     `lib/mwa-native.ts`):
     - `authorize` **with** the stored auth token (MWA 2 style, silent: no second connect prompt);
       only for an MWA 1 wallet that refuses it, legacy `reauthorize`; and only if those fail, a fresh
       `authorize` in the same session.
     - `sign_and_send_transactions`, in batches of the wallet's `max_transactions_per_request`, always with
       `options.min_context_slot` (the slot of the fresh blockhash). Phantom rejects the request internally
       without it, never shows the approval, and closes the session (MWA issue #1146); the app then gets a
       `CancellationException`, treated as a closed session. If the wallet can't or won't sign-and-send,
       the rest are signed with `sign_transactions` in the same session and sent through RPC by the app.
     - Right before each signing request, inside the session, the app writes a fresh `confirmed`
       blockhash into the unsigned transactions (`lib/blockhash.ts`). Mainnet runs ~213 ms slots (Dec 2026),
       so a blockhash lasts only 150 blocks, **about 31 s**; the server's blockhash would already be several
       seconds old. A batch the wallet already saw is never changed (a different blockhash would make a
       different transaction).
     - While the wallet checks the swaps, the app asks you to approve as soon as they show.
     - The native module gives each request **90 s** (fixed in the APK). If the wallet hasn't answered
       by then, the app does **not** ask again. It looks for the swaps on-chain by matching each
       transaction's message against the wallet's recent transactions, until the blockhash expires
       (`lastValidBlockHeight`). Anything not found by then is shown as not sent.

     Every step and error is logged to the Metro console as `[MWA] …`.
     **Per-coin mode** (for slower phones): one wallet approval per coin instead of one for the whole basket.
     Each coin is rebuilt (fresh quote and blockhash, `POST /swap/build` with `coinIds`) right before its own
     wallet request, with progress ("Buying 2 of 4: NOS…"). A coin whose minimum dropped more than 1%, that
     can't be built, or that you decline is marked ✗ and the next coin goes on; a wallet timeout stops the
     run. Turn it on with "Approve each coin separately (for slower phones)" on the preview. The app turns it
     on by itself (stored per device) after the wallet times out on a whole basket or a swap expires before
     landing. One approval for the whole basket stays the default.

  "Retry N missing coins" appears when a basket ended partial (not sent, or failed on-chain). It previews
  just those coins.

  5. The app polls `POST /swap/status` and shows each swap as confirmed, failed or not sent, with a
     Solscan link.

  Swaps use Jupiter's shared accounts (`shared_accounts_route_v2`, which `/swap/v2/build` picks itself), so
  multi-hop routes open no intermediate token accounts. The rent shown is only for the token account of
  each coin you don't hold yet (≈ 0.00204 SOL each), refundable when you close the account.

## Develop

A development build is required: Mobile Wallet Adapter is a native module, so Expo Go won't work. You
need an Android device with a wallet app installed. The phone talks to the online server, so you need
no local server and no `adb`.

```bash
npm install                      # includes @expo/ngrok for the ngrok tunnel
npx expo login                   # once; the Expo tunnel needs your account (same login as eas)
npx expo start --dev-client --tunnel
```

Open the development build on the phone and scan the QR code, or enter the URL shown.

- `--tunnel` uses Expo's tunnel. It needs you to be logged in to Expo.
- `--tunnel ngrok` uses ngrok instead. It doesn't need a login.

`EXPO_PUBLIC_API_URL` is read when Metro bundles, so in a `--dev-client` session the bundle uses your
local environment (or the Render default), not `eas.json`.

`npm test` runs the unit and screen tests, `npx tsc --noEmit` the typecheck, and `npm run lint` the linter.

## Build APKs with EAS

`eas.json` has two profiles, both producing an APK:

- `development`: a development client.
- `preview`: a standalone app.

Both set `EXPO_PUBLIC_API_URL=https://narrative-baskets.onrender.com`.

```bash
npm install -g eas-cli
eas login
eas init                                          # links the project, adds extra.eas.projectId to app.json
eas build --profile development --platform android
eas build --profile preview --platform android
```
