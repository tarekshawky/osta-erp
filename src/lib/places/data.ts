import { prisma } from "@/lib/prisma";
import { parseBlocks } from "@/lib/cms/blocks";
import { pageText } from "@/lib/seo/similarity";
import { hasUnpublishedChanges, readPublication } from "./publication";
import { maskedAnswer, ownText, placePath, qualityGate, readFacts, readFaqs, readText, type Coverage, type Gate, type OtherPage, type PlaceInputValue } from "./places";

export type PlaceRow = PlaceInputValue & {
  id: string;
  stage: string;
  sortOrder: number;
  path: string;
  coverageConfirmedAt: string | null;
  coverageConfirmedByName: string;
  claimsCheckedAt: string | null;
  claimsCheckedByName: string;
  updatedAt: string;
  updatedByName: string;
  gate: Gate;
  publishedPath: string; // "" while the place is not on the website
  publishedAt: string | null;
  publishedByName: string;
  unpublishedChanges: boolean; // saved since it was published, in a way visitors could notice
};
export type EmirateRow = { id: string; slug: string; nameEn: string; nameAr: string; hasPage: boolean };
export type Board = {
  emirates: EmirateRow[];
  places: PlaceRow[];
  offices: { id: string; name: string }[];
  services: { slug: string; name: string }[];
};

// True when the two Location Manager tables have not been created in this database yet.
export const isMissingTable = (e: unknown) => !!e && typeof e === "object" && (e as { code?: string }).code === "P2021";

export async function loadBoard(): Promise<Board> {
  const [emirates, places, offices, services, areaPages] = await Promise.all([
    prisma.serviceArea.findMany({ where: { kind: "emirate" }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }], select: { id: true, slug: true, nameEn: true, nameAr: true } }),
    prisma.place.findMany({ orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }] }),
    prisma.branch.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }], select: { id: true, nameEn: true } }),
    prisma.servicePage.findMany({ where: { published: true }, orderBy: { displayOrder: "asc" }, select: { slug: true, nameEn: true } }),
    prisma.cmsPage.findMany({
      where: { type: "area", status: "PUBLISHED", deletedAt: null, publishedVersion: { isNot: null } },
      select: { areaId: true, area: { select: { nameEn: true, nameAr: true } }, publishedVersion: { select: { titleEn: true, blocks: true } } },
    }),
  ]);

  const emirate = new Map(emirates.map((e) => [e.id, e]));
  const byId = new Map(places.map((p) => [p.id, p]));
  const parsed = places.map((p) => ({ row: p, text: readText(p.text), facts: readFacts(p.facts), faqs: readFaqs(p.faqs) }));

  const namesOf = (p: (typeof places)[number]) => {
    const parent = p.parentId ? byId.get(p.parentId) : null;
    const e = emirate.get(p.emirateId);
    return { en: [p.nameEn, parent?.nameEn ?? "", e?.nameEn ?? ""], ar: [p.nameAr, parent?.nameAr ?? "", e?.nameAr ?? ""] };
  };

  const asOther: (OtherPage & { id: string })[] = parsed.map((p) => {
    const names = namesOf(p.row);
    return { id: p.row.id, label: p.row.nameEn, names, en: ownText(p, "en"), ar: ownText(p, "ar"), answers: p.faqs.filter((f) => f.answerEn.trim()).map((f) => maskedAnswer(f.answerEn, names.en)) };
  });
  // The area pages already live on the website count as "other area pages" too.
  const live: OtherPage[] = areaPages.flatMap((page) => {
    const blocks = parseBlocks(page.publishedVersion!.blocks);
    if (!blocks.ok) return [];
    return [{
      label: `${page.publishedVersion!.titleEn} (live page)`,
      names: { en: [page.area?.nameEn ?? ""], ar: [page.area?.nameAr ?? ""] },
      en: pageText(blocks.blocks, "en"), ar: pageText(blocks.blocks, "ar"), answers: [],
    }];
  });
  const withPage = new Set(areaPages.map((p) => p.areaId));
  const serviceSlugs = new Set(services.map((s) => s.slug));

  const rows: PlaceRow[] = parsed.map(({ row: p, text, facts, faqs }) => {
    const e = emirate.get(p.emirateId);
    const parent = p.parentId ? byId.get(p.parentId) : null;
    const content: PlaceInputValue = {
      kind: p.kind === "compound" ? "compound" : "area", emirateId: p.emirateId, parentId: p.parentId, nameEn: p.nameEn, nameAr: p.nameAr, slug: p.slug,
      coverage: p.coverage as Coverage, team: p.team, officeId: p.officeId, services: p.services, nearbyIds: p.nearbyIds, imageUrl: p.imageUrl, text, facts, faqs,
    };
    const gate = qualityGate({
      place: { ...content, coverageConfirmedAt: p.coverageConfirmedAt, claimsCheckedAt: p.claimsCheckedAt, claimsCheckedById: p.claimsCheckedById, updatedById: p.updatedById },
      names: namesOf(p),
      others: [...asOther.filter((o) => o.id !== p.id), ...live],
      nearbyServed: p.nearbyIds.filter((id) => id !== p.id && !!byId.get(id) && byId.get(id)!.coverage !== "soon").length,
      servicePages: p.services.filter((s) => serviceSlugs.has(s)).length,
      emiratePage: withPage.has(p.emirateId),
      slugTaken: places.some((o) => o.id !== p.id && o.emirateId === p.emirateId && o.slug === p.slug),
      titleTaken: parsed.some((o) => o.row.id !== p.id && ((!!text.seoTitleEn.trim() && o.text.seoTitleEn.trim().toLowerCase() === text.seoTitleEn.trim().toLowerCase()) || (!!text.seoTitleAr.trim() && o.text.seoTitleAr.trim() === text.seoTitleAr.trim()))),
    });
    return {
      ...content, id: p.id, stage: p.stage, sortOrder: p.sortOrder, path: placePath(e?.slug ?? "", p.slug, parent?.slug),
      coverageConfirmedAt: p.coverageConfirmedAt?.toISOString() ?? null, coverageConfirmedByName: p.coverageConfirmedByName,
      claimsCheckedAt: p.claimsCheckedAt?.toISOString() ?? null, claimsCheckedByName: p.claimsCheckedByName,
      updatedAt: p.updatedAt.toISOString(), updatedByName: p.updatedByName, gate,
      publishedPath: p.publishedPath, publishedAt: p.publishedAt?.toISOString() ?? null, publishedByName: p.publishedByName,
      unpublishedChanges: !!p.publishedPath && hasUnpublishedChanges(readPublication(p.publication)?.content ?? content, content),
    };
  });

  return {
    emirates: emirates.map((e) => ({ ...e, hasPage: withPage.has(e.id) })),
    places: rows,
    offices: offices.map((o) => ({ id: o.id, name: o.nameEn })),
    services: services.map((s) => ({ slug: s.slug, name: s.nameEn })),
  };
}
