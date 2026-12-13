import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Parse a dotenv-style file into a map. Lines like `KEY=value`, `export KEY="value"`, `# comment`. */
export function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2]!.trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    out[m[1]!] = value;
  }
  return out;
}

/** The CoinGecko key comes from the process env, else ~/.env. It is never logged. */
export function getCoinGeckoApiKey(): string {
  if (process.env.COINGECKO_API_KEY) return process.env.COINGECKO_API_KEY;
  const path = process.env.NARRATIVE_BASKETS_ENV_FILE ?? join(homedir(), ".env");
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new Error(`COINGECKO_API_KEY not set and ${path} could not be read`);
  }
  const key = parseDotenv(text).COINGECKO_API_KEY;
  if (!key) throw new Error(`COINGECKO_API_KEY missing from ${path}`);
  return key;
}
