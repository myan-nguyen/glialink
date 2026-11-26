"use client";

import { useRef, useState, type ChangeEvent } from "react";

import { importOpportunities } from "../../app/admin/opportunities-import/actions";
import {
  maxCsvBytes,
  opportunityTemplate,
  parseOpportunityCsv,
  type OpportunityRow,
} from "../../lib/opportunity-csv";

import { OpportunityDetails } from "./OpportunityDetails";
import styles from "./Opportunities.module.css";

export function OpportunityImport({
  onImported,
}: {
  onImported: (count: number) => void;
}) {
  const version = useRef(0);
  const importIds = useRef(new Map<string, string>());

  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<OpportunityRow[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [page, setPage] = useState(0);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = "";

    if (!chosen) return;

    const current = ++version.current;

    setFile(null);
    setRows([]);
    setSelected(new Set());
    setPage(0);
    setSaved(false);
    setError("");
    importIds.current.clear();

    if (chosen.size > maxCsvBytes) {
      setReading(false);
      setError("Choose a CSV smaller than 750 KB.");
      return;
    }

    setReading(true);

    try {
      const parsed = parseOpportunityCsv(await chosen.text());

      if (current !== version.current) return;

      setRows(parsed);
      setFile(chosen);
    } catch (cause) {
      if (current === version.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not read CSV.",
        );
      }
    } finally {
      if (current === version.current) {
        setReading(false);
      }
    }
  }

  function toggle(record: number) {
    setSelected((previous) => {
      const next = new Set(previous);

      if (next.has(record)) {
        next.delete(record);
      } else {
        next.add(record);
      }

      return next;
    });
  }

  async function save() {
    if (!file || !selected.size || saving || saved) return;

    setSaving(true);
    setError("");

    const records = [...selected].sort((left, right) => left - right);
    const selectionKey = records.join(",");

    let importId = importIds.current.get(selectionKey);

    if (!importId) {
      importId = crypto.randomUUID();
      importIds.current.set(selectionKey, importId);
    }

    const form = new FormData();

    form.set("file", file);
    form.set("importId", importId);
    form.set("selectedRecords", JSON.stringify(records));

    try {
      const result = await importOpportunities(form);

      setSaved(true);
      onImported(result.saved);
    } catch {
      setError(
        "Import failed. Check the server terminal, then retry this selection.",
      );
    } finally {
      setSaving(false);
    }
  }

  const valid = rows.filter((row) => !row.issues.length);
  const allSelected = valid.length > 0 && selected.size === valid.length;
  const pages = Math.ceil(rows.length / 25);
  const visible = rows.slice(page * 25, (page + 1) * 25);

  return (
    <div className={styles.stack}>
      <div className={styles.toolbar}>
        <h2>Upload opportunities</h2>

        <a
          className={styles.link}
          download="glialink-opportunities.csv"
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(
            opportunityTemplate,
          )}`}
        >
          Download template
        </a>
      </div>

      <div className={styles.upload}>
        <label htmlFor="opportunity-file">Opportunity CSV</label>

        <input
          id="opportunity-file"
          type="file"
          accept=".csv,text/csv"
          disabled={saving}
          onChange={chooseFile}
          aria-describedby="opportunity-file-help"
        />

        <p id="opportunity-file-help" className={styles.muted}>
          Required · opportunity_id, opportunity_name, provider, source_url
        </p>
      </div>

      {reading && <p role="status">Reading CSV…</p>}

      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}

      {rows.length > 0 && (
        <>
          <div className={styles.toolbar}>
            <p role="status">
              {file?.name} · {rows.length} records ·{" "}
              {rows.length - valid.length} need correction ·{" "}
              {selected.size} selected
            </p>

            <label className={styles.checkbox}>
              <input
                type="checkbox"
                checked={allSelected}
                disabled={saving || saved || !valid.length}
                ref={(element) => {
                  if (element) {
                    element.indeterminate =
                      selected.size > 0 && !allSelected;
                  }
                }}
                onChange={() =>
                  setSelected(
                    allSelected
                      ? new Set()
                      : new Set(valid.map((row) => row.record)),
                  )
                }
              />

              Select all valid records
            </label>
          </div>

          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Select</th>
                  <th>Opportunity</th>
                  <th>Provider</th>
                  <th>Deadline</th>
                  <th>Import check</th>
                </tr>
              </thead>

              <tbody>
                {visible.map((row) => (
                  <tr key={row.record}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selected.has(row.record)}
                        disabled={
                          saving || saved || Boolean(row.issues.length)
                        }
                        onChange={() => toggle(row.record)}
                        aria-label={
                          `Select record ${row.record}, ` +
                          row.data.opportunity_name
                        }
                      />
                    </td>

                    <td>
                      <strong>
                        {row.data.opportunity_name || "Missing name"}
                      </strong>

                      <span className={styles.secondary}>
                        {row.data.opportunity_id} ·{" "}
                        {row.data.opportunity_type}
                      </span>

                      <OpportunityDetails data={row.data} />
                    </td>

                    <td>{row.data.provider}</td>

                    <td>{row.data.deadline || "Unspecified"}</td>

                    <td>
                      {row.issues.length ? (
                        <ul className={styles.error}>
                          {row.issues.map((issue) => (
                            <li key={issue}>{issue}</li>
                          ))}
                        </ul>
                      ) : (
                        "Ready"
                      )}

                      {row.warnings.length > 0 && (
                        <ul className={styles.muted}>
                          {row.warnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pages > 1 && (
            <nav
              className={styles.pagination}
              aria-label="CSV preview pages"
            >
              <button
                className="button button-secondary"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </button>

              <span>
                Page {page + 1} of {pages}
              </span>

              <button
                className="button button-secondary"
                disabled={page + 1 >= pages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </nav>
          )}

          <div className={styles.actions}>
            <button
              className="button"
              type="button"
              disabled={saving || saved || !selected.size}
              onClick={save}
            >
              {saving
                ? "Importing…"
                : saved
                  ? "Imported"
                  : `Import ${selected.size} selected`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}