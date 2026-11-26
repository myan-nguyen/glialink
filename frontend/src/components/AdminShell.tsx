"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { leaveDemo } from "../app/admin/session";
import styles from "./AdminShell.module.css";

const navigation = [
  {
    href: "/admin/researchers",
    label: "Researchers",
  },
  {
    href: "/admin/opportunities",
    label: "Opportunities",
  },
  {
    href: "/admin/matching",
    label: "Matching",
  },
];

function isActive(pathname: string, href: string) {
  if (
    href === "/admin/researchers" &&
    pathname.startsWith("/admin/collections/")
  ) {
    return true;
  }

  return (
    pathname === href ||
    pathname.startsWith(`${href}/`)
  );
}

export function AdminShell({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const menuOpen = openPath === pathname;

  function closeMenu() {
    setOpenPath(null);
  }

  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#admin-content">
        Skip to content
      </a>

      <aside className={styles.sidebar}>
        <div className={styles.sidebarHeader}>
          <Link
            className={styles.wordmark}
            href="/"
            onClick={closeMenu}
          >
            glialink
          </Link>

          <button
            className={styles.menuButton}
            type="button"
            aria-expanded={menuOpen}
            aria-controls="admin-navigation-panel"
            onClick={() =>
              setOpenPath(menuOpen ? null : pathname)
            }
          >
            {menuOpen ? "Close menu" : "Menu"}
          </button>
        </div>

        <div
          id="admin-navigation-panel"
          className={styles.sidebarBody}
          data-open={menuOpen}
        >
          <nav aria-label="Admin navigation">
            <ul className={styles.navigation}>
              {navigation.map((item) => {
                const active = isActive(
                  pathname,
                  item.href,
                );

                return (
                  <li key={item.href}>
                    <Link
                      className={styles.navigationLink}
                      href={item.href}
                      aria-current={
                        active ? "page" : undefined
                      }
                      onClick={closeMenu}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className={styles.sidebarFooter}>
            <Link
              className={styles.footerLink}
              href="/"
              onClick={closeMenu}
            >
              View public site
            </Link>

            <form action={leaveDemo}>
              <button
                className={styles.signOut}
                type="submit"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </aside>

      <main
        id="admin-content"
        className={styles.content}
        tabIndex={-1}
      >
        {children}
      </main>
    </div>
  );
}