/**
 * Theme news: the latest headlines about a theme's coins (CoinGecko GET /news?coin_id=, paid plans), merged
 * and de-duplicated, plus how many distinct stories ran this week. Supporting buzz only: it never feeds the
 * heat score.
 */

/** One item of CoinGecko GET /news. */
export interface CgNewsItem {
  title: string;
  url: string;
  image?: string | null;
  author?: string | null;
  posted_at: string;
  type?: string;
  source_name?: string | null;
  related_coin_ids?: string[];
}

export interface NewsSource {
  /** The latest news (not guides) mentioning one coin, newest first. */
  coinNews(coinId: string): Promise<CgNewsItem[]>;
}

export interface NewsItem {
  title: string;
  url: string;
  source: string;
  postedAt: string;
  image: string | null;
  /** Which of the theme's coins it's about. */
  coinIds: string[];
}

export interface ThemeNews {
  categoryId: string;
  /** Distinct stories about the theme's coins in the last 7 days (of the latest CoinGecko lists per coin). */
  weekCount: number;
  /** Newest first, at most `limit`. */
  items: NewsItem[];
  /** False when no coin's news could be loaded (e.g. the API key's plan has no /news). */
  available: boolean;
}

const WEEK_MS = 7 * 86_400_000;
/** Only links a phone may open in the browser. */
const isHttp = (u: string) => /^https?:\/\//i.test(u);

/** Merge each coin's news into one list for the theme. */
export function mergeNews(categoryId: string, perCoin: { coinId: string; items: CgNewsItem[] }[], now: number, limit = 8): ThemeNews {
  const byUrl = new Map<string, NewsItem>();
  for (const { coinId, items } of perCoin) {
    for (const n of items) {
      const t = Date.parse(n.posted_at);
      if (!n.title?.trim() || !n.url || !isHttp(n.url) || !Number.isFinite(t) || t > now + 3_600_000) continue;
      const key = n.url.replace(/[?#].*$/, "").replace(/\/$/, "").toLowerCase();
      const had = byUrl.get(key);
      if (had) {
        if (!had.coinIds.includes(coinId)) had.coinIds.push(coinId);
        continue;
      }
      byUrl.set(key, {
        title: n.title.trim(),
        url: n.url,
        source: n.source_name?.trim() || new URL(n.url).hostname.replace(/^www\./, ""),
        postedAt: new Date(t).toISOString(),
        image: n.image && isHttp(n.image) ? n.image : null,
        coinIds: [coinId],
      });
    }
  }
  const all = [...byUrl.values()].sort((a, b) => b.postedAt.localeCompare(a.postedAt));
  return {
    categoryId,
    weekCount: all.filter((n) => now - Date.parse(n.postedAt) <= WEEK_MS).length,
    items: all.slice(0, limit),
    available: true,
  };
}

export class NewsService {
  constructor(
    private readonly src: NewsSource,
    private readonly now: () => number = Date.now,
  ) {}

  /** News for a theme's coins (the source caches each coin's list). */
  async theme(categoryId: string, coinIds: string[], limit = 8): Promise<ThemeNews> {
    const ids = [...new Set(coinIds)].slice(0, 10);
    const settled = await Promise.allSettled(ids.map(async (coinId) => ({ coinId, items: await this.src.coinNews(coinId) })));
    const ok = settled.flatMap((r) => (r.status === "fulfilled" && Array.isArray(r.value.items) ? [r.value] : []));
    if (ids.length > 0 && ok.length === 0) return { categoryId, weekCount: 0, items: [], available: false };
    return mergeNews(categoryId, ok, this.now(), limit);
  }
}
