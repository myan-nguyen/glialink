"use client";

import { useEffect, useState } from "react";
import {
  getCollection,
  type CollectionRun,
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

const statusLabels: Record<CollectionRun["status"], string> = {
  queued: "Queued",
  running: "Collecting",
  ready: "Collected",
  review: "Collected · review needed",
  failed: "Failed",
};

function isFinished(run: CollectionRun) {
  return ["ready", "review", "failed"].includes(run.status);
}

function safeUrl(value: string) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function SourceLink({
  url,
  title,
}: {
  url: string;
  title?: string | null;
}) {
  const href = safeUrl(url);

  if (!href) return <span>Source URL unavailable</span>;

  return (
    <a
      className="text-link"
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      {title || new URL(href).hostname}
    </a>
  );
}

export function CollectionViewer({ uploadId }: { uploadId: string }) {
  const [runs, setRuns] = useState<CollectionRun[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function refresh() {
      try {
        const result = await getCollection(uploadId);

        if (cancelled) return;

        setRuns(result);
        setLoaded(true);
        setError("");

        if (result.length === 0 || result.some((run) => !isFinished(run))) {
          timer = setTimeout(refresh, 3000);
        }
      } catch {
        if (cancelled) return;

        setError("Could not refresh progress. Retrying shortly.");
        timer = setTimeout(refresh, 5000);
      }
    }

    void refresh();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [uploadId]);

  const finished = runs.filter(isFinished).length;
  const failed = runs.filter((run) => run.status === "failed").length;
  const collected = finished - failed;
  const percent = runs.length
    ? Math.round((finished / runs.length) * 100)
    : 0;

  const selected =
    runs.find((run) => run.id === selectedId) ?? runs[0];

  const evidence = selected?.profile?.webEvidence ?? [];
  const publications = selected?.profile?.publications;

  if (!loaded && !error) {
    return <p role="status">Loading collection…</p>;
  }

  return (
    <div className={styles.viewer}>
      {error && <p className="error-message" role="alert">{error}</p>}

      <section className={styles.progressPanel} aria-label="Collection progress">
        <div className={styles.progressHeading}>
          <h2>
            {runs.length > 0 && finished === runs.length
              ? "Collection finished"
              : "Collection in progress"}
          </h2>
          <strong>{percent}%</strong>
        </div>

        <progress
          className={styles.progress}
          value={finished}
          max={Math.max(runs.length, 1)}
          aria-label="Researchers finished"
        />

        <p className="muted" role="status">
          {finished} of {runs.length} finished · {collected} collected · {failed} failed
        </p>

        {runs.length === 0 && (
          <p>No submitted records were found for this upload.</p>
        )}
      </section>

      {runs.length > 0 && (
        <div className={styles.layout}>
          <section aria-labelledby="researcher-list-heading">
            <h2 id="researcher-list-heading" className={styles.sectionTitle}>
              Researchers
            </h2>

            <ul className={styles.researchers}>
              {runs.map((run) => (
                <li key={run.id}>
                  <button
                    type="button"
                    className={styles.researcher}
                    aria-pressed={selected?.id === run.id}
                    onClick={() => setSelectedId(run.id)}
                  >
                    <strong>{run.name}</strong>
                    <span>{run.institution}</span>
                    <span>{statusLabels[run.status]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {selected && (
            <section className={styles.details} aria-labelledby="profile-heading">
              <div>
                <h2 id="profile-heading">{selected.name}</h2>
                <p className="muted">{selected.institution}</p>
                <p>{statusLabels[selected.status]}</p>
              </div>

              {selected.status === "queued" && (
                <p>Waiting for the profile worker to begin.</p>
              )}

              {selected.status === "running" && (
                <p role="status">
                  Finding sources and collecting evidence. Results appear when
                  this researcher’s collection finishes.
                </p>
              )}

              {selected.error && (
                <p className="error-message">{selected.error}</p>
              )}

              {selected.profile && (
                <>
                  <p className={styles.notice}>
                    Web claims are pending review. Empty fields mean this run
                    found no usable evidence for that field.
                  </p>

                  <div className="table-scroll">
                    <table>
                      <caption className="sr-only">
                        Extracted fields for {selected.name}
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Field</th>
                          <th scope="col">Extracted evidence</th>
                        </tr>
                      </thead>
                      <tbody>
                        {fields.map(([key, label]) => {
                          const claims = evidence.flatMap((source) =>
                            source.identity === "likely"
                              ? source.claims
                                  .filter((claim) => claim.field === key)
                                  .map((claim) => ({ claim, source }))
                              : [],
                          );

                          return (
                            <tr key={key}>
                              <th scope="row">{label}</th>
                              <td>
                                {claims.length === 0 ? (
                                  <span className="muted">No evidence found</span>
                                ) : (
                                  <ul className={styles.claims}>
                                    {claims.map(({ claim, source }, index) => (
                                      <li key={`${source.url}:${index}`}>
                                        <p>{claim.value}</p>
                                        <span className="cell-detail">
                                          {claim.temporalStatus}
                                        </span>
                                        <details>
                                          <summary>Supporting evidence</summary>
                                          <blockquote>{claim.quote}</blockquote>
                                          <SourceLink
                                            url={source.url}
                                            title={source.title}
                                          />
                                        </details>
                                      </li>
                                    ))}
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
                    <p className="muted">
                      Identity assessment · {publications?.identity ?? "Unavailable"}
                    </p>
                    {publications?.reason && <p>{publications.reason}</p>}
                    <p>
                      {publications?.worksRead ?? publications?.works?.length ?? 0}
                      {" "}works retrieved
                      {publications?.worksAvailable !== undefined &&
                        ` of ${publications.worksAvailable} available`}
                    </p>

                    <details>
                      <summary>View retrieved publications</summary>
                      <ul className={styles.publications}>
                        {(publications?.works ?? []).map((work) => (
                          <li key={work.id}>
                            <SourceLink url={work.sourceUrl} title={work.title} />
                            {work.year && <span> · {work.year}</span>}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </section>

                  <section>
                    <h3>Source assessments</h3>
                    <ul className={styles.sources}>
                      {evidence.map((source, index) => (
                        <li key={`${source.url}:${index}`}>
                          <SourceLink url={source.url} title={source.title} />
                          <p className="muted">
                            {source.identity} · {source.identityReason}
                          </p>
                        </li>
                      ))}
                    </ul>
                    {evidence.length === 0 && <p>No web sources were saved.</p>}
                  </section>

                  {(selected.profile.warnings?.length ?? 0) > 0 && (
                    <section>
                      <h3>Collection warnings</h3>
                      <ul>
                        {selected.profile.warnings?.map((warning, index) => (
                          <li key={index}>{warning}</li>
                        ))}
                      </ul>
                    </section>
                  )}
                </>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}