import { AsyncLocalStorage } from "node:async_hooks";
import { performance } from "node:perf_hooks";

const storage = new AsyncLocalStorage();

export const now = () => performance.now();

export function withMetrics(runId, operation) {
  return storage.run(
    {
      runId,
      start: now(),
      events: [],
    },
    operation,
  );
}

export function record(event) {
  const context = storage.getStore();

  if (!context) return;

  const entry = {
    ...event,
    at: new Date().toISOString(),
  };

  context.events.push(entry);

  console.log(
    JSON.stringify({
      runId: context.runId,
      ...entry,
    }),
  );
}

export function metrics() {
  const context = storage.getStore();

  if (!context) return null;

  return {
    elapsedMs: Math.round(now() - context.start),
    events: [...context.events],
  };
}