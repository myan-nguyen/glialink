"use client";

import { useEffect, useState } from "react";
import {
  getCollection,
  type RunSummary,
  type RunDetail,
} from "../app/admin/collect";
import styles from "./CollectionViewer.module.css";

const fields = [
  ["appointment", "Appointment"],
  ["career_stage", "Career stage"],
  ["education", "Education"],
  ["degree_date", "Degree date"],
  ["location", "Location"],
  ["research", "Research interests"],
  ["projects", "Projects"],
  ["methods", "Methods"],
  ["populations", "Populations"],
  ["skills", "Skills"],
  ["funding_eligibility", "Funding eligibility"],
  ["stated_preferences", "Stated preferences"],
] as const;

const stages: Record<string, string> = {
  starting: "Starting",
  discovering_sources: "Discovering sources",
  publications_available: "Publication evidence available",
  collecting_pages: "Retrieving pages",
  extracting_evidence: "Reading source sections",
  completed: "Collection finished",
  failed: "Failed",
};

const statuses: Record<
  RunSummary["status"],
  string
> = {
  queued: "Queued",
  running: "Collecting",
  ready: "Collected",
  review: "Collected · review needed",
  failed: "Failed",
};

function finished(run: RunSummary) {
  return [
    "ready",
    "review",
    "failed",
  ].includes(run.status);
}

function SourceLink({
  url,
  title,
}: {
  url: string;
  title?: string;
}) {
  let href: URL;

  try {
    href = new URL(url);
  } catch {
    return <span>Source URL unavailable</span>;
  }

  if (!["https:", "http:"].includes(href.protocol)) {
    return <span>Source URL unavailable</span>;
  }

  return (
    <a
      className="text-link"
      href={href.href}
      target="_blank"
      rel="noreferrer"
    >
      {title || href.hostname}
    </a>
  );
}

export function CollectionViewer({
  uploadId,
}: {
  uploadId: string;
}) {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [selected, setSelected] =
    useState<RunDetail | null>(null);

  const [selectedId, setSelectedId] =
    useState<string>();

  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer:
      | ReturnType<typeof setTimeout>
      | undefined;

    async function refresh() {
      try {
        const result = await getCollection(
          uploadId,
          selectedId,
        );

        if (cancelled) return;

        setRuns(result.runs);
        setSelected(result.selected);
        setLoaded(true);
        setError("");

        if (
          !result.runs.length ||
          result.runs.some(
            (run) => !finished(run),
          )
        ) {
          timer = setTimeout(refresh, 2000);
        }
      } catch {
        if (cancelled) return;

        setError(
          "Could not refresh. Retrying shortly.",
        );

        timer = setTimeout(refresh, 5000);
      }
    }

    void refresh();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [uploadId, selectedId]);

  const completed = runs.filter(finished).length;

  const failed = runs.filter(
    (run) => run.status === "failed",
  ).length;

  const profile = selected?.profile;
  const active = selected?.status === "running";
  const evidence = profile?.webEvidence ?? [];
  const publications = profile?.publications;

  const selectionLoading =
    selectedId && selected?.id !== selectedId;

  const events = profile?.timings?.events ?? [];

  if (!loaded && !error) {
    return <p role="status">Loading collection…</p>;
  }

  return (
    <div className={styles.viewer}>
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}

      <section
        className={styles.progressPanel}
        aria-label="Collection progress"
      >
        <div className={styles.progressHeading}>
          <h2>
            {runs.length > 0 &&
            completed === runs.length
              ? "Collection finished"
              : "Collection in progress"}
          </h2>

          <strong>
            {runs.length
              ? Math.round(
                  (completed / runs.length) * 100,
                )
              : 0}
            %
          </strong>
        </div>

        <progress
          className={styles.progress}
          value={completed}
          max={Math.max(1, runs.length)}
          aria-label="Researchers finished"
        />

        <p role="status" className="muted">
          {completed} of {runs.length} finished
          {" · "}
          {failed} failed
        </p>

        {!runs.length && (
          <p>No submitted records found for this upload.</p>
        )}
      </section>

      {runs.length > 0 && (
        <div className={styles.layout}>
          <section aria-labelledby="researchers-heading">
            <h2
              id="researchers-heading"
              className={styles.sectionTitle}
            >
              Researchers
            </h2>

            <ul className={styles.researchers}>
              {runs.map((run) => (
                <li key={run.id}>
                  <button
                    className={styles.researcher}
                    type="button"
                    aria-pressed={
                      (selectedId ?? selected?.id) === run.id
                    }
                    onClick={() =>
                      setSelectedId(run.id)
                    }
                  >
                    <strong>{run.name}</strong>
                    <span>{run.institution}</span>
                    <span>{statuses[run.status]}</span>

                    {run.status === "running" && (
                      <span>
                        {stages[
                          run.progress?.stage ?? ""
                        ] ?? "Collecting"}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {selectionLoading ? (
            <p role="status">Loading profile…</p>
          ) : (
            selected && (
              <section className={styles.details}>
                <div>
                  <h2>{selected.name}</h2>
                  <p className="muted">
                    {selected.institution}
                  </p>
                  <p>{statuses[selected.status]}</p>
                </div>

                <p role="status">
                  {stages[
                    selected.progress?.stage ?? ""
                  ] ?? statuses[selected.status]}

                  {selected.status !== "queued" &&
                    ` · ${
                      selected.progress?.candidatesFound ?? 0
                    } candidate URLs · ${
                      selected.progress?.pagesFetched ?? 0
                    } pages retrieved · ${
                      selected.progress?.pagesCompleted ?? 0
                    } pages processed · ${
                      selected.progress?.sectionsRead ?? 0
                    } sections read`}
                </p>

                {selected.error && (
                  <p className="error-message">
                    {selected.error}
                  </p>
                )}

                {profile && (
                  <>
                    <p className={styles.notice}>
                      {active
                        ? "Collection is continuing. Evidence updates as sources finish."
                        : "Web claims are pending review."}

                      {profile.collection?.incomplete &&
                        " Additional sources or unresolved evidence remain."}
                    </p>

                    <div className="table-scroll">
                      <table>
                        <caption className="sr-only">
                          Researcher evidence fields
                        </caption>

                        <thead>
                          <tr>
                            <th scope="col">Field</th>
                            <th scope="col">Evidence</th>
                          </tr>
                        </thead>

                        <tbody>
                          {fields.map(([key, label]) => {
                            const claims = evidence.flatMap(
                              (source) =>
                                source.identity === "likely"
                                  ? source.claims
                                      .filter(
                                        (claim) =>
                                          claim.field === key,
                                      )
                                      .map((claim) => ({
                                        source,
                                        claim,
                                      }))
                                  : [],
                            );

                            return (
                              <tr key={key}>
                                <th scope="row">{label}</th>

                                <td>
                                  {!claims.length ? (
                                    <span className="muted">
                                      {active
                                        ? "Evidence not yet available"
                                        : "No attributed evidence found"}
                                    </span>
                                  ) : (
                                    <ul className={styles.claims}>
                                      {claims.map(
                                        (
                                          { source, claim },
                                          index,
                                        ) => (
                                          <li
                                            key={`${source.url}:${index}`}
                                          >
                                            <p>{claim.value}</p>

                                            <span className="cell-detail">
                                              {claim.temporalStatus}
                                            </span>

                                            <details>
                                              <summary>
                                                Supporting evidence
                                              </summary>

                                              <blockquote>
                                                {claim.quote}
                                              </blockquote>

                                              <SourceLink
                                                url={source.url}
                                                title={source.title}
                                              />
                                            </details>
                                          </li>
                                        ),
                                      )}
                                    </ul>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <section>
                      <h3>Publication evidence</h3>

                      <p>
                        {publications?.identity ?? "Unavailable"}
                        {" · "}
                        {publications?.worksRead ??
                          publications?.works?.length ??
                          0}
                        {" "}works retrieved

                        {publications?.worksAvailable !==
                          undefined &&
                          ` of ${publications.worksAvailable}`}
                      </p>

                      {publications?.reason && (
                        <p>{publications.reason}</p>
                      )}

                      <details>
                        <summary>View publications</summary>

                        <ul className={styles.sources}>
                          {publications?.works?.map(
                            (work) => (
                              <li key={work.id}>
                                <SourceLink
                                  url={work.sourceUrl}
                                  title={work.title}
                                />
                                {" · "}
                                {work.year}
                              </li>
                            ),
                          )}
                        </ul>
                      </details>
                    </section>

                    <section>
                      <h3>Source coverage</h3>

                      <ul className={styles.sources}>
                        {evidence.map((source) => (
                          <li key={source.url}>
                            <SourceLink
                              url={source.url}
                              title={source.title}
                            />

                            <p className="muted">
                              {source.identity}
                              {" · "}
                              {source.identityReason}
                            </p>

                            {source.extractionCoverage && (
                              <p>
                                {
                                  source.extractionCoverage
                                    .sectionsRead
                                }
                                {" "}of{" "}
                                {
                                  source.extractionCoverage
                                    .sectionsTotal
                                }
                                {" "}sections read
                                {" · "}
                                {
                                  source.extractionCoverage
                                    .totalCharacters
                                }
                                {" "}characters retained
                              </p>
                            )}

                            {Boolean(
                              source.candidateClaims?.length,
                            ) && (
                              <details>
                                <summary>
                                  Claims requiring identity review
                                </summary>

                                <ul>
                                  {source.candidateClaims?.map(
                                    (claim, index) => (
                                      <li key={index}>
                                        <p>
                                          {claim.field}
                                          {" · "}
                                          {claim.value}
                                        </p>

                                        <blockquote>
                                          {claim.quote}
                                        </blockquote>
                                      </li>
                                    ),
                                  )}
                                </ul>
                              </details>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>

                    {Boolean(
                      profile.warnings?.length,
                    ) && (
                      <section>
                        <h3>Collection warnings</h3>

                        <ul>
                          {profile.warnings?.map(
                            (warning, index) => (
                              <li key={index}>
                                {warning}
                              </li>
                            ),
                          )}
                        </ul>
                      </section>
                    )}

                    <details>
                      <summary>Performance details</summary>

                      <p>
                        Elapsed collection time
                        {" · "}
                        {(
                          (profile.timings?.elapsedMs ?? 0) /
                          1000
                        ).toFixed(1)}
                        {" "}seconds
                      </p>

                      <p>
                        Queue and request times are per
                        operation. Concurrent durations overlap.
                      </p>

                      <div className="table-scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>Operation</th>
                              <th>Queue wait</th>
                              <th>Provider time</th>
                            </tr>
                          </thead>

                          <tbody>
                            {events
                              .filter(
                                (event) =>
                                  event.type === "provider",
                              )
                              .map((event, index) => (
                                <tr key={index}>
                                  <td>
                                    {event.provider}
                                    {" · "}
                                    {event.label}
                                  </td>

                                  <td>
                                    {(
                                      (event.queueWaitMs ?? 0) /
                                      1000
                                    ).toFixed(1)}
                                    s
                                  </td>

                                  <td>
                                    {(
                                      (event.requestMs ?? 0) /
                                      1000
                                    ).toFixed(1)}
                                    s
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>

                      <p>
                        {
                          events.filter(
                            (event) =>
                              event.type === "cache_hit",
                          ).length
                        }
                        {" "}cache hits
                        {" · "}
                        {
                          events.filter(
                            (event) =>
                              event.type === "request_shared",
                          ).length
                        }
                        {" "}shared requests
                      </p>
                    </details>
                  </>
                )}
              </section>
            )
          )}
        </div>
      )}
    </div>
  );
}