import PQueue from "p-queue";
import { config, integer } from "./config.js";
import { now, record } from "./metrics.js";

// establish two queues, one for retrieval, one for extraction

export const retrievalQueue = new PQueue({
  concurrency: config.retrieval,
});

export const extractionQueue = new PQueue({
  concurrency: config.extraction,
});

const providers = {};

// note that provider limits are shared btwn queues

for (const [name, defaultConcurrency, defaultRpm] of [
  ["firecrawl", 2, 10],
  ["anthropic", 2, 10],
  ["openalex", 2, 60],
]) {
  const prefix = name.toUpperCase();

  providers[name] = new PQueue({
    concurrency: integer(
      `${prefix}_CONCURRENCY`,
      defaultConcurrency,
      100,
    ),
    intervalCap: integer(
      `${prefix}_REQUESTS_PER_MINUTE`,
      defaultRpm,
    ),
    interval: 60000,
    strict: true,
  });
}

export function providerCall(provider, label, operation) {
  const queue = providers[provider];

  if (!queue) {
    throw new Error("Unknown provider");
  }

  const queued = now();

  return queue.add(async () => {
    const started = now();
    let succeeded = false;

    try {
      const result = await operation();
      succeeded = !result?.retry;
      return result;
    } finally {
      record({
        type: "provider",
        provider,
        label,
        succeeded,
        queueWaitMs: Math.round(started - queued),
        requestMs: Math.round(now() - started),
      });
    }
  });
}