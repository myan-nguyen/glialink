function normalize(value = "") {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

async function openAlex(path, parameters = {}) {
  const url = new URL(path, "https://api.openalex.org");

  for (const [key, value] of Object.entries(parameters)) {
    url.searchParams.set(key, value);
  }

  url.searchParams.set("api_key", process.env.OPENALEX_API_KEY);

  const response = await fetch(url, {
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    throw new Error(`OpenAlex returned HTTP ${response.status}`);
  }

  return response.json();
}

function summarizeAuthor(author) {
  return {
    id: author.id,
    name: author.display_name,
    orcid: author.orcid ?? null,
    affiliations: (author.affiliations ?? []).map((item) => ({
      institution: item.institution?.display_name ?? null,
      years: item.years ?? [],
    })),
  };
}

function normalizeOrcid(value) {
  const id = value
    .trim()
    .replace(/^https?:\/\/orcid\.org\//i, "")
    .toUpperCase();

  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(id)) return null;

  const characters = id.replaceAll("-", "");
  let total = 0;

  for (const digit of characters.slice(0, 15)) {
    total = (total + Number(digit)) * 2;
  }

  const check = (12 - (total % 11)) % 11;
  const expected = check === 10 ? "X" : String(check);

  return characters[15] === expected ? id : null;
}

export async function collectPublications(seed) {
  let authors;

  if (seed.orcid) {
    const orcid = normalizeOrcid(seed.orcid);

    if (!orcid) {
      return {
        identity: "review",
        reason: "The supplied ORCID is invalid",
        candidates: [],
        works: [],
      };
    }

    const author = await openAlex(
      `/authors/https://orcid.org/${orcid}`,
    );

    authors = [author];
  } else {
    const page = await openAlex("/authors", {
      search: seed.full_name,
      per_page: "25",
    });

    authors = page.results;

    if (page.meta.count > authors.length) {
      return {
        identity: "review",
        reason: "Author search returned more candidates than were examined",
        candidates: authors.map(summarizeAuthor),
        works: [],
      };
    }
  }

  const matches = authors.filter((author) => {
    const names = [
      author.display_name,
      ...(author.display_name_alternatives ?? []),
    ];

    const nameMatches = names.some(
      (name) => normalize(name) === normalize(seed.full_name),
    );

    const institutionMatches = (author.affiliations ?? []).some(
      (item) =>
        normalize(item.institution?.display_name) ===
        normalize(seed.institution),
    );

    return nameMatches && (Boolean(seed.orcid) || institutionMatches);
  });

  if (matches.length !== 1) {
    return {
      identity: "review",
      reason: "Could not identify one matching author",
      candidates: authors.map(summarizeAuthor),
      works: [],
    };
  }

  const author = matches[0];
  const authorId = author.id.split("/").pop();

  const page = await openAlex("/works", {
    filter: `author.id:${authorId}`,
    sort: "publication_date:desc",
    per_page: "50",
    select: "id,doi,display_name,publication_year,topics,primary_location",
  });

  return {
    identity: "resolved",
    author: summarizeAuthor(author),
    worksAvailable: page.meta.count,
    worksRead: page.results.length,
    works: page.results.map((work) => ({
      id: work.id,
      title: work.display_name,
      year: work.publication_year,
      doi: work.doi,
      venue: work.primary_location?.source?.display_name ?? null,
      topics: (work.topics ?? []).map((topic) => topic.display_name),
      sourceUrl: work.doi || work.id,
    })),
  };
}