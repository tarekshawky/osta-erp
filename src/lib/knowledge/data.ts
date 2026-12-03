import { prisma } from "@/lib/prisma";
import { loadPublicPackages } from "@/lib/maintenance/data";
import { autoLines, buildLlmsTxt, readiness, type BranchFacts, type SyncData } from "./knowledge";
import { audienceOf, buildLlmsFull, plainBody } from "./platform";
import { excerptOf } from "./publicPages";
import { PAGE_KEY, pageSetting, publicKnowledge, type PublicKnowledge } from "./publicView";

// Where the public website is, for the admin's "open the page" link.
export const publicSiteUrl = () => (process.env.SITE_URL ?? "https://osta-invoice-users.vercel.app").replace(/\/$/, "");

export async function loadPublicKnowledge(): Promise<PublicKnowledge | null> {
  const setting = pageSetting(await prisma.technicalFile.findUnique({ where: { key: PAGE_KEY } }));
  if (!setting.enabled) return null;
  const [sections, sync] = await Promise.all([
    prisma.knowledgeSection.findMany({ where: { visible: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { entries: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] } } }),
    loadSyncData(),
  ]);
  return publicKnowledge(sections, sync, { indexable: setting.indexable, llms: sync.llmsPublished });
}

// What the other screens hold today: the Knowledge Center reads it each time and never keeps a copy.
export async function loadSyncData(): Promise<SyncData & { branches: BranchFacts[]; llmsPublished: boolean }> {
  const [settings, packages, areas, profiles, branches, llms] = await Promise.all([
    prisma.siteSettings.findUnique({ where: { id: "default" }, select: { phone: true, whatsapp: true, email: true, addressEn: true, addressAr: true, hoursEn: true, hoursAr: true } }),
    loadPublicPackages(""),
    prisma.serviceArea.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }], select: { nameEn: true, nameAr: true } }),
    prisma.socialLink.findMany({ where: { visible: true }, orderBy: { sortOrder: "asc" }, select: { platform: true, label: true, url: true } }),
    prisma.branch.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" }, select: { nameEn: true, branchNameEn: true, phone: true, localityEn: true } }),
    prisma.technicalFile.findUnique({ where: { key: "llms" } }),
  ]);
  return {
    settings,
    packages: packages.packages.map((p) => ({ nameEn: p.nameEn, nameAr: p.nameAr, price: p.price, priceTextEn: p.priceTextEn ?? "", priceTextAr: p.priceTextAr ?? "", pricePrefixEn: p.pricePrefixEn ?? "", pricePrefixAr: p.pricePrefixAr ?? "", maxAcUnits: p.maxAcUnits, services: p.lines.length, suitableEn: p.suitableEn, suitableAr: p.suitableAr })),
    areas,
    profiles,
    branches: branches.map((b) => ({ name: b.branchNameEn || b.nameEn, phone: b.phone, locality: b.localityEn })),
    llmsPublished: !!(llms?.enabled && llms.content.trim()),
  };
}

// What the website shows: published, checked, complete, public, in a shown section, and (until the website can show one-language entries) in both languages.
const isPublic = (e: Parameters<typeof audienceOf>[0] & { langMode?: string }) => audienceOf(e, true) === "public" && (e.langMode ?? "both") === "both";

// The files for assistants (llms.txt and llms-full.txt) take every public entry, also one that exists in one language only: it has its own page now.
const isPublicAny = (e: Parameters<typeof audienceOf>[0]) => audienceOf(e, true) === "public";

// Everything the Knowledge Center screen shows.
export async function loadKnowledgeCenter() {
  const [sections, sync, pageRow] = await Promise.all([
    prisma.knowledgeSection.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { entries: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] } } }),
    loadSyncData(),
    prisma.technicalFile.findUnique({ where: { key: PAGE_KEY } }),
  ]);
  const now = new Date();
  const view = sections.map((s) => ({
    id: s.id, key: s.key, titleEn: s.titleEn, titleAr: s.titleAr, auto: s.auto, visible: s.visible,
    autoLines: autoLines(s.auto, sync),
    entries: s.entries.map((e) => ({
      id: e.id, sectionId: e.sectionId, type: e.type, titleEn: e.titleEn, titleAr: e.titleAr, bodyEn: plainBody(e).en, bodyAr: plainBody(e).ar, sourceUrl: e.sourceUrl,
      contentEn: e.contentEn, contentAr: e.contentAr, langMode: e.langMode, status: e.status, visibility: e.visibility, slug: e.slug,
      verifiedAt: e.verifiedAt?.toISOString() ?? null, verifiedByName: e.verifiedByName, visible: e.visible, schemaOn: e.schemaOn, note: e.note, updatedAt: e.updatedAt.toISOString(),
    })),
  }));
  const checks = readiness({
    entries: view.flatMap((s) => s.entries.map((e) => ({ ...e, sectionVisible: s.visible }))),
    llmsPublished: sync.llmsPublished, settings: sync.settings, packages: sync.packages, branches: sync.branches, now,
  });

  // The preview holds exactly what is public: the lines read from other screens, then the checked entries. Each entry links to its own page on
  // the website (when it has one) and carries the start of its text; the long file has the whole text.
  const origin = publicSiteUrl();
  const shown = view.filter((s) => s.visible);
  const pageOf = (s: { key: string }, e: { slug: string; sourceUrl: string }) => (e.slug ? `/knowledge/${s.key}/${e.slug}` : e.sourceUrl);
  const published = shown.map((s) => ({ title: s.titleEn, lines: [...s.autoLines, ...s.entries.filter(isPublicAny).map((e) => ({ titleEn: e.titleEn || e.titleAr, bodyEn: excerptOf(e.bodyEn || e.bodyAr, 240), sourceUrl: pageOf(s, e) }))] }));
  const about = shown.flatMap((s) => s.entries.filter((e) => e.titleEn === "About Osta Services" && isPublic(e)))[0];
  const llmsText = buildLlmsTxt({ siteName: "Osta Services (خدمات آسطا)", summary: about?.bodyEn ?? "", origin, sections: published });
  const toFull = (s: (typeof shown)[number], list: typeof s.entries) => ({ title: s.titleEn, entries: list.map((e) => ({ titleEn: e.titleEn, titleAr: e.titleAr, bodyEn: e.bodyEn, bodyAr: e.bodyAr, url: pageOf(s, e), verifiedAt: e.verifiedAt })) });
  const llmsFullText = buildLlmsFull({
    siteName: "Osta Services (خدمات آسطا)", summary: about?.bodyEn ?? "", origin,
    sections: shown.map((s) => toFull(s, s.entries.filter(isPublicAny))),
    aiSections: shown.map((s) => toFull(s, s.entries.filter((e) => audienceOf(e as Parameters<typeof audienceOf>[0], true) === "ai"))),
  });

  const page = {
    ...pageSetting(pageRow),
    url: `${origin}/knowledge-center`,
    checked: view.filter((s) => s.visible).reduce((n, s) => n + s.entries.filter((e) => isPublic(e)).length, 0),
    synced: view.filter((s) => s.visible).reduce((n, s) => n + s.autoLines.length, 0),
  };
  return { sections: view, checks, llmsText, llmsFullText, origin, now: now.toISOString(), page };
}

export type KnowledgeCenterData = Awaited<ReturnType<typeof loadKnowledgeCenter>>;
export type SectionView = KnowledgeCenterData["sections"][number];
export type EntryView = SectionView["entries"][number];
