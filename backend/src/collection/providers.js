import { setTimeout as sleep } from "node:timers/promises";
import { providerCall } from "./queues.js";
import { record } from "./metrics.js";

// this guy handles requests, rate-limit retries and timing

export async function providerJson(
  provider,
  label,
  url,
  options = {},
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await providerCall(
      provider,
      label,
      async () => {
        const response = await fetch(url, {
          ...options,
          signal: AbortSignal.timeout(90000),
        });

        const retryable =
          response.status === 429 ||
          response.status >= 500;

        if (retryable && attempt < 2) {
          const header = response.headers.get("retry-after");
          const seconds = Number(header);

          let delay =
            header && Number.isFinite(seconds)
              ? seconds * 1000
              : Date.parse(header ?? "") - Date.now();

          if (!Number.isFinite(delay)) {
            delay = 2000 * 2 ** attempt;
          }

          await response.body?.cancel();

          return {
            retry: true,
            status: response.status,
            delay: Math.max(0, delay) + Math.random() * 500,
          };
        }

        if (!response.ok) {
          await response.body?.cancel();

          throw new Error(
            `${label}: HTTP ${response.status}`,
          );
        }

        return {
          retry: false,
          value: await response.json(),
        };
      },
    );

    if (!result.retry) {
      return result.value;
    }

    record({
      type: "provider_retry",
      provider,
      label,
      attempt: attempt + 1,
      status: result.status,
      delayMs: Math.round(result.delay),
    });

    await sleep(result.delay);
  }

  throw new Error(`${label}: retry limit reached`);
}

export async function firecrawl(endpoint, body) {
  const response = await providerJson(
    "firecrawl",
    `firecrawl.${endpoint}`,
    `https://api.firecrawl.dev/v2/${endpoint}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );

  if (!response.success) {
    throw new Error(`Firecrawl ${endpoint} failed`);
  }

  return response.data;
}