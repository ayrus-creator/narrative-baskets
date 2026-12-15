import { config } from "../config.js";

/**
 * How long a theme's run usually lasts, from its size and past swings: a rough guide shown as a small chip, never
 * in the body's look (that is heat alone) and never a promise.
 *   giant  "Big theme · usually months": a large, calmer, non-meme category
 *   flash  "Fast hype · often days":     small, very volatile, or a small-to-mid meme category
 *   wave   "Mid wave · usually weeks":   everything between
 */
export type StayingKind = "giant" | "wave" | "flash";

export interface StayingPower {
  kind: StayingKind;
  label: string;
  /** What it was based on, in numbers. */
  basis: { categoryMarketCapUsd: number | null; volatility30d: number | null; meme: boolean };
}

export const STAYING_LABEL: Record<StayingKind, string> = {
  giant: "Big theme · usually months",
  wave: "Mid wave · usually weeks",
  flash: "Fast hype · often days",
};

export const STAYING_NOTE = "Based on size and past swings, not a promise.";

/** Meme-style categories, by id or name. */
const MEME = /meme|dog|cat-|cats|frog|pepe|elon|pump-?fun|bonk|parody|political|celebrity|degen/i;
export const isMemeCategory = (id: string, name: string) => MEME.test(id) || MEME.test(name);

export function stayingPower(input: {
  id: string;
  name: string;
  categoryMarketCapUsd: number | null;
  volatility30d: number | null;
}): StayingPower {
  const S = config.stayingPower;
  const mcap = input.categoryMarketCapUsd;
  const vol = input.volatility30d;
  const meme = isMemeCategory(input.id, input.name);
  let kind: StayingKind = "wave";
  if ((mcap != null && mcap < S.flashBelowMcapUsd) || (vol != null && vol >= S.flashFromVol) || (meme && (mcap == null || mcap < S.memeGiantFromMcapUsd)))
    kind = "flash";
  else if (mcap != null && mcap >= S.giantFromMcapUsd && !meme && (vol == null || vol < S.giantBelowVol)) kind = "giant";
  return { kind, label: STAYING_LABEL[kind], basis: { categoryMarketCapUsd: mcap, volatility30d: vol, meme } };
}
