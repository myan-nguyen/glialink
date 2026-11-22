"use client";

import { useState, type FormEvent } from "react";

const categories = ["All", "Jobs", "Events", "CTR funding"] as const;

type Category = (typeof categories)[number];

export function OpportunitySearch() {
  const [category, setCategory] = useState<Category>("All");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedQuery = query.trim();

    if (!trimmedQuery) {
      setMessage("Enter a research topic, role, institution, or location.");
      return;
    }

    setMessage(
      `Search preview for “${trimmedQuery}” in ${category}. Live results will appear when the opportunity index is connected.`,
    );
  }

  return (
    <section className="opportunity-search" aria-label="Find opportunities">
      <div className="search-categories" aria-label="Opportunity category">
        {categories.map((item) => (
          <button
            key={item}
            className="category-button"
            type="button"
            aria-pressed={category === item}
            onClick={() => {
              setCategory(item);
              setMessage("");
            }}
          >
            {item}
          </button>
        ))}
      </div>

      <form className="search-form" onSubmit={handleSubmit}>
        <span className="search-icon" aria-hidden="true" />

        <div className="search-input-wrap">
          <label className="sr-only" htmlFor="opportunity-query">
            Research topic, role, institution, or location
          </label>

          <input
            id="opportunity-query"
            className="search-input"
            value={query}
            autoComplete="off"
            onChange={(event) => {
              setQuery(event.target.value);
              setMessage("");
            }}
          />

          {!query && (
            <span className="search-prompt" aria-hidden="true">
              a topic, a role, a place…
              <span className="search-caret" />
            </span>
          )}
        </div>

        <button className="button" type="submit">
          Search
        </button>
      </form>

      <p className="search-status" role="status">
        {message}
      </p>
    </section>
  );
}