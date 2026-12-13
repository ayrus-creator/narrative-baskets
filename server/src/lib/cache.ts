import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Entry {
  expiresAt: number;
  value: unknown;
}

/**
 * Two-tier TTL cache: memory first, then JSON files on disk so CLI runs reuse
 * responses. Concurrent requests for the same key share one in-flight promise.
 */
export class TtlCache {
  private mem = new Map<string, Entry>();
  private inflight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly dir: string | null,
    private readonly now: () => number = Date.now,
  ) {
    if (dir) mkdirSync(dir, { recursive: true });
  }

  private file(key: string): string | null {
    if (!this.dir) return null;
    return join(this.dir, createHash("sha1").update(key).digest("hex") + ".json");
  }

  get<T>(key: string): T | undefined {
    const hit = this.mem.get(key);
    if (hit) {
      if (hit.expiresAt > this.now()) return hit.value as T;
      this.mem.delete(key);
    }
    const f = this.file(key);
    if (!f) return undefined;
    try {
      const entry = JSON.parse(readFileSync(f, "utf8")) as Entry;
      if (entry.expiresAt > this.now()) {
        this.mem.set(key, entry);
        return entry.value as T;
      }
    } catch {
      /* missing or unreadable: treat as a miss */
    }
    return undefined;
  }

  set(key: string, value: unknown, ttlSec: number): void {
    const entry: Entry = { expiresAt: this.now() + ttlSec * 1000, value };
    this.mem.set(key, entry);
    const f = this.file(key);
    if (f) {
      try {
        writeFileSync(f, JSON.stringify(entry));
      } catch {
        /* disk cache is best-effort */
      }
    }
  }

  async wrap<T>(key: string, ttlSec: number, load: () => Promise<T>): Promise<T> {
    const hit = this.get<T>(key);
    if (hit !== undefined) return hit;
    const pending = this.inflight.get(key);
    if (pending) return pending as Promise<T>;
    const p = load()
      .then((v) => {
        this.set(key, v, ttlSec);
        return v;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }
}
