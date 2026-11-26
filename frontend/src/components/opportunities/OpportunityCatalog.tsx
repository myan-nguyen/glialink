"use client";

import { useEffect, useState, type FormEvent } from "react";

import {
  listOpportunities,
  type StoredOpportunity,
} from "../../app/admin/opportunities-import/actions";

import { OpportunityDetails } from "./OpportunityDetails";
import styles from "./Opportunities.module.css";

export function OpportunityCatalog({
  revision,
}: {
  revision: number;
}) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [items, setItems] = useState<StoredOpportunity[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError("");

      try {
        const result = await listOpportunities(query, page);

        if (cancelled) return;

        setItems(result.items);
        setHasMore(result.hasMore);
      } catch {
        if (!cancelled) {
          setError(
            "Could not load opportunities. Check the database setup.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [query, page, revision, refresh]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setPage(0);
    setQuery(input.trim());
    setRefresh((value) => value + 1);
  }

  return (
    <div className={styles.stack}>
      <form className={styles.search} onSubmit={search}>
        <label
          className={styles.srOnly}
          htmlFor="opportunity-search"
        >
          Search stored opportunities
        </label>

        <input
          id="opportunity-search"
          value={input}
          maxLength={200}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Search opportunities, topics, eligibility, or location"
        />

        <button className="button" type="submit">
          Search catalog
        </button>
      </form>

      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}

      {loading ? (
        <p role="status">Loading opportunities…</p>
      ) : (
        !error && (
          <>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Opportunity</th>
                    <th>Provider</th>
                    <th>Availability</th>
                    <th>Deadline</th>
                  </tr>
                </thead>

                <tbody>
                  {items.map((item) => (
                    <tr key={item.opportunity_id}>
                      <td>
                        <strong>
                          {item.data.opportunity_name}
                        </strong>

                        <span className={styles.secondary}>
                          {item.opportunity_id} ·{" "}
                          {item.data.opportunity_type}
                        </span>

                        <OpportunityDetails data={item.data} />
                      </td>

                      <td>
                        {item.data.provider}

                        <span className={styles.secondary}>
                          {item.data.location}
                        </span>
                      </td>

                      <td>{item.data.status || "Unspecified"}</td>

                      <td>{item.data.deadline || "Unspecified"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {!items.length && (
                <p className={styles.empty}>
                  {query
                    ? "No matching opportunities."
                    : "Upload a CSV to add opportunities."}
                </p>
              )}
            </div>

            <nav
              className={styles.pagination}
              aria-label="Catalog pages"
            >
              <button
                className="button button-secondary"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </button>

              <span>Page {page + 1}</span>

              <button
                className="button button-secondary"
                disabled={!hasMore}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </nav>
          </>
        )
      )}
    </div>
  );
}