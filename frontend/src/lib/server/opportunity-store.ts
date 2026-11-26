import "server-only";

import postgres from "postgres";
import type { OpportunityData } from "../../lib/opportunity-csv";

let connection: ReturnType<typeof postgres> | undefined;

export function opportunityDatabase() {
  if (!process.env.DATABASE_URL) {
    throw new Error("Missing server DATABASE_URL");
  }

  connection ??= postgres(process.env.DATABASE_URL, {
    max: 2,
  });

  return connection;
}

export type ImportItem = {
  opportunity_id: string;
  record_number: number;
  data: OpportunityData;
};

export async function storeOpportunityImport(
  sql: ReturnType<typeof postgres>,
  input: {
    id: string;
    filename: string;
    fingerprint: string;
    items: ImportItem[];
  },
) {
  return sql.begin(async (tx) => {
    const inserted = await tx`
      insert into glialink.opportunity_imports (
        id,
        filename,
        fingerprint,
        row_count
      )
      values (
        ${input.id},
        ${input.filename},
        ${input.fingerprint},
        ${input.items.length}
      )
      on conflict (id) do nothing
      returning id
    `;

    if (!inserted.length) {
      const [previous] = await tx`
        select fingerprint, row_count
        from glialink.opportunity_imports
        where id = ${input.id}
      `;

      if (!previous || previous.fingerprint !== input.fingerprint) {
        throw new Error(
          "This import ID was already used for different records.",
        );
      }

      return {
        saved: Number(previous.row_count),
        repeated: true,
      };
    }

    await tx`
      insert into glialink.opportunities (
        opportunity_id,
        data,
        last_import_id
      )
      select
        entry.opportunity_id,
        entry.data,
        ${input.id}::uuid
      from jsonb_to_recordset(${tx.json(input.items)})
        as entry(
          opportunity_id text,
          record_number integer,
          data jsonb
        )
      order by entry.opportunity_id
      on conflict (opportunity_id) do update
      set
        data = excluded.data,
        last_import_id = excluded.last_import_id,
        updated_at = clock_timestamp()
    `;

    await tx`
      insert into glialink.opportunity_import_rows (
        import_id,
        opportunity_id,
        record_number,
        data
      )
      select
        ${input.id}::uuid,
        entry.opportunity_id,
        entry.record_number,
        entry.data
      from jsonb_to_recordset(${tx.json(input.items)})
        as entry(
          opportunity_id text,
          record_number integer,
          data jsonb
        )
    `;

    return {
      saved: input.items.length,
      repeated: false,
    };
  });
}