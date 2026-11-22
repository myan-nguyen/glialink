import Link from "next/link";
import { ResearcherUpload } from "../../components/ResearcherUpload";
import { leaveDemo, requireAdmin } from "./session";

export default async function AdminPage() {
  await requireAdmin();

  return (
    <>
      <header className="site-header">
        <Link className="wordmark" href="/">glialink</Link>
        <form action={leaveDemo}>
          <button
            className="button button-secondary button-small"
            type="submit"
          >
            Sign out
          </button>
        </form>
      </header>

      <main className="workspace-main">
        <div className="workspace-heading">
          <h1>Researcher workspace</h1>
          <p className="muted">
            Import a roster and collect evidence for opportunity matching.
          </p>
        </div>
        <ResearcherUpload />
      </main>
    </>
  );
}