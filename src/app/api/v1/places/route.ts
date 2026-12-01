import { apiSuccess, corsPreflight } from "@/lib/apiResponse";
import { isNotReady, loadPublishedList } from "@/lib/places/publicData";

export function OPTIONS() {
  return corsPreflight();
}

// Every area page on the website, for its list of areas and its sitemap. Drafts never leave the admin.
export async function GET() {
  try {
    return apiSuccess(await loadPublishedList());
  } catch (e) {
    if (isNotReady(e)) return apiSuccess([]);
    throw e;
  }
}
