import { requireEmployee } from "@/lib/auth";
import { guardPermission } from "@/lib/adminGuard";
import { PlaceManager } from "@/components/places/PlaceManager";
import { isMissingTable, loadBoard, type Board } from "@/lib/places/data";
import { isNotReady } from "@/lib/places/publicData";

export default async function LocationManagerPage() {
  await requireEmployee("ADMIN");
  const [edit, publish] = await Promise.all([guardPermission("locations.edit"), guardPermission("locations.publish")]);
  let board: Board | null = null;
  try {
    board = await loadBoard();
  } catch (error) {
    // The two Location Manager tables are created by `prisma db push`; until then say so instead of showing an error page.
    if (!isMissingTable(error) && !isNotReady(error)) throw error;
  }
  return (
    <div className="px-4 pb-10 pt-6 sm:px-6">
      <h1 className="text-3xl font-bold text-[#10163a]">Location Manager</h1>
      <p className="mt-1 text-sm text-[#6b7399]">Emirates, areas and compounds. A new place gets its page at once, as “Coming soon” and hidden from Google, until you publish it.</p>
      {board ? (
        <PlaceManager board={board} canEdit={edit.ok} canPublish={publish.ok} siteUrl={(process.env.SITE_URL ?? "").replace(/\/$/, "")} />
      ) : (
        <p className="mt-6 rounded-3xl bg-white p-6 text-sm text-[#10163a] shadow-lg shadow-indigo-900/5">The database is not ready for this screen yet. Run <code className="rounded bg-slate-100 px-1.5 py-0.5">npx prisma db push</code>, then reload.</p>
      )}
    </div>
  );
}
