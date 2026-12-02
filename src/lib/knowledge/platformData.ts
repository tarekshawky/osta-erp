import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { entryState, type EntryState } from "./knowledge";
import { BUILTIN_TYPES, completeness, freeSlug, effectiveStatus, entriesWhere, pageOf, reviewState, sectionAndDescendants, versionSnapshot, type KnowledgeFilter, type ReviewState, type Status, type Visibility } from "./platform";

// The Knowledge Center's working screens: the tree of sections, one page of entries, and one entry in full. Large knowledge bases stay
// fast because the list is a page (25 to 100 rows) read with its filters in the database, never the whole table.

export type SectionNode = { id: string; key: string; parentId: string | null; titleEn: string; titleAr: string; descriptionEn: string; descriptionAr: string; auto: string; visible: boolean; sortOrder: number; entryCount: number };

export type EntryRow = {
  id: string; sectionId: string; sectionTitle: string; type: string; titleEn: string; titleAr: string; status: Status; visibility: Visibility; langMode: string; slug: string;
  tags: string[]; verifiedAt: string | null; state: EntryState; reviewDueAt: string | null; review: ReviewState; updatedAt: string; updatedByName: string; score: number; missing: string[];
};

export type EntryFull = EntryRow & {
  bodyEn: string; bodyAr: string; contentEn: string; contentAr: string; sourceUrl: string; schemaOn: boolean; note: string; relatedIds: string[]; serviceSlugs: string[];
  placeIds: string[]; topics: string[]; attachments: { url: string; name: string; kind: string }[]; verifiedByName: string; approvedAt: string | null; approvedByName: string;
};

const iso = (d: Date | null) => (d ? d.toISOString() : null);

type Row = Prisma.KnowledgeEntryGetPayload<{ include: { section: { select: { titleEn: true } } } }>;

function toRow(e: Row, now: Date): EntryRow {
  const c = completeness(e);
  return {
    id: e.id, sectionId: e.sectionId, sectionTitle: e.section.titleEn, type: e.type, titleEn: e.titleEn, titleAr: e.titleAr, status: effectiveStatus(e), visibility: (e.visibility as Visibility), langMode: e.langMode,
    slug: e.slug, tags: e.tags, verifiedAt: iso(e.verifiedAt), state: entryState({ ...e, bodyEn: e.contentEn || e.bodyEn, bodyAr: e.contentAr || e.bodyAr }, now), reviewDueAt: iso(e.reviewDueAt), review: reviewState(e.reviewDueAt, now),
    updatedAt: e.updatedAt.toISOString(), updatedByName: e.updatedByName, score: c.score, missing: c.missing,
  };
}

const attachmentsOf = (v: unknown): EntryFull["attachments"] =>
  Array.isArray(v) ? v.flatMap((a) => (a && typeof a === "object" && typeof (a as { url?: unknown }).url === "string" ? [{ url: String((a as { url: string }).url), name: String((a as { name?: unknown }).name ?? ""), kind: String((a as { kind?: unknown }).kind ?? "file") }] : [])) : [];

export async function loadPlatform(filter: KnowledgeFilter) {
  const now = new Date();
  const [sectionRows, counts, custom, tagRows] = await Promise.all([
    prisma.knowledgeSection.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    prisma.knowledgeEntry.groupBy({ by: ["sectionId"], _count: { _all: true } }),
    prisma.knowledgeEntryType.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    prisma.$queryRaw<{ tag: string }[]>`SELECT DISTINCT unnest("tags") AS tag FROM "KnowledgeEntry" ORDER BY tag LIMIT 500`,
  ]);
  const count = new Map(counts.map((c) => [c.sectionId, c._count._all]));
  const sections: SectionNode[] = sectionRows.map((s) => ({ id: s.id, key: s.key, parentId: s.parentId, titleEn: s.titleEn, titleAr: s.titleAr, descriptionEn: s.descriptionEn, descriptionAr: s.descriptionAr, auto: s.auto, visible: s.visible, sortOrder: s.sortOrder, entryCount: count.get(s.id) ?? 0 }));

  const ids = filter.sectionId ? sectionAndDescendants(sections, filter.sectionId) : undefined;
  const where = entriesWhere(filter, ids) as Prisma.KnowledgeEntryWhereInput;
  const { skip, take, page } = pageOf(filter);
  const [rows, total, byStatus, unchecked, overdue] = await Promise.all([
    prisma.knowledgeEntry.findMany({ where, orderBy: [{ updatedAt: "desc" }], skip, take, include: { section: { select: { titleEn: true } } } }),
    prisma.knowledgeEntry.count({ where }),
    prisma.knowledgeEntry.groupBy({ by: ["status", "visible"], _count: { _all: true } }),
    prisma.knowledgeEntry.count({ where: { verifiedAt: null } }),
    prisma.knowledgeEntry.count({ where: { reviewDueAt: { lt: now } } }),
  ]);
  const statusCount: Record<Status, number> = { DRAFT: 0, REVIEW: 0, PUBLISHED: 0, ARCHIVED: 0 };
  for (const g of byStatus) statusCount[effectiveStatus({ status: g.status, visible: g.visible })] += g._count._all;

  return {
    sections,
    types: [...BUILTIN_TYPES.map((t) => ({ key: t.key as string, labelEn: t.label as string, custom: false })), ...custom.map((t) => ({ key: t.key, labelEn: t.labelEn, custom: true }))],
    customTypes: custom.map((t) => ({ key: t.key, labelEn: t.labelEn, labelAr: t.labelAr })),
    tags: tagRows.map((t) => t.tag),
    entries: rows.map((r) => toRow(r, now)),
    total, page, pageSize: take, pages: Math.max(1, Math.ceil(total / take)),
    counts: { ...statusCount, unchecked, overdue },
    filter,
  };
}
export type PlatformData = Awaited<ReturnType<typeof loadPlatform>>;

export async function loadEntryFull(id: string): Promise<{ entry: EntryFull; versions: { id: string; createdAt: string; changedByName: string; note: string }[] } | null> {
  const e = await prisma.knowledgeEntry.findUnique({ where: { id }, include: { section: { select: { titleEn: true } }, versions: { orderBy: { createdAt: "desc" }, take: 50, select: { id: true, createdAt: true, changedByName: true, note: true } } } });
  if (!e) return null;
  const now = new Date();
  return {
    entry: {
      ...toRow(e, now), bodyEn: e.bodyEn, bodyAr: e.bodyAr, contentEn: e.contentEn, contentAr: e.contentAr, sourceUrl: e.sourceUrl, schemaOn: e.schemaOn, note: e.note, relatedIds: e.relatedIds,
      serviceSlugs: e.serviceSlugs, placeIds: e.placeIds, topics: e.topics, attachments: attachmentsOf(e.attachments), verifiedByName: e.verifiedByName, approvedAt: iso(e.approvedAt), approvedByName: e.approvedByName,
    },
    versions: e.versions.map((v) => ({ id: v.id, createdAt: v.createdAt.toISOString(), changedByName: v.changedByName, note: v.note })),
  };
}

// The words an administrator can pick when linking entries together: a title and where it sits, found by what they type.
export async function searchEntryTitles(q: string, exceptId?: string): Promise<{ id: string; titleEn: string; sectionTitle: string }[]> {
  const text = q.trim();
  const rows = await prisma.knowledgeEntry.findMany({
    where: { ...(exceptId ? { id: { not: exceptId } } : {}), ...(text ? { OR: [{ titleEn: { contains: text, mode: "insensitive" } }, { titleAr: { contains: text, mode: "insensitive" } }] } : {}) },
    orderBy: { updatedAt: "desc" }, take: 15, select: { id: true, titleEn: true, section: { select: { titleEn: true } } },
  });
  return rows.map((r) => ({ id: r.id, titleEn: r.titleEn, sectionTitle: r.section.titleEn }));
}

export { versionSnapshot };

// Entries made before the knowledge platform have no page address yet: give each one, from its title, so it can have a page on the website.
// Safe to run again and again: it touches only entries without an address.
export async function ensureSlugs(): Promise<number> {
  const missing = await prisma.knowledgeEntry.findMany({ where: { slug: "" }, select: { id: true, titleEn: true, titleAr: true }, orderBy: { createdAt: "asc" }, take: 2000 });
  if (!missing.length) return 0;
  const taken = new Set((await prisma.knowledgeEntry.findMany({ where: { slug: { not: "" } }, select: { slug: true } })).map((r) => r.slug));
  const updates = missing.map((m) => {
    const slug = freeSlug(m.titleEn || m.titleAr, taken);
    taken.add(slug);
    return prisma.knowledgeEntry.update({ where: { id: m.id }, data: { slug } });
  });
  await prisma.$transaction(updates);
  return updates.length;
}
