import { requireEmployee } from "@/lib/auth";
import { guardPermission } from "@/lib/adminGuard";
import { KnowledgeCenter } from "@/components/knowledge/KnowledgeCenter";
import { loadKnowledgeCenter, type KnowledgeCenterData } from "@/lib/knowledge/data";
import { ensureSlugs, loadPlatform, type PlatformData } from "@/lib/knowledge/platformData";
import { prisma } from "@/lib/prisma";

export default async function KnowledgePage() {
  await requireEmployee("ADMIN");
  const guard = await guardPermission("pages.publish");
  let data: KnowledgeCenterData | null = null;
  let platform: PlatformData | null = null;
  let picks = { services: [] as { slug: string; nameEn: string }[], places: [] as { id: string; nameEn: string; emirate: string }[] };
  try {
    // Entries from before the platform get their page address here, once.
    await ensureSlugs();
    [data, platform] = await Promise.all([loadKnowledgeCenter(), loadPlatform({ page: 1, pageSize: 25 })]);
    const [services, places] = await Promise.all([
      prisma.servicePage.findMany({ where: { published: true }, orderBy: { displayOrder: "asc" }, select: { slug: true, nameEn: true } }),
      prisma.place.findMany({ orderBy: [{ nameEn: "asc" }], select: { id: true, nameEn: true, emirate: { select: { nameEn: true } } }, take: 1000 }).catch(() => []),
    ]);
    picks = { services, places: places.map((p) => ({ id: p.id, nameEn: p.nameEn, emirate: p.emirate.nameEn })) };
  } catch (error) {
    // The two Knowledge Center tables are created by `prisma db push`; until then say so instead of showing an error page.
    // P2022: a column of the new knowledge platform is not there yet.
    if (!(error && typeof error === "object" && "code" in error && (error.code === "P2021" || error.code === "P2022"))) throw error;
  }
  return (
    <div className="px-4 pb-10 pt-6 sm:px-6">
      <h1 className="text-3xl font-bold text-[#10163a]">AI Knowledge Center</h1>
      <p className="mt-1 text-sm text-[#6b7399]">Everything about Osta that assistants and customers can rely on</p>
      {data && platform ? (
        <KnowledgeCenter data={data} platform={platform} picks={picks} canPublish={guard.ok} />
      ) : (
        <p className="mt-6 rounded-3xl bg-white p-6 text-sm text-[#10163a] shadow-lg shadow-indigo-900/5">The database tables or columns for this screen are not there yet. Run <code className="rounded bg-slate-100 px-1.5 py-0.5">npx prisma db push</code>, then reload.</p>
      )}
    </div>
  );
}
