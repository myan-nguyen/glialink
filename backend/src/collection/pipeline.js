import { config } from "./config.js";
import { identityKey } from "./cache.js";
import {
  canonicalUrl,
  readDocument,
} from "./documents.js";
import { extractDocument } from "./extraction.js";
import { collectPublications } from "./publications.js";
import {
  planQueries,
  search,
  selectCandidates,
} from "./discovery.js";
import { metrics, record } from "./metrics.js";

const defaultServices = {
  readDocument,
  extractDocument,
  collectPublications,
  planQueries,
  search,
  selectCandidates,
};

export async function collect(
  run,
  store,
  cached,
  overrides = {},
) {
  const services = {
    ...defaultServices,
    ...overrides,
  };

  const seed = run.seed;
  const key = identityKey(seed);

  const candidates = new Map();
  const selectedUrls = new Set();
  const documents = new Map();
  const evidence = new Map();

  const warnings = [];
  const searchLog = [];

  let publications = {
    identity: "unavailable",
    works: [],
  };

  let chunksRead = 0;
  let chunkFailures = 0;
  let saveChain = Promise.resolve();
  let phase = "discovering_sources";

  function profile() {
    return {
      schemaVersion: 4,
      updatedAt: new Date().toISOString(),

      roster: {
        name: seed.full_name,
        institution: seed.institution,
        department: seed.department || null,
        statedGoal: seed.research_goal || null,
      },

      publications,
      webEvidence: [...evidence.values()],
      discoveredSources: [...candidates.values()],
      searchLog: [...searchLog],
      warnings: [...warnings],
      timings: metrics(),

      discoveryBudgets: {
        searches: 2 + config.extraQueries,
        firstRoundPages: config.firstPages,
        secondRoundPages: config.secondPages,
      },

      collection: {
        phase,

        candidatesRemaining: [
          ...candidates.values(),
        ].filter(
          (item) => item.status === "pending",
        ).length,

        sectionsFailed: chunkFailures,
        incomplete: phase !== "completed",
      },
    };
  }

  function publish(
    stage,
    changedCandidates = [],
    sources = [],
    terminal = null,
  ) {
    const snapshot = {
      researcherKey: key,
      profile: profile(),

      progress: {
        stage,
        candidatesFound: candidates.size,
        pagesSelected: selectedUrls.size,
        pagesFetched: documents.size,
        pagesCompleted: evidence.size,
        sectionsRead: chunksRead,
        sectionsFailed: chunkFailures,
        updatedAt: new Date().toISOString(),
      },
    };

    saveChain = saveChain.then(() =>
      store.save(
        run,
        snapshot,
        changedCandidates,
        sources,
        terminal,
      ),
    );

    return saveChain;
  }

  function add(items) {
    const changed = [];

    for (const item of items) {
      const url = canonicalUrl(item.url);

      if (!url) continue;

      const existing = candidates.get(url);

      if (existing) {
        const provenance = [
          ...new Set([
            ...(existing.provenance ?? []),
            item.query ||
              item.linkedFrom ||
              item.origin,
          ]),
        ];

        const merged = {
          ...existing,
          provenance,
        };

        candidates.set(url, merged);
        changed.push(merged);
      } else {
        const candidate = {
          ...item,
          url,
          status: "pending",

          provenance: [
            item.query ||
              item.linkedFrom ||
              item.origin,
          ],
        };

        candidates.set(url, candidate);
        changed.push(candidate);
      }
    }

    return changed;
  }

  function context() {
    return {
      name: seed.full_name,
      institution: seed.institution,
      department: seed.department || null,

      orcid:
        seed.orcid ||
        publications.author?.orcid,

      publicationIdentity: publications.identity,
      author: publications.author,

      recentWorks:
        (publications.works ?? []).slice(0, 8),
    };
  }

  async function searchAndSave(query) {
    let changed = [];

    try {
      const result = await services.search(
        query,
        cached,
      );

      changed = add(result.results);

      searchLog.push({
        query,
        count: result.results.length,
        retrievedAt: result.retrievedAt,
        status: "completed",
      });
    } catch {
      warnings.push(
        "A discovery search failed; its query is retained for retry.",
      );

      searchLog.push({
        query,
        status: "failed",
      });
    }

    await publish(
      "discovering_sources",
      changed,
    );
  }

  await publish("starting");

  const baseline = [
    `"${seed.full_name}" "${seed.institution}"`,
    `"${seed.full_name}" personal website research`,
  ];

  const baselineTasks = baseline.map(searchAndSave);

  const baselineSettled =
    Promise.allSettled(baselineTasks);

  const publicationTask = (async () => {
    try {
      publications =
        await services.collectPublications(
          seed,
          cached,
        );
    } catch {
      warnings.push(
        "OpenAlex collection failed; web collection is continuing.",
      );
    }

    const sources = publications.author
      ? [
          {
            url: publications.author.id,
            origin: "openalex",
            retrievedAt: new Date().toISOString(),
            content: publications,
          },
        ]
      : [];

    await publish(
      "publications_available",
      [],
      sources,
    );
  })();

  const publicationSettled =
    Promise.allSettled([publicationTask]);

  const custom = canonicalUrl(seed.custom_source_url);
  let customFetch;

  if (custom) {
    await publish(
      "discovering_sources",

      add([
        {
          url: custom,
          origin: "custom",
          title: "Team-supplied source",
          description: "",
        },
      ]),
    );

    customFetch = services.readDocument(
      custom,
      cached,
    );

    customFetch.catch(() => {});
  }

  const previous = await store.previousCandidates(
    key,
    run.id,
  );

  await publish(
    "discovering_sources",

    add(
      previous.map((item) => ({
        ...item,
        status: "pending",
      })),
    ),
  );

  const publicationResult =
    await publicationSettled;

  if (
    publicationResult[0].status === "rejected"
  ) {
    throw publicationResult[0].reason;
  }

  let planned = [];

  try {
    const result = await services.planQueries(
      seed,
      publications,
    );

    planned = result.queries;
  } catch {
    warnings.push(
      "LLM query planning failed; baseline searches still ran.",
    );
  }

  const queries = [...new Set(planned)].filter(
    (query) => !baseline.includes(query),
  );

  await Promise.all(
    queries.map(searchAndSave),
  );

  const baselineResults =
    await baselineSettled;

  for (const result of baselineResults) {
    if (result.status === "rejected") {
      throw result.reason;
    }
  }

  async function processPage(candidate, prefetched) {
    selectedUrls.add(candidate.url);

    const selected = {
      ...candidates.get(candidate.url),
      ...candidate,
      status: "selected",
    };

    candidates.set(candidate.url, selected);

    await publish(
      "collecting_pages",
      [selected],
    );

    let document;

    try {
      document = await (
        prefetched ??
        services.readDocument(
          candidate.url,
          cached,
        )
      );
    } catch {
      const failed = {
        ...selected,
        status: "failed",
      };

      candidates.set(candidate.url, failed);

      warnings.push(
        `Retrieval failed for ${candidate.url}`,
      );

      await publish(
        "collecting_pages",
        [failed],
      );

      return;
    }

    documents.set(candidate.url, document);

    if (document.providerWarnings) {
      warnings.push(
        `Provider reported a retrieval warning for ${candidate.url}`,
      );
    }

    const fetched = {
      ...selected,
      status: "fetched",
    };

    candidates.set(candidate.url, fetched);

    const linked = add(
      document.links.map((url) => ({
        url,
        origin: "linked",
        title: "",

        description:
          `Linked from ${document.title || candidate.url}`,

        linkedFrom: candidate.url,
      })),
    );

    await publish(
      "extracting_evidence",
      [fetched, ...linked],

      [
        {
          ...document,
          origin: candidate.origin,
        },
      ],
    );

    let extracted;

    try {
      extracted = await services.extractDocument(
        document,

        {
          ...context(),
          linkedFrom:
            candidate.linkedFrom ?? null,
        },

        cached,

        async (succeeded) => {
          if (succeeded) {
            chunksRead++;
          } else {
            chunkFailures++;
          }

          await publish(
            "extracting_evidence",
          );
        },
      );
    } catch {
      warnings.push(
        `Extraction failed for ${candidate.url}; source document is saved.`,
      );

      await publish("extracting_evidence");
      return;
    }

    const page = {
      ...extracted,
      title: document.title,
      origin: candidate.origin,
      retrievedAt: document.retrievedAt,
      reader: document.reader,
    };

    evidence.set(candidate.url, page);

    const finished = {
      ...fetched,

      status:
        extracted.extractionCoverage
          .failedSections.length
          ? "failed"
          : "extracted",
    };

    candidates.set(candidate.url, finished);

    await publish(
      "extracting_evidence",
      [finished],

      [
        {
          ...document,
          ...page,
        },
      ],
    );
  }

  let first = [];

  try {
    first = await services.selectCandidates(
      context(),
      [...candidates.values()],
      config.firstPages,
    );
  } catch {
    warnings.push(
      "Initial LLM source selection failed; candidates are saved.",
    );
  }

  if (
    custom &&
    !first.some((item) => item.url === custom)
  ) {
    first = [
      candidates.get(custom),
      ...first.slice(0, config.firstPages - 1),
    ];
  }

  await Promise.all(
    first.map((candidate) =>
      processPage(
        candidate,

        candidate.url === custom
          ? customFetch
          : undefined,
      ),
    ),
  );

  let second = [];

  try {
    second = await services.selectCandidates(
      {
        ...context(),

        pageAssessments: [
          ...evidence.values(),
        ].map((page) => ({
          url: page.url,
          identity: page.identity,
          identityQuotes: page.identityQuotes,
        })),
      },

      [...candidates.values()].filter(
        (item) =>
          !selectedUrls.has(item.url),
      ),

      config.secondPages,
    );
  } catch {
    warnings.push(
      "Follow-up LLM source selection failed; candidates are saved.",
    );
  }

  await Promise.all(
    second.map((candidate) =>
      processPage(candidate),
    ),
  );

  const unprocessed = [
    ...candidates.values(),
  ].some(
    (item) => item.status === "pending",
  );

  const failed =
    warnings.length > 0 ||
    chunkFailures > 0 ||
    [...candidates.values()].some(
      (item) =>
        ["failed", "fetched"].includes(item.status),
    );

  if (failed) {
    phase = "completed_with_gaps";
  } else if (unprocessed) {
    phase = "completed_with_remaining_sources";
  } else {
    phase = "completed";
  }

  record({
    type: "collection_finished",
    phase,
  });

  await publish(
    "completed",
    [],
    [],
    "review",
  );

  return profile();
}