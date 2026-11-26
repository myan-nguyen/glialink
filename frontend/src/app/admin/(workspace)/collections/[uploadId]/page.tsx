import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "../../../../../app/admin/session";
import { CollectionViewer } from "../../../../../components/CollectionViewer";
import styles from "../../../../../components/AdminShell.module.css";

export default async function CollectionPage({
  params,
}: {
  params: Promise<{ uploadId: string }>;
}) {
  await requireAdmin();

  const { uploadId } = await params;

  if (
    !z.string().uuid().safeParse(uploadId).success
  ) {
    notFound();
  }

  return (
    <>
      <header className={styles.pageHeader}>
        <Link
          className={styles.backLink}
          href="/admin/researchers"
        >
          ← Researchers
        </Link>

        <h1>Profile collection</h1>

        <p>
          Inspect sources and evidence as collection
          progresses.
        </p>
      </header>

      <CollectionViewer uploadId={uploadId} />
    </>
  );
}