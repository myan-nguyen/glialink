"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { queueProfileRuns } from "../app/admin/collect";
import {
  csvTemplate,
  parseResearcherCsv,
  type ResearcherRow,
} from "../lib/researcher-csv";
import Link from "next/link";
import { useRouter } from "next/navigation";

const pageSize = 25;

export function ResearcherUpload() {
  const readVersion = useRef(0);
  const uploadId = useRef("");

  const [rows, setRows] = useState<ResearcherRow[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [filename, setFilename] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(0);
  const [queueing, setQueueing] = useState(false);
  const [queueMessage, setQueueMessage] = useState("");

  const router = useRouter();
  const [submittedUpload, setSubmittedUpload] = useState("");     

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    const version = ++readVersion.current;
    uploadId.current = crypto.randomUUID();

    setFilename(file.name);
    setRows([]);
    setSelected(new Set());
    setError("");
    setQueueMessage("");
    setPage(0);
    setLoading(true);

    try {
      const parsed = parseResearcherCsv(await file.text());

      if (version === readVersion.current) setRows(parsed);
    } catch (cause) {
      if (version === readVersion.current) {
        setError(
          cause instanceof Error ? cause.message : "Could not read the file.",
        );
      }
    } finally {
      if (version === readVersion.current) setLoading(false);
    }
  }

  function toggleRow(id: number) {
    setSelected((previous) => {
      const next = new Set(previous);

      if (next.has(id)) next.delete(id);
      else next.add(id);

      return next;
    });
  }

  const validRows = rows.filter((row) => row.issues.length === 0);
  const allSelected =
    validRows.length > 0 && selected.size === validRows.length;
  const pageCount = Math.ceil(rows.length / pageSize);
  const visibleRows = rows.slice(page * pageSize, (page + 1) * pageSize);

  function toggleAll() {
    setSelected(
      allSelected ? new Set() : new Set(validRows.map((row) => row.id)),
    );
  }

  async function collectSelected() {
    const selectedRows = rows
        .filter((row) => selected.has(row.id) && row.issues.length === 0)
        .map(({ id, researcher }) => ({ id, researcher }));

    if (!selectedRows.length || queueing) return;

    const currentUpload = uploadId.current;
    let confirmed = 0;

    setQueueing(true);
    setQueueMessage("");
    setSubmittedUpload("");

    try {
        for (let index = 0; index < selectedRows.length; index += 100) {
        const result = await queueProfileRuns({
            uploadId: currentUpload,
            rows: selectedRows.slice(index, index + 100),
        });

        confirmed += result.added + result.existing;
        setSubmittedUpload(currentUpload);
        }

        router.push(`/admin/collections/${currentUpload}`);
    } catch {
        setQueueMessage(
        `${confirmed} records confirmed submitted. Retry this selection to submit any remaining records.`,
        );
    } finally {
        setQueueing(false);
    }
    }

  return (
    <section aria-labelledby="upload-heading">
      <div className="workspace-section-heading">
        <div>
          <h2 id="upload-heading">Upload researchers</h2>
          <p className="muted">
            Include full_name and institution. Custom sources are optional.
          </p>
        </div>

        <a
          className="text-link"
          download="glialink-researchers.csv"
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(csvTemplate)}`}
        >
          Download CSV template
        </a>
      </div>

      <div className="upload-panel">
        <label htmlFor="researcher-file">Choose a researcher CSV</label>
        <input
          id="researcher-file"
          type="file"
          accept=".csv,text/csv"
          disabled={queueing}
          onChange={handleFileChange}
          aria-describedby="upload-help"
        />
        <p id="upload-help" className="muted">
          Select researchers to discover their profiles and collect research
          evidence. Submitted jobs continue after you leave this page.
        </p>
      </div>

      {loading && <p role="status">Reading {filename}…</p>}
      {error && <p className="error-message" role="alert">{error}</p>}

      {rows.length > 0 && (
        <div className="roster">
          <div className="roster-toolbar">
            <div>
              <h3>{filename}</h3>
              <p className="muted" role="status">
                {rows.length} records · {rows.length - validRows.length} need
                correction · {selected.size} selected
              </p>
            </div>

            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={allSelected}
                disabled={queueing || validRows.length === 0}
                ref={(element) => {
                  if (element) {
                    element.indeterminate = selected.size > 0 && !allSelected;
                  }
                }}
                onChange={toggleAll}
              />
              Select all {validRows.length} valid researchers
            </label>
          </div>

          <div className="table-scroll">
            <table>
              <caption className="sr-only">Researcher import preview</caption>
              <thead>
                <tr>
                  <th scope="col">Select</th>
                  <th scope="col">Researcher</th>
                  <th scope="col">Institution</th>
                  <th scope="col">Custom source</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select record ${row.id}, ${row.researcher.full_name}`}
                        checked={selected.has(row.id)}
                        disabled={queueing || row.issues.length > 0}
                        onChange={() => toggleRow(row.id)}
                      />
                    </td>
                    <td>
                      <strong>
                        {row.researcher.full_name || "Missing name"}
                      </strong>
                      <span className="cell-detail">
                        {row.researcher.department}
                      </span>
                    </td>
                    <td>{row.researcher.institution || "Missing institution"}</td>
                    <td className="source-cell">
                      {row.researcher.custom_source_url ||
                        "Discover automatically"}
                    </td>
                    <td>
                      {row.issues.length > 0 ? (
                        <ul className="row-issues">
                          {row.issues.map((issue) => (
                            <li key={issue}>{issue}</li>
                          ))}
                        </ul>
                      ) : (
                        <span className="ready-label">Ready to collect</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pageCount > 1 && (
            <nav className="pagination" aria-label="Researcher pages">
              <button
                className="button button-secondary"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </button>
              <span>Page {page + 1} of {pageCount}</span>
              <button
                className="button button-secondary"
                disabled={page + 1 >= pageCount}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </nav>
          )}

          <div>
            <button
              type="button"
              className="button"
              disabled={queueing || selected.size === 0}
              onClick={collectSelected}
            >
              {queueing
                ? "Queuing profiles…"
                : `Collect ${selected.size} selected`}
            </button>
            <p className="muted" role="status">{queueMessage}</p>
            {submittedUpload && (
            <Link
                className="text-link"
                href={`/admin/collections/${submittedUpload}`}
            >
                View submitted profiles
            </Link>
            )}
          </div>
        </div>
      )}
    </section>
  );
}