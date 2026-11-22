import PQueue from "p-queue";

function positiveInteger(name, fallback) {
  const value = Number(process.env[name] ?? fallback);

  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }

  return value;
}

const queues = {
  firecrawl: new PQueue({
    concurrency: positiveInteger("FIRECRAWL_CONCURRENCY", 2),
    intervalCap: positiveInteger("FIRECRAWL_REQUESTS_PER_MINUTE", 10),
    interval: 60000,
    strict: true,
  }),

  anthropic: new PQueue({
    concurrency: positiveInteger("ANTHROPIC_CONCURRENCY", 2),
    intervalCap: positiveInteger("ANTHROPIC_REQUESTS_PER_MINUTE", 10),
    interval: 60000,
    strict: true,
  }),
};

export function withProviderLimit(provider, operation) {
  const queue = queues[provider];

  if (!queue) {
    throw new Error(`Unknown provider: ${provider}`);
  }

  return queue.add(operation);
}