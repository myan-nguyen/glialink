import { z } from "zod";
import { askStructured } from "./llm.js";
import { setTimeout as sleep } from "node:timers/promises";
import { withProviderLimit } from "./provider-limits.js";

const limits = {
  plannedQueries: 3,
  resultsPerQuery: 5,
  firstRoundPages: 4,
  secondRoundPages: 3,
  pageCharacters: 18000,
  linkCandidates: 80,
};

const querySchema = z.object({
  queries: z.array(z.string().min(1).max(400)).max(3),
});

const selectionSchema = z.object({
  selected: z.array(
    z.object({
      url: z.string().url(),
      reason: z.string().max(500),
    }),
  ).max(7),
});

const extractionSchema = z.object({
  identity: z.enum(["likely", "uncertain", "different_person"]),
  identityReason: z.string().max(1000),
  identityQuotes: z.array(z.string().min(1).max(1200)).max(5),
  claims: z.array(
    z.object({
      field: z.enum([
        "appointment",
        "career_stage",
        "education",
        "degree_date",
        "location",
        "research",
        "projects",
        "methods",
        "populations",
        "skills",
        "funding_eligibility",
        "stated_preferences",
      ]),
      value: z.string().min(1).max(1500),
      quote: z.string().min(1).max(1500),
      temporalStatus: z.enum(["current", "historical", "unspecified"]),
    }),
  ).max(25),
});

function canonicalUrl(value) {
  try {
    const url = new URL(value);

    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (url.username || url.password) return null;

    url.hash = "";

    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith("utm_")) url.searchParams.delete(key);
    }

    return url.href;
  } catch {
    return null;
  }
}

async function firecrawl(endpoint, body) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await withProviderLimit("firecrawl", () =>
      fetch(`https://api.firecrawl.dev/v2/${endpoint}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90000),
      }),
    );

    const retryable =
      response.status === 429 || response.status >= 500;

    if (retryable && attempt < 2) {
      const retryAfter = response.headers.get("retry-after");
      let delay = 2000 * 2 ** attempt;

      if (retryAfter) {
        const seconds = Number(retryAfter);

        delay = Number.isFinite(seconds)
          ? Math.max(0, seconds * 1000)
          : Math.max(0, Date.parse(retryAfter) - Date.now());

        if (!Number.isFinite(delay)) {
          delay = 2000 * 2 ** attempt;
        }
      }

      await response.body?.cancel();
      await sleep(delay + Math.random() * 500);
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Firecrawl returned HTTP ${response.status}`);
    }

    const result = await response.json();

    if (!result.success) {
      throw new Error(`Firecrawl ${endpoint} failed`);
    }

    return result.data;
  }

  throw new Error("Firecrawl retry limit reached");
}

function identityContext(seed, publications) {
  return {
    name: seed.full_name,
    institution: seed.institution,
    department: seed.department || null,
    orcid: seed.orcid || publications.author?.orcid || null,
    publicationIdentity: publications.identity,
    author: publications.author ?? null,
    recentWorks: (publications.works ?? []).slice(0, 8).map((work) => ({
      title: work.title,
      year: work.year,
      topics: work.topics,
    })),
  };
}

// REFINE THE PROMPT!!!
async function planQueries(context) {
  return askStructured({
    schema: querySchema,
    instructions: `
Generate up to three targeted searches to find this researcher's web presence.
Seek personal domains, GitHub Pages, portfolios, projects, lab member pages,
specialist communities and CVs.
Use supplied publications, research topics and identifiers.
At least one query should omit the institution.
Avoid repeating a simple name plus institution query or name plus personal website.
Use only identity clues present in the input.
`,
    input: context,
  });
}

async function selectCandidates(context, candidates, count) {
  if (!candidates.length) return [];

  const result = await askStructured({
    schema: selectionSchema,
    instructions: `
Select up to ${count} URLs from the supplied candidates.
Find complementary sources about this researcher's methods, projects,
skills, career stage, education, location and explicitly stated goals.
Consider personal domains and specialist sites alongside university pages.
Institution wording is optional.
Search snippets are discovery hints.
Avoid clear namesakes and redundant pages.
Return only candidate URLs supplied in the input.
`,
    input: { researcher: context, candidates },
  });

  const allowed = new Map(candidates.map((item) => [item.url, item]));
  const seen = new Set();
  const selected = [];

  for (const choice of result.selected) {
    const url = canonicalUrl(choice.url);

    if (!url || !allowed.has(url) || seen.has(url)) continue;

    seen.add(url);
    selected.push({ ...allowed.get(url), reason: choice.reason });

    if (selected.length >= count) break;
  }

  return selected;
}

async function readPage(candidate, context) {
  const data = await firecrawl("scrape", {
    url: candidate.url,
    formats: ["markdown", "links"],
    onlyMainContent: true,
  });

  const markdown = data.markdown ?? "";
  const examinedText = markdown.slice(0, limits.pageCharacters);

  const page = {
    url: candidate.url,
    origin: candidate.origin,
    title: data.metadata?.title ?? null,
    retrievedAt: new Date().toISOString(),
    linkedFrom: candidate.linkedFrom ?? null,
    discoveryReason: candidate.reason ?? null,
    identity: "uncertain",
    identityReason: "Extraction has not completed",
    identityQuotes: [],
    claims: [],
    passages: {},
    links: [
      ...new Set((data.links ?? []).map(canonicalUrl).filter(Boolean)),
    ],
    markdown,
    extractionCoverage: {
      totalCharacters: markdown.length,
      examinedCharacters: examinedText.length,
      truncated: markdown.length > examinedText.length,
    },
    warnings: [],
  };

  try {
    const extraction = await askStructured({
      schema: extractionSchema,
      instructions: `
Assess whether the page concerns the target researcher.
Use ORCID, name variants, publications, projects, affiliation history,
collaborators and linking context. Institution wording is optional.
A matching name alone is insufficient for likely identity.
On shared pages, attribute statements only when explicitly linked to the target.
First-person writing can support claims when author identity is established.
Quote exact substrings of the supplied page for identity and every claim.
Extract explicit statements and preserve historical versus current context.
Do not infer citizenship, work authorization, relocation, job-seeking intent,
PI eligibility or CTR membership.
stated_preferences requires an explicit statement.
Choose uncertain when identity evidence is insufficient.
`,
      input: {
        researcher: context,
        url: candidate.url,
        title: page.title,
        discoveryReason: candidate.reason ?? null,
        linkedFrom: candidate.linkedFrom ?? null,
        page: examinedText,
      },
    });

    page.identityQuotes = extraction.identityQuotes.filter(
      (quote) => examinedText.includes(quote),
    );

    page.identity =
      extraction.identity === "likely" && page.identityQuotes.length === 0
        ? "uncertain"
        : extraction.identity;

    page.identityReason = extraction.identityReason;

    page.claims = extraction.claims.filter(
      (claim) => examinedText.includes(claim.quote),
    );

    if (page.identity === "likely") {
      for (const claim of page.claims) {
        page.passages[claim.field] ??= [];
        page.passages[claim.field].push(claim.quote);
      }
    }
  } catch (error) {
    page.warnings.push(`Extraction failed: ${error.message}`);
  }

  return page;
}

export async function collectWebProfile(seed, publications) {
  const context = identityContext(seed, publications);
  const candidates = new Map();
  const searchLog = [];
  const warnings = [];

  const queries = new Set([
    `"${seed.full_name}" "${seed.institution}"`,
    `"${seed.full_name}" personal website research`,
  ]);

  try {
    const planned = await planQueries(context);
    for (const query of planned.queries) queries.add(query);
  } catch (error) {
    warnings.push(`Query planning failed: ${error.message}`);
  }

  for (const query of queries) {
    try {
      const data = await firecrawl("search", {
        query,
        limit: limits.resultsPerQuery,
      });

      const results = data.web ?? [];

      searchLog.push({
        query,
        resultCount: results.length,
        status: "completed",
      });

      for (const result of results) {
        const url = canonicalUrl(result.url);

        if (!url || candidates.has(url)) continue;

        candidates.set(url, {
          url,
          title: result.title ?? "",
          description: result.description ?? "",
          origin: "discovered",
          query,
        });
      }
    } catch (error) {
      searchLog.push({ query, status: "failed" });
      warnings.push(`Search failed: ${error.message}`);
    }
  }

  const custom = canonicalUrl(seed.custom_source_url);

  if (custom) {
    candidates.set(custom, {
      url: custom,
      title: "Team-supplied source",
      description: "",
      origin: "custom",
    });
  }

  let selected = [];

  try {
    selected = await selectCandidates(
      context,
      [...candidates.values()],
      limits.firstRoundPages,
    );
  } catch (error) {
    warnings.push(`Source selection failed: ${error.message}`);
  }

  if (custom && !selected.some((item) => item.url === custom)) {
    selected = [
      candidates.get(custom),
      ...selected.slice(0, limits.firstRoundPages - 1),
    ];
  }

  const pages = [];
  const attempted = new Set();

  async function readSelected(items) {
    for (let index = 0; index < items.length; index += 2) {
      const batch = items.slice(index, index + 2);

      const results = await Promise.allSettled(
        batch.map((candidate) => {
          attempted.add(candidate.url);
          return readPage(candidate, context);
        }),
      );

      for (let offset = 0; offset < results.length; offset++) {
        const result = results[offset];

        if (result.status === "fulfilled") {
          pages.push(result.value);
          warnings.push(...result.value.warnings);
        } else {
          warnings.push(
            `Page retrieval failed (${new URL(batch[offset].url).hostname}): ${result.reason.message}`,
          );
        }
      }
    }
  }

  await readSelected(selected);

  const linkedCandidates = new Map();

  for (const page of pages.filter((item) => item.identity === "likely")) {
    for (const url of page.links) {
      if (attempted.has(url) || linkedCandidates.has(url)) continue;

      linkedCandidates.set(url, {
        url,
        title: "",
        description: `Linked from ${page.title || page.url}`,
        origin: "linked",
        linkedFrom: page.url,
      });
    }
  }

  const secondRoundPool = new Map();

  for (const candidate of [
    ...linkedCandidates.values(),
    ...candidates.values(),
  ]) {
    if (!attempted.has(candidate.url)) {
      secondRoundPool.set(candidate.url, candidate);
    }
  }

  try {
    const secondRound = await selectCandidates(
      {
        ...context,
        pageAssessments: pages.map((page) => ({
          url: page.url,
          identity: page.identity,
          identityQuotes: page.identityQuotes,
        })),
      },
      [...secondRoundPool.values()].slice(0, limits.linkCandidates),
      limits.secondRoundPages,
    );

    await readSelected(secondRound);
  } catch (error) {
    warnings.push(`Follow-up selection failed: ${error.message}`);
  }

  return {
    pages,
    discovered: [...candidates.values(), ...linkedCandidates.values()],
    searchLog,
    warnings,
    budgets: limits,
  };
}