import {
  opportunityColumns,
  type OpportunityData,
} from "../../lib/opportunity-csv";

import styles from "./Opportunities.module.css";

function label(value: string) {
  return value
    .replaceAll("_", " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

export function OpportunityDetails({
  data,
}: {
  data: OpportunityData;
}) {
  const columns = [
    ...opportunityColumns,
    ...Object.keys(data).filter(
      (key) => !opportunityColumns.some((column) => column === key),
    ),
  ];

  return (
    <details className={styles.details}>
      <summary>View all fields</summary>

      <dl className={styles.fields}>
        {columns.map((column) => (
          <div key={column}>
            <dt>{label(column)}</dt>

            <dd>
              {["source_url", "supporting_url"].includes(column) &&
              /^https?:\/\//i.test(data[column] ?? "") ? (
                <a
                  className={styles.link}
                  href={data[column]}
                  target="_blank"
                  rel="noreferrer"
                >
                  {data[column]}
                </a>
              ) : (
                data[column] || "—"
              )}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}