const DAY_MS = 86_400_000;

/** Collapse [ms, value] points to one value per UTC day (the last one seen that day). */
export function dailySeries(points: [number, number][]): number[] {
  const byDay = new Map<number, number>();
  for (const [ts, v] of points) {
    if (Number.isFinite(v) && v > 0) byDay.set(Math.floor(ts / DAY_MS), v);
  }
  return [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
}

export function logReturns(closes: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < closes.length; i++) out.push(Math.log(closes[i]! / closes[i - 1]!));
  return out;
}

export function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

export function stdev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

/** Annualized volatility of daily log returns (crypto trades 365 days). */
export function annualizedVol(dailyReturns: number[]): number {
  return stdev(dailyReturns) * Math.sqrt(365);
}

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
