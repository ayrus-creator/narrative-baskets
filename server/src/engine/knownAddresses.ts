/**
 * Solana owner addresses that should not count as "holders" for concentration:
 * burn sinks, AMM vault authorities, and centralized-exchange wallets.
 * Top-holder labels from CoinGecko are mostly null or generic ("Wallet 3"), so
 * matching by address is the reliable path. Extend as needed; a token's own
 * pool addresses (from /pools) are excluded too, which covers Orca Whirlpool
 * and Meteora DLMM vaults (owned by the pool account itself).
 */
export const BURN_ADDRESSES = new Set([
  "1nc1nerator11111111111111111111111111111111",
  "11111111111111111111111111111111",
]);

export const AMM_AUTHORITIES = new Set([
  "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", // Raydium AMM v4 authority
  "GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL", // Raydium CPMM authority
]);

export const EXCHANGE_WALLETS = new Set([
  "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", // Binance
  "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", // Binance
  "2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S", // Binance
  "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS", // Coinbase
  "GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE", // Coinbase
  "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm", // Coinbase
  "5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD", // OKX
  "9un5wqE3q4oCjyrDkwsdD48KteCJitQX5978Vh7KKxHo", // OKX
  "AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2", // Bybit
  "FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5", // Kraken
  "ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ", // MEXC
  "u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w", // Gate
]);

/** Labels that clearly mark a non-holder (used when CoinGecko does label an address). */
export const NON_HOLDER_LABEL =
  /\b(pool|amm|lp|vault|liquidity|raydium|orca|meteora|pump\.?fun|jupiter|binance|coinbase|okx|bybit|kraken|kucoin|gate|mexc|bitget|htx|huobi|crypto\.com|exchange|burn|incinerator|dead)\b/i;

export function excludedHolderReason(address: string, label: string | null, poolAddresses: Set<string>): string | null {
  if (BURN_ADDRESSES.has(address)) return "burn";
  if (poolAddresses.has(address)) return "pool";
  if (AMM_AUTHORITIES.has(address)) return "amm";
  if (EXCHANGE_WALLETS.has(address)) return "exchange";
  if (label && NON_HOLDER_LABEL.test(label)) return `label:${label}`;
  return null;
}
