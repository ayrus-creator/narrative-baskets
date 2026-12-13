# Narrative Baskets: Android app

Expo app, created from the official Solana Mobile template `expo-kit-minimal`
(`npx solana-mobile@latest create app --template expo-kit-minimal`, then its own `npm run reset-project`).
The wallet connects through Mobile Wallet Adapter, using the template's Seeker Connect provider
(`components/seeker-wallet-provider.tsx`). Android only, **mainnet**.

The app holds **no API keys**. It only talks to the basket engine in `../server`, which it finds at
`EXPO_PUBLIC_API_URL` (default `http://localhost:8787`).

## Screens

- **Home** (`app/index.tsx`): the buyable themes (heat, number of coins, riskometer, sell-all cost),
  then the **Watchlist**: themes where only 2–3 coins pass every check, with the reasons the others fail.
- **Basket factsheet** (`app/basket/[id].tsx`): each coin's weight, its plain-English check results and
  its selling cost now. Also the basket's exit cost and riskometer, a collapsible list of rejected coins
  with their reasons, and when the snapshot was updated.
- **Buy** (`app/buy/[id].tsx`):
  1. Pick USDC or SOL and enter an amount ($1–$1,000).
  2. The server's `POST /swap/build` returns one unsigned transaction per coin. The app shows the summary:
     what you pay, the estimated tokens out with the 1% slippage floor, the price impact, fees and rent,
     and any coin that couldn't be prepared.
  3. On confirm, **all** transactions go to the wallet in **one** Mobile Wallet Adapter
     `signAndSendTransactions` request.
  4. The app polls `POST /swap/status` and shows each swap as confirmed, failed or not sent, with a
     Solscan link.

  A quote older than 40 s is rebuilt before signing (transactions expire about 60–90 s after they're
  built). If the wallet's `maxTransactionsPerRequest` is lower than the number of swaps, the app stops
  and tells you.

## Develop

A development build is required: Mobile Wallet Adapter is a native module, so Expo Go won't work. You
need an Android device or emulator with a wallet app installed.

```bash
npm install
# server running locally on :8787 (cd ../server && npm start); let the phone reach it:
adb reverse tcp:8787 tcp:8787
npm run android            # builds and installs the dev client locally (needs the Android SDK)
```

`npm test` runs the unit and screen tests, `npx tsc --noEmit` the typecheck, and `npm run lint` the linter.

## Build APKs with EAS

`eas.json` has two profiles, both producing an APK:

- `development`: a development client, with `EXPO_PUBLIC_API_URL=http://localhost:8787`.
- `preview`: a standalone app, with `EXPO_PUBLIC_API_URL` set to the Render URL. Edit `eas.json` if your
  Render URL differs.

Android blocks plain `http://` in release builds, so the preview build needs the `https` server URL.

```bash
npm install -g eas-cli
eas login
eas init                                          # links the project, adds extra.eas.projectId to app.json
eas build --profile development --platform android
eas build --profile preview --platform android
```
