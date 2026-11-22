import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import postgres from "postgres";
import { collectProfile } from "./collect.js";

for (const key of [
  "DATABASE_URL",
  "OPENALEX_API_KEY",
  "FIRECRAWL_API_KEY",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_MODEL",
]) {
  if (!process.env[key]) {
    throw new Error(`Missing ${key}`);
  }
}

const sql = postgres(process.env.DATABASE_URL, { max: 3 });

async function claimRun() {
  const token = randomUUID();

  const [run] = await sql`
    update glialink.profile_runs
    set status = 'running',
        lease_token = ${token},
        lease_until = now() + interval '10 minutes',
        attempts = attempts + 1
    where id = (
      select id
      from glialink.profile_runs
      where status = 'queued'
         or (status = 'running' and lease_until < now())
      order by created_at
      for update skip locked
      limit 1
    )
    returning id, seed, lease_token
  `;

  return run;
}

async function renewLease(run) {
  await sql`
    update glialink.profile_runs
    set lease_until = now() + interval '10 minutes'
    where id = ${run.id}
      and lease_token = ${run.lease_token}
      and status = 'running'
  `;
}

async function finishRun(run, result) {
  await sql.begin(async (tx) => {
    const [owned] = await tx`
      select id
      from glialink.profile_runs
      where id = ${run.id}
        and lease_token = ${run.lease_token}
        and status = 'running'
      for update
    `;

    if (!owned) return;

    for (const source of result.sources) {
      await tx`
        insert into glialink.profile_sources (
          run_id, url, origin, content
        )
        values (
          ${run.id},
          ${source.url},
          ${source.origin},
          ${tx.json(source.content)}
        )
        on conflict (run_id, url) do update
        set content = excluded.content,
            retrieved_at = now()
      `;
    }

    await tx`
      update glialink.profile_runs
      set status = ${result.status},
          profile = ${tx.json(result.profile)},
          finished_at = now(),
          lease_until = null,
          lease_token = null,
          error = null
      where id = ${run.id}
    `;
  });
}

async function processRun(run) {
  let renewing = false;

  const heartbeat = setInterval(async () => {
    if (renewing) return;
    renewing = true;

    try {
      await renewLease(run);
    } catch {
      console.error(`${run.id}: lease renewal failed`);
    } finally {
      renewing = false;
    }
  }, 60000);

  try {
    const result = await collectProfile(run.seed);
    await finishRun(run, result);
    console.log(`${run.id}: collection completed`);
  } catch {
    console.error(`${run.id}: collection failed`);

    await sql`
      update glialink.profile_runs
      set status = 'failed',
          error = 'Collection failed. Check worker logs and configuration.',
          finished_at = now(),
          lease_until = null,
          lease_token = null
      where id = ${run.id} and lease_token = ${run.lease_token}
    `;
  } finally {
    clearInterval(heartbeat);
  }
}

console.log("Glialink profile worker is listening.");

const concurrency = Number(process.env.PROFILE_CONCURRENCY ?? 4);

if (
  !Number.isInteger(concurrency) ||
  concurrency < 1 ||
  concurrency > 20
) {
  throw new Error("PROFILE_CONCURRENCY must be between 1 and 20");
}

async function runWorkerSlot(slot) {
  console.log(`Researcher slot ${slot} started.`);

  while (true) {
    try {
      const run = await claimRun();

      if (run) {
        console.log(`Slot ${slot} processing ${run.id}`);
        await processRun(run);
      } else {
        await sleep(2000);
      }
    } catch {
      console.error(`Slot ${slot}: operation failed. Retrying.`);
      await sleep(5000);
    }
  }
}

console.log(`Starting ${concurrency} concurrent researcher slots.`);

await Promise.all(
  Array.from(
    { length: concurrency },
    (_, index) => runWorkerSlot(index + 1),
  ),
);