import { createHash } from "node:crypto";
import { now, record } from "./metrics.js";

function stable(value) {
  if (Array.isArray(value)) {
    return value.map(stable);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, stable(value[key])]),
    );
  }

  return value;
}

export function hash(value) {
  return createHash("sha256")
    .update(JSON.stringify(stable(value)))
    .digest("hex");
}

export function identityKey(seed) {
  return hash({
    name: seed.full_name.trim().toLowerCase(),
    institution: seed.institution.trim().toLowerCase(),
    department: seed.department || "",
    orcid: seed.orcid || "",
  });
}

export function createSharedCache(store) {
  const pending = new Map();

  return async function cached(
    kind,
    input,
    ttlMs,
    operation,
    shouldCache = () => true,
  ) {
    const key = hash({ kind, input });

    if (pending.has(key)) {
      const start = now();
      const value = await pending.get(key);

      record({
        type: "request_shared",
        kind,
        waitMs: Math.round(now() - start),
      });

      return structuredClone(value); // ret value cloned for each caller so that researchers can't overwrite each other's records
    }

    const task = (async () => {
      const existing = await store.getCache(key);

      if (existing !== null) {
        record({
          type: "cache_hit",
          kind,
        });

        return existing;
      }

      record({
        type: "cache_miss",
        kind,
      });

      const stale = await store.getStaleCache?.(key);
      const value = await operation(stale ?? null);

      if (shouldCache(value)) {
        await store.setCache(key, kind, value, ttlMs);
      } else {
        record({
          type: "cache_skipped",
          kind,
          reason: "Evidence validation failed",
        });
      }

      return value;
    })();

    pending.set(key, task);

    try {
      return structuredClone(await task);
    } finally {
      if (pending.get(key) === task) {
        pending.delete(key);
      }
    }
  };
}