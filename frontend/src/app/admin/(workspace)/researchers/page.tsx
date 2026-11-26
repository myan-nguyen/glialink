import { ResearcherUpload } from "../../../../components/ResearcherUpload";
import styles from "../../../../components/AdminShell.module.css";

export default function ResearchersPage() {
  return (
    <>
      <header className={styles.pageHeader}>
        <h1>Researchers</h1>

        <p>
          Upload a roster, collect researcher profiles,
          and inspect the evidence used for matching.
        </p>
      </header>

      <ResearcherUpload />
    </>
  );
}