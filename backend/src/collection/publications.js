import { config } from "./config.js";
import { providerJson } from "./providers.js";

function normalize(value = "") {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// helper to put together text abstracts
function abstractText(index) {
  if (!index) return null;

  const words = [];

  for (const [word, positions] of Object.entries(index)) {
    for (const position of positions) {
      words[position] = word;
    }
  }

  return words.join(" ");
}

function normalizeOrcid(value) {
  const id = value
    .trim()
    .replace(/^https?:\/\/orcid\.org\//i, "")
    .toUpperCase();

  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(id)) {
    return null;
  }

  const digits = id.replaceAll("-", "");
  let sum = 0;

  for (const digit of digits.slice(0, 15)) {
    sum = (sum + Number(digit)) * 2;
  }

  const check = (12 - (sum % 11)) % 11;
  const expected = check === 10 ? "X" : String(check);

  return digits[15] === expected ? id : null;
}

// collects publication metadata for given author, and all works and according metadata under each work
export async function collectPublications(seed, cached) {
  async function request(path, parameters = {}) {
    return cached(
      "openalex-v1",
      { path, parameters },
      config.publicationHours * 3600000,
      async () => {
        const url = new URL(
          path,
          "https://api.openalex.org",
        );

        for (const [key, value] of Object.entries(parameters)) {
          url.searchParams.set(key, value);
        }

        url.searchParams.set(
          "api_key",
          process.env.OPENALEX_API_KEY,
        );

        return providerJson(
          "openalex",
          path.startsWith("/works") ? "works" : "author",
          url,
        );
      },
    );
  }

  let authors;

  if (seed.orcid) {
    const orcid = normalizeOrcid(seed.orcid);

    if (!orcid) {
      return {
        identity: "review",
        reason: "Invalid ORCID",
        works: [],
      };
    }

    authors = [
      await request(`/authors/https://orcid.org/${orcid}`),
    ];
  } else {
    const page = await request("/authors", {
      search: seed.full_name,
      per_page: "25",
    });

    authors = page.results;

    if (page.meta.count > authors.length) {
      return {
        identity: "review",
        reason: "More author candidates than examined",
        candidates: authors,
        works: [],
      };
    }
  }

  const matches = authors.filter((author) => {
    const names = [
      author.display_name,
      ...(author.display_name_alternatives ?? []),
    ];

    const affiliation = (author.affiliations ?? []).some(
      (item) =>
        normalize(item.institution?.display_name) ===
        normalize(seed.institution),
    );

    const nameMatches = names.some(
      (name) =>
        normalize(name) === normalize(seed.full_name),
    );

    return (
      nameMatches &&
      (Boolean(seed.orcid) || affiliation)
    );
  });

  if (matches.length !== 1) {
    return {
      identity: "review",
      reason: "Author identity needs review",
      candidates: authors,
      works: [],
    };
  }

  const author = matches[0];

  const result = await request("/works", {
    filter: `author.id:${author.id.split("/").pop()}`,
    sort: "publication_date:desc",
    per_page: String(config.publicationLimit),
    select: [
      "id",
      "doi",
      "display_name",
      "publication_year",
      "topics",
      "primary_location",
      "abstract_inverted_index",
    ].join(","),
  });

  return {
    identity: "resolved",
    author: {
      id: author.id,
      name: author.display_name,
      orcid: author.orcid,
      affiliations: author.affiliations ?? [],
    },
    rawAuthor: author,
    worksRead: result.results.length,
    worksAvailable: result.meta.count,
    works: result.results.map((work) => ({
      id: work.id,
      title: work.display_name,
      year: work.publication_year,
      doi: work.doi,
      abstract: abstractText(work.abstract_inverted_index),
      topics: (work.topics ?? []).map(
        (topic) => topic.display_name,
      ),
      venue:
        work.primary_location?.source?.display_name ?? null,
      sourceUrl: work.doi || work.id,
    })),
    rawWorks: result,
  };
}