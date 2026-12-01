import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiSuccess, corsPreflight } from "@/lib/apiResponse";
import { isNotReady, loadPublicPlace } from "@/lib/places/publicData";
import { livePath } from "@/lib/places/publication";

export function OPTIONS() {
  return corsPreflight();
}

export async function GET(request: NextRequest) {
  const path = livePath(request.nextUrl.searchParams.get("path") ?? "");
  if (!/^\/locations(\/[a-z0-9-]+){2,3}$/.test(path)) return apiSuccess({ notFound: true });
  try {
    const page = await loadPublicPlace(path);
    if (page) return apiSuccess({ page });
    const moved = await prisma.cmsRedirect.findUnique({ where: { fromPath: path } });
    if (moved) return apiSuccess({ redirect: moved.toPath });
  } catch (e) {
    if (!isNotReady(e)) throw e;
  }
  // 200 and a flag, as for ordinary pages: the website caches this answer, and would keep serving an unpublished page if
  // the refresh came back as an error.
  return apiSuccess({ notFound: true });
}
