# Narrative Baskets: Android app

Expo app, created from the official Solana Mobile template `expo-kit-minimal`
(`npx solana-mobile@latest create app --template expo-kit-minimal`, then its own `npm run reset-project`).
The wallet connects through Mobile Wallet Adapter, using the template's Seeker Connect provider
(`components/seeker-wallet-provider.tsx`). Android only, **mainnet**.

The app holds **no API keys**. It only talks to the basket engine in `../server`, live at
https://narrative-baskets.onrender.com. That is the default URL, and both EAS profiles set it.
`EXPO_PUBLIC_API_URL` overrides it, e.g. `http://localhost:8787` in `.env.local`.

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
