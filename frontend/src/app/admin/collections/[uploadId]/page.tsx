import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { CollectionViewer } from "../../../../components/CollectionViewer";
import { requireAdmin } from "../../session";

type Props = {
  params: Promise<{ uploadId: string }>;
};

export default async function CollectionPage({ params }: Props) {
  await requireAdmin();

  const { uploadId } = await params;

  if (!z.string().uuid().safeParse(uploadId).success) {
    notFound();
  }

  return (
    <>
      <header className="site-header">
        <Link className="wordmark" href="/">glialink</Link>
        <Link className="text-link" href="/admin">
          Upload another roster
        </Link>
      </header>

      <main className="workspace-main">
        <div className="workspace-heading">
          <h1>Profile collection</h1>
          <p className="muted">
            Track collection and inspect the evidence found for each researcher.
          </p>
        </div>

        <CollectionViewer uploadId={uploadId} />
      </main>
    </>
  );
}