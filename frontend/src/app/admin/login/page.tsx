import { notFound } from "next/navigation";
import { SiteHeader } from "../../../components/SiteHeader";
import { enterDemo } from "../session";

export default function AdminLoginPage() {
  if (process.env.NODE_ENV !== "development") notFound();

  return (
    <>
      <SiteHeader />
      <main className="login-main">
        <div className="login-panel">
          <h1>Glialink admin</h1>
          <p className="muted">
            Open the local workspace to collect researcher profiles.
          </p>
          <form action={enterDemo}>
            <button className="button" type="submit">
              Enter demo workspace
            </button>
          </form>
        </div>
      </main>
    </>
  );
}