import { prisma } from "@/lib/prisma";
import { loadBranches } from "@/lib/locations/data";
import type { Place } from "@/generated/prisma";
import { placePath, readFacts, readFaqs, readText, type Coverage, type PlaceInputValue } from "./places";
import { livePath, readPublication, shownCoverage, soonPlace, toPublicPlace, type PlaceLink, type PublicPlace } from "./publication";

// True before "prisma db push" has added the publishing columns (or the tables themselves).
export const isNotReady = (e: unknown) => !!e && typeof e === "object" && ["P2021", "P2022"].includes((e as { code?: string }).code ?? "");

export const contentOfRow = (p: Place): PlaceInputValue => ({
  kind: p.kind === "compound" ? "compound" : "area", emirateId: p.emirateId, parentId: p.parentId, nameEn: p.nameEn, nameAr: p.nameAr, slug: p.slug,
  coverage: p.coverage as Coverage, team: p.team, officeId: p.officeId, services: p.services, nearbyIds: p.nearbyIds, imageUrl: p.imageUrl,
  text: readText(p.text), facts: readFacts(p.facts), faqs: readFaqs(p.faqs),
});

const linkTo = (row: Place): PlaceLink => {
  const c = readPublication(row.publication)?.content;
  return { path: row.publishedPath, nameEn: c?.nameEn ?? row.nameEn, nameAr: c?.nameAr ?? row.nameAr };
};

async function context() {
  const [places, emirates, services, areaPages, offices, branches] = await Promise.all([
    prisma.place.findMany({ orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }] }),
    prisma.serviceArea.findMany({ where: { kind: "emirate" }, select: { id: true, slug: true, nameEn: true, nameAr: true } }),
    prisma.servicePage.findMany({ where: { published: true }, orderBy: { displayOrder: "asc" }, select: { slug: true, nameEn: true, nameAr: true } }),
    prisma.cmsPage.findMany({ where: { type: "area", status: "PUBLISHED", deletedAt: null, publishedVersion: { isNot: null } }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { areaId: true, publishedVersion: { select: { slug: true } } } }),
    prisma.branch.findMany({ where: { active: true }, select: { id: true, slug: true } }),
    loadBranches(),
  ]);
  const live = places.filter((p) => p.publishedPath && readPublication(p.publication));
  return { places, live, emirates, services, areaPages, offices, branches: branches.pub };
}
type Ctx = Awaited<ReturnType<typeof context>>;

const emirateOf = (c: Ctx, id: string): PublicPlace["emirate"] | null => {
  const e = c.emirates.find((x) => x.id === id);
  return e ? { slug: e.slug, nameEn: e.nameEn, nameAr: e.nameAr, pageSlug: c.areaPages.find((p) => p.areaId === id)?.publishedVersion?.slug ?? null } : null;
};

// One place as visitors see it. `content` is the published copy, or the saved draft for a preview.
function build(c: Ctx, row: Place, content: PlaceInputValue, extra: { path: string; publishedAt: string; verifiedAt: string }): PublicPlace | null {
  const emirate = emirateOf(c, content.emirateId);
  if (!emirate) return null;
  // Only places that are really on the website are linked or named, and never ones that are only "coming soon".
  const served = (p: Place) => shownCoverage(readPublication(p.publication)!.content.coverage, p.coverage as Coverage) !== "soon";
  const others = c.live.filter((p) => p.id !== row.id && served(p));
  const parent = content.parentId ? c.live.find((p) => p.id === content.parentId) : null;
  const officeSlug = c.offices.find((o) => o.id === content.officeId)?.slug;
  const b = c.branches.find((x) => x.slug === officeSlug);
  return toPublicPlace(content, {
    ...extra, savedCoverage: row.coverage as Coverage, emirate,
    parent: parent ? linkTo(parent) : null,
    services: c.services,
    nearby: others.filter((p) => content.nearbyIds.includes(p.id)).map(linkTo),
    compounds: others.filter((p) => readPublication(p.publication)!.content.parentId === row.id).map(linkTo),
    office: b ? { nameEn: b.nameEn, nameAr: b.nameAr, addressEn: b.addressEn, addressAr: b.addressAr, phone: b.phone, telHref: b.telHref, mapsUrl: b.mapsUrl, businessProfileUrl: b.businessProfileUrl } : null,
  });
}

const published = (c: Ctx, row: Place) => {
  const p = readPublication(row.publication)!;
  return build(c, row, p.content, { path: row.publishedPath, publishedAt: row.publishedAt?.toISOString() ?? "", verifiedAt: p.verifiedAt });
};

// What the area list carries: enough for the homepage "Find our services in your area" block (services and nearest office), and
// nothing private (no team notes, no sources, no phone numbers).
export type PublicListRow = Pick<PublicPlace, "path" | "kind" | "nameEn" | "nameAr" | "coverage" | "noindex" | "emirate" | "publishedAt"> & {
  services: PublicPlace["services"];
  office: { nameEn: string; nameAr: string; addressEn: string; addressAr: string } | null;
};

export async function loadPublishedList(): Promise<PublicListRow[]> {
  const c = await context();
  return c.live.flatMap((row) => {
    const p = published(c, row);
    return p ? [{ path: p.path, kind: p.kind, nameEn: p.nameEn, nameAr: p.nameAr, coverage: p.coverage, noindex: p.noindex, emirate: p.emirate, publishedAt: p.publishedAt,
      services: p.services, office: p.office ? { nameEn: p.office.nameEn, nameAr: p.office.nameAr, addressEn: p.office.addressEn, addressAr: p.office.addressAr } : null }] : [];
  });
}

// The address a place has now, from where it sits in the tree.
const addressOf = (c: Ctx, row: Place): string => {
  const e = c.emirates.find((x) => x.id === row.emirateId);
  const parent = row.parentId ? c.places.find((p) => p.id === row.parentId) : null;
  return e ? livePath(placePath(e.slug, row.slug, parent?.slug)) : "";
};

// A published page, or else the "coming soon" page of a place that has not been published yet.
export async function loadPublicPlace(path: string): Promise<PublicPlace | null> {
  const c = await context();
  const wanted = livePath(path);
  const row = c.live.find((p) => p.publishedPath === wanted);
  if (row) return published(c, row);
  const waiting = c.places.find((p) => !c.live.includes(p) && addressOf(c, p) === wanted);
  const emirate = waiting ? emirateOf(c, waiting.emirateId) : null;
  if (!waiting || !emirate) return null;
  // The area above a compound is linked only if it is really on the website, and named only.
  const parent = waiting.parentId ? c.live.find((p) => p.id === waiting.parentId) : null;
  return soonPlace({ kind: waiting.kind, nameEn: waiting.nameEn, nameAr: waiting.nameAr, path: wanted, emirate, parent: parent ? linkTo(parent) : null });
}

// The saved draft, exactly as publishing it now would look.
export async function loadPreviewPlace(id: string, path: string): Promise<PublicPlace | null> {
  const c = await context();
  const row = c.places.find((p) => p.id === id);
  return row ? build(c, row, contentOfRow(row), { path: livePath(path), publishedAt: new Date().toISOString(), verifiedAt: row.coverageConfirmedAt?.toISOString() ?? "" }) : null;
}
