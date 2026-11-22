import { collectPublications } from "./publications.js";
import { collectWebProfile } from "./web-profile.js";

export async function collectProfile(seed) {
  const warnings = [];

  let publications = {
    identity: "unavailable",
    works: [],
  };

  try {
    publications = await collectPublications(seed);
  } catch (error) {
    warnings.push(`OpenAlex collection failed: ${error.message}`);
  }

  const web = await collectWebProfile(seed, publications);
  warnings.push(...web.warnings);

  const sources = web.pages.map((page) => ({
    url: page.url,
    origin: page.origin,
    content: page,
  }));

  if (publications.author) {
    sources.push({
      url: publications.author.id,
      origin: "openalex",
      content: publications,
    });
  }

  const profile = {
    schemaVersion: 2,
    collectedAt: new Date().toISOString(),
    roster: {
      name: seed.full_name,
      institution: seed.institution,
      department: seed.department || null,
      statedGoal: seed.research_goal || null,
    },
    publications,
    webEvidence: web.pages.map((page) => ({
      url: page.url,
      origin: page.origin,
      title: page.title,
      retrievedAt: page.retrievedAt,
      identity: page.identity,
      identityReason: page.identityReason,
      identityQuotes: page.identityQuotes,
      claims: page.claims,
      passages: page.passages,
      extractionCoverage: page.extractionCoverage,
      reviewStatus: "pending",
    })),
    discoveredSources: web.discovered,
    searchLog: web.searchLog,
    discoveryBudgets: web.budgets,
    warnings,
  };

  return {
    profile,
    sources,
    status: "review",
  };
}