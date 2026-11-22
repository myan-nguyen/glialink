import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="site-header">
      <Link className="wordmark" href="/" aria-label="Glialink home">
        glialink
      </Link>

      <nav className="site-navigation" aria-label="Main navigation">
        <Link href="/#about">About</Link>
        <Link className="button button-small" href="/admin">
          Admin
        </Link>
      </nav>
    </header>
  );
}