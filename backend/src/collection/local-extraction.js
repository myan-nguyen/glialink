import sourceMap from "json-source-map";
import { z } from "zod";

const scalar = z.string().min(1).max(1500);

const label = z.union([
  scalar,

  z.object({
    "@type": z.enum([
      "Place",
      "Organization",
      "EducationalOrganization",
    ]),
    name: scalar,
  }).strict(),
]);

const labels = z.union([
  label,
  z.array(label).min(1),
]);

const personSchema = z.object({
  "@context": z.enum([
    "https://schema.org",
    "https://schema.org/",
    "http://schema.org",
    "http://schema.org/",
  ]),

  "@type": z.literal("Person"),

  name: scalar,

  sameAs: z.union([
    scalar,
    z.array(scalar).min(1),
  ]),

  jobTitle: z.union([
    scalar,
    z.array(scalar).min(1),
  ]).optional(),

  workLocation: labels.optional(),
  alumniOf: labels.optional(),
}).strict();

function normalizeName(value) {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function normalizeOrcid(value) {
  if (typeof value !== "string") return null;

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

function jsonText(markdown) {
  const text = markdown.trim();

  const fence =
    /^```(?:json|jsonld)?\s*\n([\s\S]*?)\n```$/i.exec(text);

  return fence ? fence[1] : text;
}

export function literalPersonExtraction(document, context) {
  const text = jsonText(document.markdown);
  let parsed;

  try {
    parsed = sourceMap.parse(text);
  } catch {
    return null;
  }

  // Ambiguous duplicate keys and non-canonical encodings
  // fall back to the ordinary extraction path.
  const compact = text
    .match(/"(?:\\.|[^"\\])*"|[^\s]/g)
    ?.join("");

  if (compact !== JSON.stringify(parsed.data)) {
    return null;
  }

  const validated = personSchema.safeParse(parsed.data);

  if (!validated.success) return null;

  const person = validated.data;

  if (
    normalizeName(person.name) !==
    normalizeName(context.name ?? "")
  ) {
    return null;
  }

  const expected = [
    ...new Set([
      normalizeOrcid(context.orcid),
      normalizeOrcid(context.author?.orcid),
    ].filter(Boolean)),
  ];

  if (expected.length !== 1) return null;

  const references = Array.isArray(person.sameAs)
    ? person.sameAs
    : [person.sameAs];

  const ids = references.map(normalizeOrcid);

  if (ids.some((id) => id !== expected[0])) {
    return null;
  }

  const claims = [];

  for (const [property, field] of [
    ["jobTitle", "appointment"],
    ["workLocation", "location"],
    ["alumniOf", "education"],
  ]) {
    const original = person[property];

    if (original === undefined) continue;

    const values = Array.isArray(original)
      ? original
      : [original];

    for (let index = 0; index < values.length; index++) {
      const value = values[index];

      const suffix = Array.isArray(original)
        ? `/${index}`
        : "";

      const pointer = `/${property}${suffix}`;
      const location = parsed.pointers[pointer];

      const quote = text.slice(
        location.value.pos,
        location.valueEnd.pos,
      );

      if (!document.markdown.includes(quote)) {
        return null;
      }

      claims.push({
        field,

        value:
          typeof value === "string"
            ? value
            : value.name,

        quote,
        temporalStatus: "unspecified",
        evidenceType: "explicit_schema_property",
        sourceProperty: property,
        jsonPointer: pointer,
        attribution: "likely",
      });
    }
  }

  const identityLocation = parsed.pointers["/sameAs"];

  const identityQuote = text.slice(
    identityLocation.value.pos,
    identityLocation.valueEnd.pos,
  );

  return {
    url: document.url,
    identity: "likely",

    identityReason:
      "Explicit Person record matches the supplied name and checksum-valid ORCID. Source claims remain pending review.",

    identityQuotes: [identityQuote],
    claims,
    candidateClaims: [],
    extractionMethod: "literal_person_json",

    extractionCoverage: {
      totalCharacters: document.markdown.length,
      sectionsTotal: 1,
      sectionsRead: 1,
      failedSections: [],
      truncated: false,
      rejectedClaims: 0,
    },

    reviewStatus: "pending",
  };
}