import Papa from "papaparse";

const columns = [
  "full_name",
  "institution",
  "department",
  "email",
  "orcid",
  "custom_source_url",
  "research_goal",
] as const;

type Column = (typeof columns)[number];

export type ResearcherInput = Record<Column, string>;

export type ResearcherRow = {
  id: number;
  researcher: ResearcherInput;
  issues: string[];
};

export const csvTemplate =
  columns.join(",") +
  "\n" +
  "Alex Example,Example University,Neuroscience,,,,Find local research events\n";

function validateResearcher(researcher: ResearcherInput): string[] {
  const issues: string[] = [];

  if (!researcher.full_name) issues.push("Name is required.");
  if (!researcher.institution) issues.push("Institution is required.");

  if (
    researcher.email &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(researcher.email)
  ) {
    issues.push("Check the email address.");
  }

  for (const value of Object.values(researcher)) {
    if (value.length > 2000) {
      issues.push("Each field must contain 2,000 characters or fewer.");
      break;
    }
  }

  if (researcher.custom_source_url) {
    try {
      const url = new URL(researcher.custom_source_url);

      if (!["http:", "https:"].includes(url.protocol)) {
        issues.push("Source URL must use HTTP or HTTPS.");
      }
    } catch {
      issues.push("Check the source URL.");
    }
  }

  return issues;
}

export function parseResearcherCsv(text: string): ResearcherRow[] {
  const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
    delimiter: ",",
    skipEmptyLines: "greedy",
  });

  if (result.errors.length > 0) {
    throw new Error(`Could not read CSV. ${result.errors[0].message}`);
  }

  const [header, ...records] = result.data;

  if (!header) throw new Error("The CSV is empty.");

  const headers = header.map((value) => value.trim().toLowerCase());

  if (headers.some((value) => !value)) {
    throw new Error("Every column needs a header.");
  }

  if (new Set(headers).size !== headers.length) {
    throw new Error("Column headers must be unique.");
  }

  for (const required of ["full_name", "institution"]) {
    if (!headers.includes(required)) {
      throw new Error(`Missing required column "${required}".`);
    }
  }

  if (!records.length) {
    throw new Error("Add at least one researcher below the header.");
  }

  return records.map((cells, index) => {
    const researcher = Object.fromEntries(
      columns.map((column) => [
        column,
        cells[headers.indexOf(column)]?.trim() ?? "",
      ]),
    ) as ResearcherInput;

    const issues = validateResearcher(researcher);

    if (cells.length !== headers.length) {
      issues.push("Column count differs from the header.");
    }

    return { id: index + 1, researcher, issues };
  });
}