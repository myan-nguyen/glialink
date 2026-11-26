"use client";

import { useState } from "react";

import { OpportunityImport } from "./OpportunityImport";
import { OpportunityCatalog } from "./OpportunityCatalog";
import styles from "./Opportunities.module.css";

export function OpportunityWorkspace() {
  const [view, setView] = useState<"upload" | "catalog">("upload");
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");

  return (
    <div className={styles.workspace}>
      <nav
        className={styles.tabs}
        aria-label="Opportunity workspace"
      >
        <button
          type="button"
          className={styles.tab}
          aria-pressed={view === "upload"}
          onClick={() => setView("upload")}
        >
          Upload CSV
        </button>

        <button
          type="button"
          className={styles.tab}
          aria-pressed={view === "catalog"}
          onClick={() => setView("catalog")}
        >
          Catalog
        </button>
      </nav>

      <p role="status" className={styles.muted}>
        {message}
      </p>

      <div hidden={view !== "upload"}>
        <OpportunityImport
          onImported={(count) => {
            setMessage(
              `${count} opportunities saved to the catalog.`,
            );
            setRevision((value) => value + 1);
            setView("catalog");
          }}
        />
      </div>

      {view === "catalog" && (
        <OpportunityCatalog
          key={revision}
          revision={revision}
        />
      )}
    </div>
  );
}