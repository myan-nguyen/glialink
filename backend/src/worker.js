import { randomUUID } from "node:crypto";
import {
  setTimeout as sleep,
} from "node:timers/promises";
import { config } from "./collection/config.js";
import { createStore } from "./collection/store.js";
import {
  createSharedCache,
} from "./collection/cache.js";
import { collect } from "./collection/pipeline.js";
import { withMetrics } from "./collection/metrics.js";

for (const name of [
  "DATABASE_URL",
  "OPENALEX_API_KEY",
  "FIRECRAWL_API_KEY",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_MODEL",
]) {
  if (!process.env[name]) {
    throw new Error(`Missing ${name}`);
  }
}

const store = createStore(
  process.env.DATABASE_URL,
);

const cached = createSharedCache(store);

let stopping = false;

process.on("SIGINT", () => {
  stopping = true;
});

process.on("SIGTERM", () => {
  stopping = true;
});

function logError(label, error) {
  console.error(label, {
    name: error?.name,
    code: error?.code,
    message: error?.message ?? String(error),
    detail: error?.detail,
    hint: error?.hint,
    causeCode: error?.cause?.code,
    causeMessage: error?.cause?.message,
  });
}

async function processRun(run) {
  let renewing = false;

  const heartbeat = setInterval(async () => {
    if (renewing) return;

    renewing = true;

    try {
      await store.renew(run);
    } catch (error) {
      logError(`${run.id}: heartbeat failed`, error);
    } finally {
      renewing = false;
    }
  }, 60000);

  try {
    await withMetrics(
      run.id,
      () => collect(run, store, cached),
    );
  } catch (error) {
    logError(`${run.id}: collection failed`, error);

    try {
      await store.fail(run);
    } catch (failureError) {
      logError(
        `${run.id}: could not mark run as failed`,
        failureError,
      );

      throw failureError;
    }
  } finally {
    clearInterval(heartbeat);
  }
}

async function slot(index) {
  while (!stopping) {
    let operation = "claiming a researcher run";

    try {
      const run = await store.claim(randomUUID());

      if (!run) {
        await sleep(1000);
        continue;
      }

      console.log(
        `Researcher slot ${index}: ${run.id}`,
      );

      operation = `processing run ${run.id}`;

      await processRun(run);
    } catch (error) {
      logError(
        `Researcher slot ${index}: failed while ${operation}; retrying`,
        error,
      );

      await sleep(5000);
    }
  }
}

console.log(
  `Starting ${config.researchers} researcher slots. Provider limits are configured separately.`,
);

try {
  await Promise.all(
    Array.from(
      { length: config.researchers },
      (_, index) => slot(index + 1),
    ),
  );
} finally {
  await store.close();
}