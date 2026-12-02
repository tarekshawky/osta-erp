import { NextRequest } from "next/server";
import { apiSuccess, corsPreflight } from "@/lib/apiResponse";
import { loadCategory, loadEntry, loadIndex, loadSearch, loadSitemap } from "@/lib/knowledge/publicPages";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflight();
}

const KEY = /^[a-z0-9؀-ۿ-]{1,160}$/u;

// The public Knowledge Center pages, one view per call: index, category, entry, search, sitemap. Public and unauthenticated, and it
// answers only with entries that are published, checked, complete and marked Public. Every "not there" answer is a 200 with
// notFound, as for the other public pages: the website caches these answers, and must never keep a removed page alive.
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const view = q.get("view") ?? "index";
  try {
    let data: unknown = null;
    if (view === "index") data = await loadIndex();
    else if (view === "category" && KEY.test(q.get("key") ?? "")) data = await loadCategory(q.get("key")!, q.get("page"));
    else if (view === "entry" && KEY.test(q.get("section") ?? "") && KEY.test(q.get("slug") ?? "")) data = await loadEntry(q.get("section")!, q.get("slug")!);
    else if (view === "search") data = await loadSearch(q.get("q") ?? "", q.get("page"));
    else if (view === "sitemap") data = await loadSitemap();
    return apiSuccess(data ?? { notFound: true });
  } catch (error) {
    // Before "prisma db push" has added the new columns.
    if (error && typeof error === "object" && "code" in error && (error.code === "P2021" || error.code === "P2022")) return apiSuccess({ notFound: true });
    throw error;
  }
}
