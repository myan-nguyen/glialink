import type { ReactNode } from "react";
import { AdminShell } from "../../../components/AdminShell";
import { requireAdmin } from "../../../app/admin/session";

export default async function AdminWorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireAdmin();

  return (
    <AdminShell>
      {children}
    </AdminShell>
  );
}