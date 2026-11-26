"use server";

import postgres from "postgres";
import { z } from "zod";
import { requireAdmin } from "./session";

const text = z.string().trim().max(2000);

const inputSchema = z.object({
  uploadId: z.string().uuid(),

  rows: z.array(
    z.object({
      id: z.number().int().positive(),

      researcher: z.object({
        full_name: text.min(1),
        institution: text.min(1),
        department: text,

        email: z.union([
          z.literal(""),
          z.string().email(),
        ]),

        orcid: text,

        custom_source_url: z.union([
          z.literal(""),
          z.string().url().regex(/^https?:\/\//i),
        ]),

        research_goal: text,
      }),
    }),
  ).min(1).max(100),
});

export type Claim = {
  field: string;
  value: string;
  quote: string;
  temporalStatus: string;
};

export type Profile = {
  publications?: {
    identity?: string;
    reason?: string;
    worksRead?: number;
    worksAvailable?: number;

    works?: {
      id: string;
      title: string;
      year?: number;
      sourceUrl: string;
    }[];
  };

  webEvidence?: {
    url: string;
    title?: string;
    identity: string;
    identityReason?: string;
    claims: Claim[];
    candidateClaims?: Claim[];

    extractionCoverage?: {
      totalCharacters?: number;
      sectionsTotal?: number;
      sectionsRead?: number;
      failedSections?: unknown[];
    };
  }[];

  warnings?: string[];

  collection?: {
    phase?: string;
    candidatesRemaining?: number;
    sectionsFailed?: number;
    incomplete?: boolean;
  };

  timings?: {
    elapsedMs: number;

    events: {
      type: string;
      provider?: string;
      label?: string;
      queueWaitMs?: number;
      requestMs?: number;
      kind?: string;
    }[];
  };
};

export type RunSummary = {
  id: string;
  name: string;
  institution: string;

  status:
    | "queued"
    | "running"
    | "ready"
    | "review"
    | "failed";

  error: string | null;

  progress: {
    stage?: string;
    candidatesFound?: number;
    pagesSelected?: number;
    pagesFetched?: number;
    pagesCompleted?: number;
    sectionsRead?: number;
    sectionsFailed?: number;
  };
};

export type RunDetail = RunSummary & {
  profile: Profile | null;
};

let db: ReturnType<typeof postgres> | undefined;

function database() {
  if (!process.env.DATABASE_URL) {
    throw new Error("Missing server DATABASE_URL");
  }

  db ??= postgres(
    process.env.DATABASE_URL,
    { max: 2 },
  );

  return db;
}

export async function queueProfileRuns(input: unknown) {
  await requireAdmin();

  const parsed = inputSchema.parse(input);
  const sql = database();

  return sql.begin(async (tx) => {
    let added = 0;

    for (const row of parsed.rows) {
      const inserted = await tx`
        insert into glialink.profile_runs (
          request_key,
          seed
        )
        values (
          ${`${parsed.uploadId}:${row.id}`},
          ${tx.json(row.researcher)}
        )
        on conflict (request_key) do nothing
        returning id
      `;

      added += inserted.length;
    }

    return {
      added,
      existing: parsed.rows.length - added,
    };
  });
}

export async function getCollection(
  uploadId: string,
  selectedId?: string,
) {
  await requireAdmin();

  const id = z.string().uuid().parse(uploadId);

  if (selectedId) {
    z.string().uuid().parse(selectedId);
  }

  const sql = database();

  const rows = await sql<RunSummary[]>`
    select
      id,
      seed ->> 'full_name' as name,
      seed ->> 'institution' as institution,
      status,
      error,
      progress
    from glialink.profile_runs
    where split_part(request_key, ':', 1) = ${id}
    order by created_at, request_key
  `;

  const chosen =
    rows.find((row) => row.id === selectedId) ??
    rows[0];

  if (!chosen) {
    return {
      runs: [],
      selected: null,
    };
  }

  const [detail] = await sql<{
    profile: Profile | null;
  }[]>`
    select
      profile
        #- '{publications,rawWorks}'
        #- '{publications,rawAuthor}'
        as profile
    from glialink.profile_runs
    where id = ${chosen.id}
      and split_part(request_key, ':', 1) = ${id}
  `;

  return {
    runs: rows.map((row) => ({ ...row })),

    selected: {
      ...chosen,
      profile: detail?.profile ?? null,
    } as RunDetail,
  };
}