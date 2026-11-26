"use server";

import { createHash } from "node:crypto";
import { z } from "zod";

import { requireAdmin } from "../../../app/admin/session";
import {
  maxCsvBytes,
  parseOpportunityCsv,
  type OpportunityData,
} from "../../../lib/opportunity-csv";
import {
  opportunityDatabase,
  storeOpportunityImport,
} from "../../../lib/server/opportunity-store";

export type StoredOpportunity = {
  opportunity_id: string;
  data: OpportunityData;
  updated_at: string;
};

export async function importOpportunities(form: FormData) {
  await requireAdmin();

  const id = z.string().uuid().parse(form.get("importId"));
  const file = form.get("file");

  if (!(file instanceof File) || !file.size || file.size > maxCsvBytes) {
    throw new Error("Choose a CSV smaller than 750 KB.");
  }

  const selected = z
    .array(z.number().int().positive())
    .min(1)
    .parse(JSON.parse(String(form.get("selectedRecords"))));

  const requested = new Set(selected);
  const rows = parseOpportunityCsv(await file.text());

  const chosen = rows.filter((row) => requested.has(row.record));

  if (
    chosen.length !== requested.size ||
    chosen.some((row) => row.issues.length)
  ) {
    throw new Error(
      "The selection contains missing or invalid records.",
    );
  }

  const items = chosen
    .map((row) => ({
      opportunity_id: row.data.opportunity_id,
      record_number: row.record,
      data: row.data,
    }))
    .sort((left, right) =>
      left.opportunity_id.localeCompare(right.opportunity_id),
    );

  const filename = file.name.slice(0, 255);

  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ filename, items }))
    .digest("hex");

  return storeOpportunityImport(opportunityDatabase(), {
    id,
    filename,
    fingerprint,
    items,
  });
}

export async function listOpportunities(query: string, page: number) {
  await requireAdmin();

  const search = z.string().trim().max(200).parse(query);
  const currentPage = z.number().int().min(0).max(100000).parse(page);

  const sql = opportunityDatabase();

  const rows = await sql<StoredOpportunity[]>`
    select opportunity_id, data, updated_at::text
    from glialink.opportunities
    where
      ${search} = ''
      or search_document @@ websearch_to_tsquery('simple', ${search})
    order by updated_at desc, opportunity_id
    limit 26
    offset ${currentPage * 25}
  `;

  return {
    items: rows.slice(0, 25).map((row) => ({ ...row })),
    hasMore: rows.length > 25,
  };
}