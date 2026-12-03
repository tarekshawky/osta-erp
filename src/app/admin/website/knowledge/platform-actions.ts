"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { guardPermission, writeAudit } from "@/lib/adminGuard";
import { revalidateSite } from "@/lib/cms/publish";
import type { Permission } from "@/lib/permissions";
import { textChanged } from "@/lib/knowledge/knowledge";
import {
  PLATFORM_LIMITS, canMoveInto, cleanAttachments, cleanIds, cleanTags, entriesToCsv, effectiveStatus, exportRow, freeSlug, htmlToPlain, isStatus, isVisibility, parseImport, platformProblems, platformSaveProblem,
  plainBody, typeKeyFromName, versionChanges, versionSnapshot, BUILTIN_KEYS, type PlatformInput, type VersionContent,
} from "@/lib/knowledge/platform";
import { loadEntryFull, loadPlatform, searchEntryTitles, type EntryFull, type PlatformData } from "@/lib/knowledge/platformData";
import type { KnowledgeFilter } from "@/lib/knowledge/platform";
import { sanitizeRichHtml } from "@/lib/cms/richText";

export type PResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

// Writing needs "edit pages". Publishing, archiving and changing who may see a published entry changes what leaves the admin, so it needs "publish pages".
const EDIT: Permission = "pages.edit";
const PUBLISH: Permission = "pages.publish";
const MAX_VERSIONS = 100;
const MAX_BULK = 500;

const touched = () => {
  revalidatePath("/admin/website/knowledge");
  // The public Knowledge Center and its feeds read from here: refresh them.
  void revalidateSite([]);
};

const customKeys = async () => (await prisma.knowledgeEntryType.findMany({ select: { key: true } })).map((t) => t.key);

// ---- reading -------------------------------------------------------------------------------------------------------------------

export async function listKnowledge(filter: KnowledgeFilter): Promise<PResult<{ data: PlatformData }>> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  return { ok: true, data: await loadPlatform(filter) };
}

export async function getEntry(id: string): Promise<PResult<{ entry: EntryFull; versions: { id: string; createdAt: string; changedByName: string; note: string }[] }>> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const r = await loadEntryFull(id);
  return r ? { ok: true, ...r } : fail("That entry no longer exists.");
}

export async function findEntries(q: string, exceptId?: string) {
  const g = await guardPermission(EDIT);
  return g.ok ? searchEntryTitles(q, exceptId) : [];
}

// ---- one entry -----------------------------------------------------------------------------------------------------------------

const clean = (i: PlatformInput): PlatformInput => ({
  type: String(i.type), sectionId: String(i.sectionId), titleEn: String(i.titleEn ?? "").trim(), titleAr: String(i.titleAr ?? "").trim(),
  bodyEn: String(i.bodyEn ?? "").trim(), bodyAr: String(i.bodyAr ?? "").trim(),
  // Rich text is cleaned on the server, whatever the editor sent.
  contentEn: sanitizeRichHtml(String(i.contentEn ?? "")).trim(), contentAr: sanitizeRichHtml(String(i.contentAr ?? "")).trim(),
  langMode: String(i.langMode), sourceUrl: String(i.sourceUrl ?? "").trim(), status: String(i.status), visibility: String(i.visibility),
  slug: String(i.slug ?? "").trim().toLowerCase(), tags: cleanTags(i.tags), relatedIds: cleanIds(i.relatedIds, PLATFORM_LIMITS.related), serviceSlugs: cleanIds(i.serviceSlugs, PLATFORM_LIMITS.links),
  placeIds: cleanIds(i.placeIds, PLATFORM_LIMITS.links), topics: cleanTags(i.topics), schemaOn: !!i.schemaOn, note: String(i.note ?? "").trim(), reviewDueAt: i.reviewDueAt ? String(i.reviewDueAt) : null,
  attachments: cleanAttachments(i.attachments),
});

async function takenSlugs(exceptId?: string) {
  const rows = await prisma.knowledgeEntry.findMany({ where: { slug: { not: "" }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { slug: true } });
  return rows.map((r) => r.slug);
}

// The plain text of rich text is what the feeds carry: it is kept in step here, so the two can never disagree.
const withPlain = (d: PlatformInput) => ({ ...d, bodyEn: d.contentEn ? htmlToPlain(d.contentEn) : d.bodyEn, bodyAr: d.contentAr ? htmlToPlain(d.contentAr) : d.bodyAr });

async function keepVersion(tx: Prisma.TransactionClient, entryId: string, snapshot: VersionContent, by: string, note = "") {
  await tx.knowledgeVersion.create({ data: { entryId, content: snapshot as Prisma.InputJsonValue, changedByName: by, note } });
  const extra = await tx.knowledgeVersion.findMany({ where: { entryId }, orderBy: { createdAt: "desc" }, skip: MAX_VERSIONS, select: { id: true } });
  if (extra.length) await tx.knowledgeVersion.deleteMany({ where: { id: { in: extra.map((v) => v.id) } } });
}

export async function saveEntryV2(id: string | null, input: PlatformInput): Promise<PResult<{ id: string }>> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const data = clean(input);
  const problem = platformSaveProblem(data, await customKeys());
  if (problem) return fail(problem);
  if (!(await prisma.knowledgeSection.findUnique({ where: { id: data.sectionId }, select: { id: true } }))) return fail("That section no longer exists.");
  const before = id ? await prisma.knowledgeEntry.findUnique({ where: { id } }) : null;
  if (id && !before) return fail("That entry no longer exists.");

  // Publishing, archiving, and changing who may see an entry that is published, are decisions about what leaves the admin.
  const wasPublished = before ? effectiveStatus(before) === "PUBLISHED" : false;
  const decides = data.status === "PUBLISHED" || data.status === "ARCHIVED" || (wasPublished && (data.status !== effectiveStatus(before!) || data.visibility !== before!.visibility));
  if ((before ? (before.status !== data.status && decides) || (wasPublished && data.visibility !== before.visibility) : data.status === "PUBLISHED") && !g.can(PUBLISH)) {
    return fail("You can save drafts and send entries for review. Publishing needs the publish permission.");
  }

  const slug = data.slug ? (await takenSlugs(id ?? undefined)).includes(data.slug) ? null : data.slug : freeSlug(data.titleEn || data.titleAr, await takenSlugs(id ?? undefined));
  if (slug === null) return fail("Another entry already uses that page address.");
  const final = withPlain({ ...data, slug });
  const row = {
    type: final.type, sectionId: final.sectionId, titleEn: final.titleEn, titleAr: final.titleAr, bodyEn: final.bodyEn, bodyAr: final.bodyAr, contentEn: final.contentEn, contentAr: final.contentAr,
    langMode: final.langMode, sourceUrl: final.sourceUrl, status: final.status, visibility: final.visibility, slug: final.slug, tags: final.tags, relatedIds: final.relatedIds.filter((r) => r !== id),
    serviceSlugs: final.serviceSlugs, placeIds: final.placeIds, topics: final.topics, schemaOn: final.schemaOn, note: final.note, reviewDueAt: final.reviewDueAt ? new Date(final.reviewDueAt) : null,
    attachments: final.attachments as unknown as Prisma.InputJsonValue,
    updatedByName: g.admin.name,
    // Hiding the old way is replaced by the status: an entry that is saved here is shown or not by its status alone.
    visible: true,
  };

  const saved = await prisma.$transaction(async (tx) => {
    if (!before) {
      const last = await tx.knowledgeEntry.findFirst({ where: { sectionId: final.sectionId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      const made = await tx.knowledgeEntry.create({ data: { ...row, sortOrder: (last?.sortOrder ?? -1) + 1, ...(final.status === "PUBLISHED" ? { approvedAt: new Date(), approvedByName: g.admin.name } : {}) } });
      await keepVersion(tx, made.id, versionSnapshot(row), g.admin.name, "Created");
      return made;
    }
    // New text has not been checked by anyone yet.
    const uncheck = textChanged({ ...before, bodyEn: plainBody(before).en, bodyAr: plainBody(before).ar }, { ...final, bodyEn: plainBody(final).en, bodyAr: plainBody(final).ar }) ? { verifiedAt: null, verifiedByName: "" } : {};
    const approve = final.status === "PUBLISHED" && !wasPublished ? { approvedAt: new Date(), approvedByName: g.admin.name } : final.status !== "PUBLISHED" ? { approvedAt: null, approvedByName: "" } : {};
    const updated = await tx.knowledgeEntry.update({ where: { id: before.id }, data: { ...row, ...uncheck, ...approve } });
    const changes = versionChanges(versionSnapshot(before), versionSnapshot(row));
    if (changes.length) await keepVersion(tx, before.id, versionSnapshot(row), g.admin.name, `Changed: ${changes.join(", ")}`);
    return updated;
  });
  await writeAudit(g.admin, before ? "knowledge.entry.save" : "knowledge.entry.create", "KnowledgeEntry", saved.id, before ? { titleEn: before.titleEn, status: before.status, visibility: before.visibility } : null, { titleEn: saved.titleEn, status: saved.status, visibility: saved.visibility });
  touched();
  return { ok: true, id: saved.id };
}

export async function duplicateEntry(id: string): Promise<PResult<{ id: string }>> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const e = await prisma.knowledgeEntry.findUnique({ where: { id } });
  if (!e) return fail("That entry no longer exists.");
  const slug = freeSlug(`${e.slug || e.titleEn}-copy`, await takenSlugs());
  const last = await prisma.knowledgeEntry.findFirst({ where: { sectionId: e.sectionId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
  // A copy is a draft, unchecked, and nobody has approved it.
  const made = await prisma.knowledgeEntry.create({
    data: {
      sectionId: e.sectionId, type: e.type, titleEn: `${e.titleEn} (copy)`, titleAr: e.titleAr ? `${e.titleAr} (نسخة)` : "", bodyEn: e.bodyEn, bodyAr: e.bodyAr, contentEn: e.contentEn, contentAr: e.contentAr, langMode: e.langMode,
      sourceUrl: e.sourceUrl, visibility: e.visibility, status: "DRAFT", visible: true, schemaOn: e.schemaOn, note: e.note, slug, tags: e.tags, relatedIds: e.relatedIds, serviceSlugs: e.serviceSlugs,
      placeIds: e.placeIds, topics: e.topics, attachments: e.attachments as Prisma.InputJsonValue, sortOrder: (last?.sortOrder ?? -1) + 1, updatedByName: g.admin.name,
    },
  });
  await prisma.knowledgeVersion.create({ data: { entryId: made.id, content: versionSnapshot(made) as Prisma.InputJsonValue, changedByName: g.admin.name, note: "Duplicated" } });
  await writeAudit(g.admin, "knowledge.entry.duplicate", "KnowledgeEntry", made.id, { from: id }, { titleEn: made.titleEn });
  touched();
  return { ok: true, id: made.id };
}

export async function setEntryChecked(id: string, checked: boolean, seenUpdatedAt: string): Promise<PResult> {
  const g = await guardPermission(PUBLISH);
  if (!g.ok) return fail(g.error);
  const entry = await prisma.knowledgeEntry.findUnique({ where: { id } });
  if (!entry) return fail("That entry no longer exists.");
  if (checked) {
    // The check must be about the text the person actually read.
    if (entry.updatedAt.toISOString() !== seenUpdatedAt) return fail("This entry changed since you opened it. Read it again, then mark it as checked.");
    const problems = platformProblems(entry);
    if (problems.length) return fail(problems.join(" "));
  }
  await prisma.knowledgeEntry.update({ where: { id }, data: checked ? { verifiedAt: new Date(), verifiedByName: g.admin.name } : { verifiedAt: null, verifiedByName: "" } });
  await writeAudit(g.admin, checked ? "knowledge.entry.check" : "knowledge.entry.uncheck", "KnowledgeEntry", id, null, { titleEn: entry.titleEn });
  touched();
  return { ok: true };
}

export async function deleteEntries(ids: string[]): Promise<PResult<{ deleted: number }>> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const list = cleanIds(ids, MAX_BULK);
  if (!list.length) return fail("Choose at least one entry.");
  const rows = await prisma.knowledgeEntry.findMany({ where: { id: { in: list } }, select: { id: true, titleEn: true, status: true, visible: true } });
  // Deleting something that is on the website is a decision about what is public.
  if (rows.some((r) => effectiveStatus(r) === "PUBLISHED") && !g.can(PUBLISH)) return fail("A published entry can be deleted only with the publish permission. Archive it, or ask the owner.");
  await prisma.knowledgeEntry.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  await writeAudit(g.admin, "knowledge.entry.delete", "KnowledgeEntry", null, rows.map((r) => ({ id: r.id, titleEn: r.titleEn })), null);
  touched();
  return { ok: true, deleted: rows.length };
}

// ---- many entries at once ------------------------------------------------------------------------------------------------------

export type BulkPatch = { status?: string; visibility?: string; sectionId?: string; addTags?: string[]; removeTags?: string[]; reviewDueAt?: string | null };

export async function bulkUpdate(ids: string[], patch: BulkPatch): Promise<PResult<{ changed: number; skipped: string[] }>> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const list = cleanIds(ids, MAX_BULK);
  if (!list.length) return fail("Choose at least one entry.");
  if (patch.status !== undefined && !isStatus(patch.status)) return fail("Choose a status.");
  if (patch.visibility !== undefined && !isVisibility(patch.visibility)) return fail("Choose who may see these entries.");
  const publishing = patch.status === "PUBLISHED" || patch.status === "ARCHIVED" || patch.visibility !== undefined;
  if (publishing && !g.can(PUBLISH)) return fail("Publishing, archiving and changing who may see entries needs the publish permission.");
  if (patch.sectionId && !(await prisma.knowledgeSection.findUnique({ where: { id: patch.sectionId }, select: { id: true } }))) return fail("That section no longer exists.");
  const rows = await prisma.knowledgeEntry.findMany({ where: { id: { in: list } } });
  const add = cleanTags(patch.addTags), remove = new Set(cleanTags(patch.removeTags));
  const skipped: string[] = [];
  const updates: Prisma.PrismaPromise<unknown>[] = [];
  for (const e of rows) {
    // An entry cannot be published while it is incomplete: it is left as it is and reported.
    if (patch.status === "PUBLISHED") {
      const problems = platformProblems(e);
      if (problems.length) { skipped.push(`${e.titleEn}: ${problems[0]}`); continue; }
    }
    const data: Prisma.KnowledgeEntryUpdateInput = { updatedByName: g.admin.name };
    if (patch.status) {
      data.status = patch.status;
      data.visible = true;
      if (patch.status === "PUBLISHED") { data.approvedAt = new Date(); data.approvedByName = g.admin.name; } else { data.approvedAt = null; data.approvedByName = ""; }
    }
    if (patch.visibility) data.visibility = patch.visibility;
    if (patch.sectionId) data.section = { connect: { id: patch.sectionId } };
    if (patch.reviewDueAt !== undefined) data.reviewDueAt = patch.reviewDueAt ? new Date(patch.reviewDueAt) : null;
    if (add.length || remove.size) data.tags = [...new Set([...e.tags, ...add])].filter((t) => !remove.has(t));
    updates.push(prisma.knowledgeEntry.update({ where: { id: e.id }, data }));
  }
  await prisma.$transaction(updates);
  await writeAudit(g.admin, "knowledge.entry.bulk", "KnowledgeEntry", null, { ids: list }, patch);
  touched();
  return { ok: true, changed: updates.length, skipped };
}

// ---- versions -----------------------------------------------------------------------------------------------------------------

export async function getVersion(versionId: string): Promise<PResult<{ content: VersionContent; createdAt: string; changedByName: string }>> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const v = await prisma.knowledgeVersion.findUnique({ where: { id: versionId } });
  return v ? { ok: true, content: v.content as VersionContent, createdAt: v.createdAt.toISOString(), changedByName: v.changedByName } : fail("That version no longer exists.");
}

// Brings an earlier text back as a draft: it has to be checked again before it is public.
export async function restoreVersion(versionId: string): Promise<PResult<{ id: string }>> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const v = await prisma.knowledgeVersion.findUnique({ where: { id: versionId }, include: { entry: true } });
  if (!v) return fail("That version no longer exists.");
  const c = v.content as Record<string, unknown>;
  const str = (k: string, fallback: string) => (typeof c[k] === "string" ? (c[k] as string) : fallback);
  const list = (k: string, fallback: string[]) => (Array.isArray(c[k]) ? (c[k] as unknown[]).map(String) : fallback);
  const e = v.entry;
  const restored = {
    type: str("type", e.type), titleEn: str("titleEn", e.titleEn), titleAr: str("titleAr", e.titleAr), bodyEn: str("bodyEn", e.bodyEn), bodyAr: str("bodyAr", e.bodyAr),
    contentEn: sanitizeRichHtml(str("contentEn", e.contentEn)), contentAr: sanitizeRichHtml(str("contentAr", e.contentAr)), langMode: str("langMode", e.langMode), sourceUrl: str("sourceUrl", e.sourceUrl),
    attachments: cleanAttachments(c.attachments ?? e.attachments) as unknown as Prisma.InputJsonValue, tags: list("tags", e.tags), relatedIds: list("relatedIds", e.relatedIds), serviceSlugs: list("serviceSlugs", e.serviceSlugs), placeIds: list("placeIds", e.placeIds), topics: list("topics", e.topics),
  };
  await prisma.$transaction(async (tx) => {
    await tx.knowledgeEntry.update({ where: { id: e.id }, data: { ...restored, status: "DRAFT", visible: true, verifiedAt: null, verifiedByName: "", approvedAt: null, approvedByName: "", updatedByName: g.admin.name } });
    await keepVersion(tx, e.id, versionSnapshot({ ...restored, status: "DRAFT", visibility: e.visibility, slug: e.slug, schemaOn: e.schemaOn, note: e.note }), g.admin.name, "Restored an earlier version");
  });
  await writeAudit(g.admin, "knowledge.entry.restore", "KnowledgeEntry", e.id, null, { versionId });
  touched();
  return { ok: true, id: e.id };
}

// ---- sections, to any depth ----------------------------------------------------------------------------------------------------

export type SectionInput = { titleEn: string; titleAr: string; descriptionEn?: string; descriptionAr?: string; parentId?: string | null };

export async function saveSectionV2(id: string | null, input: SectionInput): Promise<PResult<{ id: string }>> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const titleEn = String(input.titleEn ?? "").trim(), titleAr = String(input.titleAr ?? "").trim();
  if (!titleEn || !titleAr) return fail("A section needs a name in English and Arabic.");
  if (titleEn.length > PLATFORM_LIMITS.section || titleAr.length > PLATFORM_LIMITS.section) return fail(`A section name can be up to ${PLATFORM_LIMITS.section} characters.`);
  const descriptionEn = String(input.descriptionEn ?? "").trim(), descriptionAr = String(input.descriptionAr ?? "").trim();
  if (descriptionEn.length > PLATFORM_LIMITS.description || descriptionAr.length > PLATFORM_LIMITS.description) return fail(`A section description can be up to ${PLATFORM_LIMITS.description} characters.`);
  const all = await prisma.knowledgeSection.findMany({ select: { id: true, parentId: true } });
  const parentId = input.parentId ? String(input.parentId) : null;
  if (parentId && !all.some((s) => s.id === parentId)) return fail("The section it should sit in no longer exists.");
  if (id) {
    if (!all.some((s) => s.id === id)) return fail("That section no longer exists.");
    if (!canMoveInto(all, id, parentId)) return fail("A section cannot sit inside itself or inside a section that is in it.");
    await prisma.knowledgeSection.update({ where: { id }, data: { titleEn, titleAr, descriptionEn, descriptionAr, parentId } });
    await writeAudit(g.admin, "knowledge.section.save", "KnowledgeSection", id, null, { titleEn, titleAr, parentId });
    touched();
    return { ok: true, id };
  }
  const last = await prisma.knowledgeSection.findFirst({ where: { parentId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
  // The key is the section's address on the public Knowledge Center (/knowledge/{key}): readable, and it never changes when the section is renamed.
  const key = freeSlug(titleEn, (await prisma.knowledgeSection.findMany({ select: { key: true } })).map((k) => k.key));
  const made = await prisma.knowledgeSection.create({ data: { titleEn, titleAr, descriptionEn, descriptionAr, parentId, key, sortOrder: (last?.sortOrder ?? -1) + 1 } });
  await writeAudit(g.admin, "knowledge.section.create", "KnowledgeSection", made.id, null, { titleEn, titleAr, parentId });
  touched();
  return { ok: true, id: made.id };
}

// Moves a section up or down among the sections next to it (the ones with the same parent).
export async function moveSectionV2(id: string, by: -1 | 1): Promise<PResult> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const me = await prisma.knowledgeSection.findUnique({ where: { id }, select: { parentId: true } });
  if (!me) return fail("That section no longer exists.");
  const siblings = await prisma.knowledgeSection.findMany({ where: { parentId: me.parentId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true } });
  const at = siblings.findIndex((s) => s.id === id);
  const to = at + (by === -1 ? -1 : 1);
  if (to < 0 || to >= siblings.length) return { ok: true };
  const order = siblings.map((s) => s.id);
  [order[at], order[to]] = [order[to], order[at]];
  await prisma.$transaction(order.map((sid, i) => prisma.knowledgeSection.update({ where: { id: sid }, data: { sortOrder: i } })));
  touched();
  return { ok: true };
}

export async function deleteSectionV2(id: string): Promise<PResult> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const s = await prisma.knowledgeSection.findUnique({ where: { id }, include: { _count: { select: { entries: true, children: true } } } });
  if (!s) return fail("That section no longer exists.");
  if (s.auto) return fail("This section is filled from another screen. Switch it off instead.");
  if (s._count.children) return fail("Move or delete the sections inside it first.");
  if (s._count.entries) return fail("Delete or move its entries first.");
  await prisma.knowledgeSection.delete({ where: { id } });
  await writeAudit(g.admin, "knowledge.section.delete", "KnowledgeSection", id, { titleEn: s.titleEn }, null);
  touched();
  return { ok: true };
}

// ---- kinds of entry the administrators add -----------------------------------------------------------------------------------

export async function saveEntryType(labelEn: string, labelAr: string): Promise<PResult<{ key: string }>> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const en = String(labelEn).trim(), ar = String(labelAr).trim();
  if (!en || !ar) return fail("A kind of entry needs a name in English and Arabic.");
  if (en.length > 60 || ar.length > 60) return fail("A kind's name can be up to 60 characters.");
  const key = typeKeyFromName(en);
  if (!key) return fail("Write the English name with letters (it makes the key of the kind).");
  if (BUILTIN_KEYS.includes(key)) return fail("That is already one of the built-in kinds.");
  if (await prisma.knowledgeEntryType.findUnique({ where: { key } })) return fail("There is already a kind with that name.");
  const last = await prisma.knowledgeEntryType.findFirst({ orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
  await prisma.knowledgeEntryType.create({ data: { key, labelEn: en, labelAr: ar, sortOrder: (last?.sortOrder ?? -1) + 1 } });
  await writeAudit(g.admin, "knowledge.type.create", "KnowledgeEntryType", key, null, { labelEn: en, labelAr: ar });
  touched();
  return { ok: true, key };
}

export async function deleteEntryType(key: string): Promise<PResult> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  if (await prisma.knowledgeEntry.count({ where: { type: key } })) return fail("Some entries still use this kind. Change their kind first.");
  await prisma.knowledgeEntryType.deleteMany({ where: { key } });
  await writeAudit(g.admin, "knowledge.type.delete", "KnowledgeEntryType", key, null, null);
  touched();
  return { ok: true };
}

// ---- import and export ---------------------------------------------------------------------------------------------------------

// Everything the filter finds, as a file. Internal entries are in it too (the file is for administrators); people's names, notes and ids are not.
export async function exportEntries(filter: KnowledgeFilter, format: "json" | "csv" = "json"): Promise<PResult<{ json: string; count: number; extension: "json" | "csv" }>> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const { entriesWhere, sectionAndDescendants } = await import("@/lib/knowledge/platform");
  const sections = await prisma.knowledgeSection.findMany({ select: { id: true, parentId: true } });
  const where = entriesWhere(filter, filter.sectionId ? sectionAndDescendants(sections, filter.sectionId) : undefined) as Prisma.KnowledgeEntryWhereInput;
  const rows = await prisma.knowledgeEntry.findMany({ where, orderBy: [{ sectionId: "asc" }, { sortOrder: "asc" }], take: 10_000, include: { section: { select: { key: true } } } });
  if (format === "csv") return { ok: true, count: rows.length, extension: "csv", json: entriesToCsv(rows.map((r) => exportRow(r as unknown as Parameters<typeof exportRow>[0]))) };
  return { ok: true, count: rows.length, extension: "json", json: JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), entries: rows.map((r) => exportRow(r as unknown as Parameters<typeof exportRow>[0])) }, null, 2) };
}

// Reads a file made by the export (or written by hand). Everything arrives as an unchecked draft.
export async function importEntries(raw: string): Promise<PResult<{ created: number; errors: string[] }>> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const parsed = parseImport(String(raw), await customKeys());
  const sections = await prisma.knowledgeSection.findMany({ select: { id: true, key: true } });
  const byKey = new Map(sections.map((s) => [s.key, s.id]));
  const errors = [...parsed.errors];
  const slugs = new Set(await takenSlugs());
  const create: Prisma.KnowledgeEntryCreateManyInput[] = [];
  const nextOrder = new Map<string, number>();
  for (const r of parsed.rows) {
    const sectionId = byKey.get(r.section);
    if (!sectionId) { errors.push(`“${r.titleEn || r.titleAr}”: there is no section with the key “${r.section}”.`); continue; }
    if (!nextOrder.has(sectionId)) nextOrder.set(sectionId, ((await prisma.knowledgeEntry.findFirst({ where: { sectionId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } }))?.sortOrder ?? -1) + 1);
    const order = nextOrder.get(sectionId)!;
    nextOrder.set(sectionId, order + 1);
    const slug = freeSlug(r.slug || r.titleEn || r.titleAr, slugs);
    slugs.add(slug);
    const contentEn = sanitizeRichHtml(r.contentEn), contentAr = sanitizeRichHtml(r.contentAr);
    create.push({
      sectionId, type: r.type, titleEn: r.titleEn, titleAr: r.titleAr, bodyEn: contentEn ? htmlToPlain(contentEn) : r.bodyEn, bodyAr: contentAr ? htmlToPlain(contentAr) : r.bodyAr, contentEn, contentAr,
      langMode: r.langMode, sourceUrl: r.sourceUrl, status: "DRAFT", visibility: r.visibility, slug, tags: r.tags, topics: r.topics, visible: true, sortOrder: order, updatedByName: g.admin.name,
    });
  }
  if (create.length) await prisma.knowledgeEntry.createMany({ data: create });
  await writeAudit(g.admin, "knowledge.import", "KnowledgeEntry", null, null, { created: create.length, errors: errors.length });
  touched();
  return { ok: true, created: create.length, errors: errors.slice(0, 50) };
}

