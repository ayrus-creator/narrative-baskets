export interface RingCoin {
  symbol: string
  image: string
  /** A rough market cap, only to size the ring's coins against each other (bigger cap, bigger coin). */
  marketCapUsd: number
}

/** The default ring: Solana's best known coins plus BTC, ETH and USDC (CoinGecko logos). */
export const RING_COINS: RingCoin[] = [
  {
    symbol: 'SOL',
    image: 'https://coin-images.coingecko.com/coins/images/4128/large/solana.png?1718769756',
    marketCapUsd: 8e10,
  },
  {
    symbol: 'BTC',
    image: 'https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png?1696501400',
    marketCapUsd: 1e12,
  },
  {
    symbol: 'JUP',
    image: 'https://coin-images.coingecko.com/coins/images/34188/large/jup.png?1704266489',
    marketCapUsd: 2e9,
  },
  {
    symbol: 'ETH',
    image: 'https://coin-images.coingecko.com/coins/images/279/large/ethereum.png?1696501628',
    marketCapUsd: 4e11,
  },
  {
    symbol: 'BONK',
    image: 'https://coin-images.coingecko.com/coins/images/28600/large/bonk.jpg?1696527587',
    marketCapUsd: 2e9,
  },
  {
    symbol: 'USDC',
    image: 'https://coin-images.coingecko.com/coins/images/6319/large/USDC.png?1769615602',
    marketCapUsd: 7e10,
  },
  {
    symbol: 'WIF',
    image: 'https://coin-images.coingecko.com/coins/images/33566/large/dogwifhat.jpg?1702499428',
    marketCapUsd: 1e9,
  },
  {
    symbol: 'RENDER',
    image: 'https://coin-images.coingecko.com/coins/images/11636/large/rndr.png?1696511529',
    marketCapUsd: 2e9,
  },
  {
    symbol: 'PYTH',
    image: 'https://coin-images.coingecko.com/coins/images/31924/large/pyth.png?1701245725',
    marketCapUsd: 8e8,
  },
  {
    symbol: 'JTO',
    image: 'https://coin-images.coingecko.com/coins/images/33228/large/jto.png?1701137022',
    marketCapUsd: 5e8,
  },
]

const BY_SYMBOL = new Map(RING_COINS.map((c) => [c.symbol, c.image]))

/** A CoinGecko logo for a well-known symbol (SOL, USDC…), when the caller has none. */
export const knownLogo = (symbol: string): string | null =>
  BY_SYMBOL.get(symbol.replace(/^\$/, '').toUpperCase()) ?? null
