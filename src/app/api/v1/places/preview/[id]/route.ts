import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiError, apiSuccess, corsPreflight } from "@/lib/apiResponse";
import { verifyPreviewToken } from "@/lib/cms/pageRules";
import { loadPreviewPlace } from "@/lib/places/publicData";
import { placePath } from "@/lib/places/places";

export function OPTIONS() {
  return corsPreflight();
}

// The saved draft, only with a short-lived link made in the admin for this place.
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!verifyPreviewToken(`place:${id}`, request.nextUrl.searchParams.get("token") ?? "")) return apiError("forbidden", "Preview link is invalid or has expired.", 403);
  const row = await prisma.place.findUnique({ where: { id }, include: { emirate: { select: { slug: true } }, parent: { select: { slug: true } } } });
  const page = row ? await loadPreviewPlace(id, placePath(row.emirate.slug, row.slug, row.parent?.slug)) : null;
  return page ? apiSuccess({ page }) : apiError("not_found", "Place not found.", 404);
}
