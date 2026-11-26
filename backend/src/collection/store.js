import postgres from "postgres";

export function createStore(databaseUrl, connection) {
  const sql = connection ?? postgres(databaseUrl, { max: 5 });

  return {
    async getCache(key) {
      const [row] = await sql`
        select payload
        from glialink.collection_cache
        where cache_key = ${key}
          and expires_at > now()
      `;

      return row?.payload ?? null;
    },

    async getStaleCache(key) {
      const [row] = await sql`
        select payload
        from glialink.collection_cache
        where cache_key = ${key}
      `;

      return row?.payload ?? null;
    },

    async setCache(key, kind, value, ttlMs) {
      await sql`
        insert into glialink.collection_cache (
          cache_key,
          kind,
          payload,
          expires_at
        )
        values (
          ${key},
          ${kind},
          ${sql.json(value)},
          ${new Date(Date.now() + ttlMs)}
        )
        on conflict (cache_key) do update
        set payload = excluded.payload,
            expires_at = excluded.expires_at,
            stored_at = now()
      `;
    },

    async previousCandidates(key, currentRun) {
      const rows = await sql`
        select distinct on (url) candidate
        from glialink.collection_candidates
        where researcher_key = ${key}
          and run_id <> ${currentRun}
        order by url, updated_at desc
      `;

      return rows.map((row) => row.candidate);
    },

    async claim(token) {
      const [run] = await sql`
        update glialink.profile_runs
        set status = 'running',
            lease_token = ${token},
            lease_until = now() + interval '10 minutes',
            attempts = attempts + 1,
            finished_at = null,
            error = null
        where id = (
          select id
          from glialink.profile_runs
          where status = 'queued'
             or (
               status = 'running'
               and lease_until < now()
             )
          order by created_at
          for update skip locked
          limit 1
        )
        returning id, seed, lease_token
      `;

      return run;
    },

    async renew(run) {
      const rows = await sql`
        update glialink.profile_runs
        set lease_until = now() + interval '10 minutes'
        where id = ${run.id}
          and lease_token = ${run.lease_token}
          and status = 'running'
        returning id
      `;

      return rows.length > 0;
    },

    async fail(run) {
      await sql`
        update glialink.profile_runs
        set status = 'failed',
            error = 'Collection failed. Partial evidence is retained.',
            progress = jsonb_set(
              progress,
              '{stage}',
              '"failed"'::jsonb
            ),
            finished_at = now(),
            lease_token = null,
            lease_until = null
        where id = ${run.id}
          and lease_token = ${run.lease_token}
          and status = 'running'
      `;
    },

    async save(
      run,
      snapshot,
      candidates = [],
      sources = [],
      terminal = null,
    ) {
      await sql.begin(async (tx) => {
        const [owned] = await tx`
          select id
          from glialink.profile_runs
          where id = ${run.id}
            and lease_token = ${run.lease_token}
            and status = 'running'
          for update
        `;

        if (!owned) {
          throw new Error("Collection lease lost");
        }

        for (const item of candidates) {
          await tx`
            insert into glialink.collection_candidates (
              run_id,
              url,
              researcher_key,
              candidate,
              status
            )
            values (
              ${run.id},
              ${item.url},
              ${snapshot.researcherKey},
              ${tx.json(item)},
              ${item.status ?? "pending"}
            )
            on conflict (run_id, url) do update
            set candidate = excluded.candidate,
                status = excluded.status,
                updated_at = now()
          `;
        }

        for (const source of sources) {
          await tx`
            insert into glialink.profile_sources (
              run_id,
              url,
              origin,
              content
            )
            values (
              ${run.id},
              ${source.url},
              ${source.origin},
              ${tx.json(source)}
            )
            on conflict (run_id, url) do update
            set content = excluded.content
          `;
        }

        await tx`
          update glialink.profile_runs
          set profile = ${tx.json(snapshot.profile)},
              progress = ${tx.json(snapshot.progress)},
              status = ${terminal ?? "running"},
              error = ${snapshot.error ?? null},
              finished_at = ${terminal ? new Date() : null},
              lease_token = ${
                terminal ? null : run.lease_token
              },
              lease_until = case
                when ${Boolean(terminal)} then null
                else lease_until
              end
          where id = ${run.id}
        `;
      });
    },

    close: () => sql.end({ timeout: 5 }),
  };
}