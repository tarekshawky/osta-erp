// The public Knowledge Center pages (/knowledge on the website): the categories, one page of entries, one entry in full, search and the sitemap
// list. Everything here shows only what audienceOf calls "public": published, checked, complete, PUBLIC, in a section that is shown (and so are the
// sections it sits in). Internal and AI-only entries, drafts and unchecked text are never read into the answer.
import { prisma } from "@/lib/prisma";
import { plainToRichHtml, sanitizeRichHtml } from "@/lib/cms/richText";
import { PAGE_KEY, pageSetting } from "./publicView";
import { audienceOf, cleanAttachments, languagesOf, plainBody, videoEmbed, type Attachment, type EntryLike, type Language } from "./platform";

export const PAGE_SIZE = 20;
const SEARCH_POOL = 300;
const SITEMAP_MAX = 5000;

export type PubCategory = { key: string; parentKey: string | null; titleEn: string; titleAr: string; descriptionEn: string; descriptionAr: string; count: number; directCount: number };
export type PubCard = { slug: string; sectionKey: string; sectionTitleEn: string; sectionTitleAr: string; type: string; titleEn: string; titleAr: string; excerptEn: string; excerptAr: string; tags: string[]; langs: Language[]; updatedAt: string };
export type PubEntry = PubCard & {
  htmlEn: string; htmlAr: string; sourceUrl: string; verifiedAt: string | null; topics: string[]; schemaOn: boolean;
  services: { slug: string; nameEn: string; nameAr: string }[]; related: PubCard[];
  // Files to download, videos to play (with the address the player needs) and pictures. Only https:// and site addresses ever get here.
  attachments: (Attachment & { embed?: { kind: "embed" | "file"; src: string } })[];
};

type SectionRow = { id: string; key: string; parentId: string | null; titleEn: string; titleAr: string; descriptionEn: string; descriptionAr: string; visible: boolean; sortOrder: number };

// ---- pure helpers (unit-tested) ------------------------------------------------------------------------------------------------

// The sections that are shown: visible themselves and with every section above them visible.
export function shownSectionIds(sections: Pick<SectionRow, "id" | "parentId" | "visible">[]): Set<string> {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const ok = (id: string, seen = new Set<string>()): boolean => {
    const s = byId.get(id);
    if (!s || !s.visible || seen.has(id)) return false;
    seen.add(id);
    return s.parentId === null || ok(s.parentId, seen);
  };
  return new Set(sections.filter((s) => ok(s.id)).map((s) => s.id));
}

export const excerptOf = (plain: string, max = 180): string => {
  const one = plain.replace(/\s+/g, " ").trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max * 0.6 ? cut.lastIndexOf(" ") : max).trim()}…`;
};

// Search results: a title that contains the words first, then tags, then the text; newest first inside each group.
export function rankMatches<T extends { titleEn: string; titleAr: string; tags: string[]; updatedAt: string }>(items: T[], q: string): T[] {
  const w = q.trim().toLowerCase();
  const score = (i: T) => (`${i.titleEn} ${i.titleAr}`.toLowerCase().includes(w) ? 0 : i.tags.some((t) => t.includes(w)) ? 1 : 2);
  return [...items].sort((a, b) => score(a) - score(b) || b.updatedAt.localeCompare(a.updatedAt));
}

export const pagesOf = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));
export const clampPage = (page: unknown, total: number) => Math.min(Math.max(1, Math.floor(Number(page) || 1)), pagesOf(total));

// The sections from the top down to this one.
export function pathTo(sections: Pick<SectionRow, "id" | "parentId">[], id: string): string[] {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const out: string[] = [];
  for (let at = byId.get(id); at && !out.includes(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) out.unshift(at.id);
  return out;
}

// ---- reading -------------------------------------------------------------------------------------------------------------------

type Loaded = Awaited<ReturnType<typeof context>>;

async function context() {
  const setting = pageSetting(await prisma.technicalFile.findUnique({ where: { key: PAGE_KEY } }));
  if (!setting.enabled) return null;
  const sections = await prisma.knowledgeSection.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  const shown = shownSectionIds(sections);
  return { indexable: setting.indexable, sections, shown, byId: new Map(sections.map((s) => [s.id, s])) };
}

const publicWhere = (shown: Set<string>) => ({ status: "PUBLISHED", visible: true, visibility: "PUBLIC", verifiedAt: { not: null }, sectionId: { in: [...shown] } });

type EntryRow = Awaited<ReturnType<typeof prisma.knowledgeEntry.findMany>>[number];

const isPublic = (e: EntryRow) => !!e.slug && audienceOf(e as unknown as EntryLike, true) === "public";

function card(c: Loaded & object, e: EntryRow): PubCard {
  const s = c.byId.get(e.sectionId)!;
  const body = plainBody(e);
  return {
    slug: e.slug, sectionKey: s.key, sectionTitleEn: s.titleEn, sectionTitleAr: s.titleAr, type: e.type, titleEn: e.titleEn, titleAr: e.titleAr, excerptEn: excerptOf(body.en), excerptAr: excerptOf(body.ar),
    tags: e.tags, langs: languagesOf(e), updatedAt: e.updatedAt.toISOString(),
  };
}

// The rich text of an entry, or the plain text typed before rich text existed as paragraphs. Cleaned again on the way out.
const htmlOf = (content: string, body: string) => sanitizeRichHtml(content.trim() ? content : body.trim() ? plainToRichHtml(body) : "");

function categories(c: Loaded & object, entries: { sectionId: string }[]): PubCategory[] {
  const direct = new Map<string, number>();
  for (const e of entries) direct.set(e.sectionId, (direct.get(e.sectionId) ?? 0) + 1);
  const rows = c.sections.filter((s) => c.shown.has(s.id));
  const total = (id: string): number => (direct.get(id) ?? 0) + rows.filter((s) => s.parentId === id).reduce((n, s) => n + total(s.id), 0);
  // A category with nothing public inside (or below) it is not listed: the website never links to an empty page.
  return rows.filter((s) => total(s.id) > 0).map((s) => ({
    key: s.key, parentKey: s.parentId ? c.byId.get(s.parentId)?.key ?? null : null, titleEn: s.titleEn, titleAr: s.titleAr, descriptionEn: s.descriptionEn, descriptionAr: s.descriptionAr, count: total(s.id), directCount: direct.get(s.id) ?? 0,
  }));
}

async function publicEntries(c: Loaded & object, extra: object = {}, take?: number) {
  const rows = await prisma.knowledgeEntry.findMany({ where: { ...publicWhere(c.shown), ...extra }, orderBy: { updatedAt: "desc" }, ...(take ? { take } : {}) });
  return rows.filter(isPublic);
}

export async function loadIndex() {
  const c = await context();
  if (!c) return null;
  const all = await publicEntries(c);
  return { indexable: c.indexable, categories: categories(c, all), latest: all.slice(0, 12).map((e) => card(c, e)), total: all.length };
}

export async function loadCategory(key: string, page: unknown) {
  const c = await context();
  if (!c) return null;
  const section = c.sections.find((s) => s.key === key);
  if (!section || !c.shown.has(section.id)) return null;
  const all = await publicEntries(c);
  const cats = categories(c, all);
  const me = cats.find((x) => x.key === key);
  if (!me) return null;
  const inside = all.filter((e) => e.sectionId === section.id);
  const p = clampPage(page, inside.length);
  const trail = pathTo(c.sections, section.id).map((id) => c.byId.get(id)!.key);
  return {
    indexable: c.indexable, category: me, breadcrumb: trail.map((k) => cats.find((x) => x.key === k)).filter((x): x is PubCategory => !!x),
    children: cats.filter((x) => x.parentKey === key), siblings: cats.filter((x) => x.parentKey === me.parentKey),
    entries: inside.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE).map((e) => card(c, e)), page: p, pages: pagesOf(inside.length), total: inside.length,
  };
}

export async function loadEntry(sectionKey: string, slug: string) {
  const c = await context();
  if (!c) return null;
  const found = await prisma.knowledgeEntry.findMany({ where: { slug, ...publicWhere(c.shown) } });
  const e = found.find(isPublic);
  if (!e) return null;
  const home = c.byId.get(e.sectionId)!;
  // The entry was moved to another section: the old address points to the new one.
  if (home.key !== sectionKey) return { redirect: `/knowledge/${home.key}/${e.slug}` };

  const all = await publicEntries(c);
  const cats = categories(c, all);
  const trail = pathTo(c.sections, e.sectionId).map((id) => cats.find((x) => x.key === c.byId.get(id)!.key)).filter((x): x is PubCategory => !!x);
  const ids = new Set(e.relatedIds);
  // Linked entries first, then others of the same section, up to six.
  const related = [...all.filter((x) => ids.has(x.id) && x.id !== e.id), ...all.filter((x) => x.sectionId === e.sectionId && x.id !== e.id && !ids.has(x.id))].slice(0, 6).map((x) => card(c, x));
  const services = e.serviceSlugs.length ? await prisma.servicePage.findMany({ where: { slug: { in: e.serviceSlugs }, published: true }, select: { slug: true, nameEn: true, nameAr: true } }) : [];
  const entry: PubEntry = {
    ...card(c, e), htmlEn: htmlOf(e.contentEn, e.bodyEn), htmlAr: htmlOf(e.contentAr, e.bodyAr), sourceUrl: e.sourceUrl, verifiedAt: e.verifiedAt?.toISOString() ?? null, topics: e.topics, schemaOn: e.schemaOn, services, related,
    attachments: cleanAttachments(e.attachments).flatMap((a) => (a.kind === "video" ? (videoEmbed(a.url) ? [{ ...a, embed: videoEmbed(a.url)! }] : []) : [a])),
  };
  return { indexable: c.indexable, entry, breadcrumb: trail };
}

export async function loadSearch(q: string, page: unknown) {
  const c = await context();
  if (!c) return null;
  const text = q.trim().slice(0, 100);
  if (text.length < 2) return { indexable: c.indexable, q: text, entries: [] as PubCard[], page: 1, pages: 1, total: 0 };
  const has = (field: string) => ({ [field]: { contains: text, mode: "insensitive" as const } });
  const found = await publicEntries(c, { OR: [has("titleEn"), has("titleAr"), has("bodyEn"), has("bodyAr"), { tags: { has: text.toLowerCase() } }] }, SEARCH_POOL);
  const ranked = rankMatches(found.map((e) => card(c, e)), text);
  const p = clampPage(page, ranked.length);
  return { indexable: c.indexable, q: text, entries: ranked.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE), page: p, pages: pagesOf(ranked.length), total: ranked.length };
}

// Every public address, for the website's sitemap.
export async function loadSitemap() {
  const c = await context();
  if (!c) return null;
  const rows = await publicEntries(c, {}, SITEMAP_MAX);
  const entries = rows.map((e) => ({ path: `/knowledge/${c.byId.get(e.sectionId)!.key}/${e.slug}`, lastmod: e.updatedAt.toISOString() as string | null }));
  const cats = categories(c, rows).map((x) => ({ path: `/knowledge/${x.key}`, lastmod: null as string | null }));
  return { indexable: c.indexable, items: [{ path: "/knowledge", lastmod: null as string | null }, ...cats, ...entries] };
}

