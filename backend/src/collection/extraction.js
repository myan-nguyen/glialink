import { z } from "zod";
import { config } from "./config.js";
import { askStructured } from "./llm.js";
import { extractionQueue } from "./queues.js";
import { hash } from "./cache.js";
import {
  literalPersonExtraction,
} from "./local-extraction.js";
import { record } from "./metrics.js";

export const fields = [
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
];

const schema = z.object({
  identity: z.enum([
    "likely",
    "uncertain",
    "different_person",
  ]),

  identityReason: z.string().max(1500),

  identityQuotes: z
    .array(z.string().min(1).max(1500))
    .max(8),

  claims: z.array(
    z.object({
      field: z.enum(fields),
      value: z.string().min(1).max(1500),
      quote: z.string().min(1).max(2000),

      temporalStatus: z.enum([
        "current",
        "historical",
        "unspecified",
      ]),
    }),
  ).max(25),
});

export function chunkDocument(
  text,
  size = config.chunkChars,
  overlap = config.overlapChars,
) {
  if (
    size < 2 ||
    overlap < 0 ||
    overlap >= size
  ) {
    throw new Error("Invalid chunk settings");
  }

  const chunks = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + size, text.length);

    if (end < text.length) {
      const boundary = text.lastIndexOf("\n\n", end);

      if (boundary > start + size / 2) {
        end = boundary + 2;
      }
    }

    const previous = text.slice(0, start);

    const headings = [
      ...previous.matchAll(/^#{1,6} .+$/gm),
    ]
      .slice(-6)
      .map((match) => match[0]);

    chunks.push({
      index: chunks.length,
      start,
      end,
      headings,
      text: text.slice(start, end),
    });

    if (end === text.length) break;

    start = Math.max(start + 1, end - overlap);
  }

  return chunks;
}

export function verifiedExtraction(result, chunk) {
  const identityQuotes = result.identityQuotes.filter(
    (quote) => chunk.text.includes(quote),
  );

  const claims = result.claims
    .filter((claim) => chunk.text.includes(claim.quote))
    .map((claim) => ({
      ...claim,
      sectionIndex: chunk.index,
      sectionStart: chunk.start,
      sectionEnd: chunk.end,
    }));

  return {
    ...result,
    identityQuotes,
    claims,

    rejectedClaims:
      result.claims.length - claims.length,

    identity:
      result.identity === "likely" &&
      !identityQuotes.length
        ? "uncertain"
        : result.identity,
  };
}

export async function extractDocument(
  document,
  context,
  cached,
  onChunk = async () => {},
) {
  const literal = literalPersonExtraction(
    document,
    context,
  );

  if (literal) {
    record({
      type: "extraction_path",
      method: "literal_person_json",
      modelCalls: 0,
    });

    await onChunk(true);
    return literal;
  }

  const chunks = chunkDocument(document.markdown);

  record({
    type: "extraction_path",
    method: "claude_sections",
    sections: chunks.length,
  });

  const results = await Promise.all(
    chunks.map((chunk) =>
      extractionQueue.add(async () => {
        try {
          const result = await cached(
            "extraction-hybrid-v1",

            {
              context,
              documentUrl: document.url,
              documentTitle: document.title,
              contentHash: document.contentHash,
              model: process.env.ANTHROPIC_MODEL,
              section: chunk,
            },

            config.extractionDays * 86400000,

            () =>
              askStructured(
                "extract_page_section",

                `
Assess identity and extract explicit facts about the target researcher from this document section.
Use names, publications, identifiers, projects, affiliation history and linking context.
Institution wording is optional. A matching name alone is insufficient.
On a shared page, every claim must explicitly concern the target.
Treat first-person text as attributable only when author identity is supported.
Use exact quotes from section.text for identity and claims.
Keep current and historical statements distinct.
Do not infer citizenship, work authorization, job-seeking intent, relocation, PI eligibility or CTR membership.
Context, document title, leading text and heading path aid interpretation.
Claims and identityQuotes must be supported within section.text.
Mark identity uncertain when needed.
Return concise values while preserving distinct supported facts within the schema.
`,

                {
                  researcher: context,

                  document: {
                    url: document.url,
                    title: document.title,
                    leadingText:
                      document.markdown.slice(0, 1500),
                  },

                  section: chunk,
                },

                schema,
              ),

            (value) =>
              value.claims.every(
                (claim) =>
                  chunk.text.includes(claim.quote),
              ) &&
              value.identityQuotes.every(
                (quote) => chunk.text.includes(quote),
              ),
          );

          const verified = verifiedExtraction(
            result,
            chunk,
          );

          await onChunk(true);

          return {
            chunk,
            result: verified,
          };
        } catch {
          await onChunk(false);

          return {
            chunk,
            error:
              "Section extraction failed; full text retained for retry",
          };
        }
      }),
    ),
  );

  const good = results.filter((item) => item.result);
  const claims = [];
  const seen = new Set();

  for (const item of good) {
    for (const claim of item.result.claims) {
      const key = hash({
        field: claim.field,
        value: claim.value,
        quote: claim.quote,
      });

      if (seen.has(key)) continue;

      seen.add(key);

      claims.push({
        ...claim,
        attribution: item.result.identity,
      });
    }
  }

  const likely = good.some(
    (item) => item.result.identity === "likely",
  );

  const different = good.some(
    (item) =>
      item.result.identity === "different_person",
  );

  let identity = "uncertain";

  if (likely && !different) {
    identity = "likely";
  } else if (
    good.length === results.length &&
    good.every(
      (item) =>
        item.result.identity === "different_person",
    )
  ) {
    identity = "different_person";
  }

  return {
    url: document.url,
    extractionMethod: "claude_sections",
    identity,

    identityReason: [
      ...new Set(
        good.map(
          (item) => item.result.identityReason,
        ),
      ),
    ].join("\n"),

    identityQuotes: [
      ...new Set(
        good.flatMap(
          (item) => item.result.identityQuotes,
        ),
      ),
    ],

    claims: claims.filter(
      (claim) => claim.attribution === "likely",
    ),

    candidateClaims: claims.filter(
      (claim) => claim.attribution !== "likely",
    ),

    extractionCoverage: {
      totalCharacters: document.markdown.length,
      sectionsTotal: chunks.length,
      sectionsRead: good.length,

      failedSections: results
        .filter((item) => item.error)
        .map((item) => ({
          index: item.chunk.index,
          start: item.chunk.start,
          end: item.chunk.end,
        })),

      truncated: false,

      rejectedClaims: good.reduce(
        (sum, item) =>
          sum + item.result.rejectedClaims,
        0,
      ),
    },

    reviewStatus: "pending",
  };
}