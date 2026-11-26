export function integer(name, fallback, maximum = 1000000) {
  const value = Number(process.env[name] ?? fallback);

  if (!Number.isInteger(value) || value < 1 || value > maximum) {
    throw new Error(
      `${name} must be an integer between 1 and ${maximum}`,
    );
  }

  return value;
}

export const config = {
  researchers: integer("PROFILE_CONCURRENCY", 4, 20),
  retrieval: integer("RETRIEVAL_CONCURRENCY", 8, 100),
  extraction: integer("EXTRACTION_CONCURRENCY", 4, 100),

  extraQueries: integer("DISCOVERY_EXTRA_QUERIES", 3, 20),
  searchResults: integer("SEARCH_RESULTS", 5, 20),
  firstPages: integer("FIRST_ROUND_PAGES", 4, 50),
  secondPages: integer("SECOND_ROUND_PAGES", 3, 50),
  publicationLimit: integer("PUBLICATION_LIMIT", 50, 200),

  chunkChars: integer("EXTRACTION_CHUNK_CHARS", 18000),
  overlapChars: integer("EXTRACTION_OVERLAP_CHARS", 1000),

  documentHours: integer("DOCUMENT_CACHE_HOURS", 24),
  searchMinutes: integer("SEARCH_CACHE_MINUTES", 15),
  publicationHours: integer("PUBLICATION_CACHE_HOURS", 24),
  extractionDays: integer("EXTRACTION_CACHE_DAYS", 365),

  maxBytes: integer(
    "MAX_DOCUMENT_BYTES",
    20000000,
    200000000,
  ),

  httpTimeout: integer("HTTP_TIMEOUT_MS", 5000),
  httpFirst: process.env.HTTP_FIRST === "true",
};

if (config.overlapChars >= config.chunkChars / 2) {
  throw new Error(
    "EXTRACTION_OVERLAP_CHARS must be less than half the chunk size",
  );
}