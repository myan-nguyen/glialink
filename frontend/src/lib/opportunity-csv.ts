import Papa from "papaparse";
import { z } from "zod";

export const opportunityColumns = [
  "opportunity_name",
  "category",
  "onboarding_option",
  "opportunity_type",
  "provider",
  "description",
  "research_topics",
  "eligibility",
  "location",
  "state",
  "format",
  "status",
  "deadline",
  "start_date",
  "end_date",
  "timing_notes",
  "next_step",
  "source_url",
  "supporting_url",
  "last_checked",
  "opportunity_id",
] as const;

export const maxCsvBytes = 750_000;

export type OpportunityData = Record<string, string>;

export type OpportunityRow = {
  record: number;
  data: OpportunityData;
  issues: string[];
  warnings: string[];
};

const requiredColumns = [
  "opportunity_id",
  "opportunity_name",
  "provider",
  "source_url",
];

const httpUrl = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);

    return (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    );
  });

export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00Z`);

  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

export function parseOpportunityCsv(text: string): OpportunityRow[] {
  const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
    delimiter: ",",
    skipEmptyLines: "greedy",
  });

  if (result.errors.length) {
    throw new Error(`Could not read CSV. ${result.errors[0].message}`);
  }

  const [header, ...records] = result.data;

  if (!header) {
    throw new Error("The CSV is empty.");
  }

  const headers = header.map((value) => value.trim().toLowerCase());

  if (headers.some((value) => !value)) {
    throw new Error("Every column needs a header.");
  }

  if (new Set(headers).size !== headers.length) {
    throw new Error("Column headers must be unique.");
  }

  for (const name of requiredColumns) {
    if (!headers.includes(name)) {
      throw new Error(`Missing required column “${name}”.`);
    }
  }

  if (!records.length) {
    throw new Error("The CSV contains no opportunities.");
  }

  const rows = records.map((cells, index) => {
    const data: OpportunityData = Object.fromEntries(
      opportunityColumns.map((name) => [name, ""]),
    );

    for (let column = 0; column < headers.length; column++) {
      Object.defineProperty(data, headers[column], {
        value: cells[column]?.trim() ?? "",
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }

    const issues: string[] = [];
    const warnings: string[] = [];

    if (cells.length !== headers.length) {
      issues.push("Column count differs from the header.");
    }

    for (const name of requiredColumns) {
      if (!data[name]) {
        issues.push(`${name} is required.`);
      }
    }

    for (const name of ["source_url", "supporting_url"]) {
      if (data[name] && !httpUrl.safeParse(data[name]).success) {
        issues.push(`${name} must be an HTTP or HTTPS URL.`);
      }
    }

    for (const name of [
      "deadline",
      "start_date",
      "end_date",
      "last_checked",
    ]) {
      if (data[name] && !validDate(data[name])) {
        issues.push(`${name} must be a real date in YYYY-MM-DD format.`);
      }
    }

    if (
      validDate(data.start_date) &&
      validDate(data.end_date) &&
      data.end_date < data.start_date
    ) {
      issues.push("end_date precedes start_date.");
    }

    for (const name of [
      "description",
      "research_topics",
      "eligibility",
      "last_checked",
    ]) {
      if (!data[name]) {
        warnings.push(`${name} is blank.`);
      }
    }

    return {
      record: index + 1,
      data,
      issues,
      warnings,
    };
  });

  const counts = new Map<string, number>();

  for (const row of rows) {
    const id = row.data.opportunity_id;

    if (id) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }

  for (const row of rows) {
    if ((counts.get(row.data.opportunity_id) ?? 0) > 1) {
      row.issues.push("Duplicate opportunity_id in this file.");
    }
  }

  return rows;
}

export const opportunityTemplate = opportunityColumns.join(",") + "\n";