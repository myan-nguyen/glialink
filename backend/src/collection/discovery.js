import { z } from "zod";
import { config } from "./config.js";
import { askStructured } from "./llm.js";
import { firecrawl } from "./providers.js";
import { canonicalUrl } from "./documents.js";

export async function planQueries(seed, publications) {
  const schema = z.object({
    queries: z
      .array(z.string().min(1).max(400))
      .max(config.extraQueries),
  });

  return askStructured(
    "plan_source_queries",

    `
Generate complementary searches for this researcher.
Seek personal domains, GitHub Pages, portfolios, specialist communities, projects and CVs.
Use provided identity clues and publications.
At least one query must omit the institution.
Do not repeat the two baseline queries.
Do not invent URLs or identity facts.
`,

    {
      name: seed.full_name,
      institution: seed.institution,
      department: seed.department,

      baselineQueries: [
        `"${seed.full_name}" "${seed.institution}"`,
        `"${seed.full_name}" personal website research`,
      ],

      publications: {
        identity: publications.identity,
        author: publications.author,
        works: (publications.works ?? []).slice(0, 8),
      },
    },

    schema,
  );
}

export async function search(query, cached) {
  return cached(
    "search-v1",

    {
      query,
      limit: config.searchResults,
    },

    config.searchMinutes * 60000,

    async () => {
      const result = await firecrawl("search", {
        query,
        limit: config.searchResults,
      });

      const results = [];

      for (const item of result.web ?? []) {
        const url = canonicalUrl(item.url);

        if (!url) continue;

        results.push({
          url,
          origin: "discovered",
          title: item.title ?? "",
          description: item.description ?? "",
          query,
        });
      }

      return {
        retrievedAt: new Date().toISOString(),
        results,
      };
    },
  );
}

export async function selectCandidates(
  context,
  candidates,
  count,
) {
  if (!candidates.length || count < 1) return [];

  const schema = z.object({
    selected: z.array(
      z.object({
        url: z.string().url(),
        reason: z.string().max(600),
      }),
    ).max(count),
  });

  const result = await askStructured(
    "select_source_urls",

    `
Select up to ${count} complementary pages.
Choose only supplied candidate URLs.
Personal domains and niche sites are eligible.
Consider projects, methods, career stage, education, location, skills and stated goals.
Institution wording is optional.
A source mentioning the same name may concern a namesake.
Prefer new evidence and assess linking context.
Snippets are discovery hints, not facts.
Return fewer candidates only when the remaining ones appear unhelpful or irrelevant.
`,

    {
      researcher: context,
      candidates,
    },

    schema,
  );

  const allowed = new Map(
    candidates.map((candidate) => [
      candidate.url,
      candidate,
    ]),
  );

  const seen = new Set();
  const selected = [];

  for (const choice of result.selected) {
    const url = canonicalUrl(choice.url);

    if (
      !url ||
      !allowed.has(url) ||
      seen.has(url)
    ) {
      continue;
    }

    seen.add(url);

    selected.push({
      ...allowed.get(url),
      reason: choice.reason,
    });
  }

  return selected;
}