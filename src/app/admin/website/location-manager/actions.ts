"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { guardPermission, writeAudit } from "@/lib/adminGuard";
import type { Permission } from "@/lib/permissions";
import { Prisma, type Place } from "@/generated/prisma";
import { revalidateSite } from "@/lib/cms/publish";
import { redirectAddress } from "@/lib/cms/pageTreeDb";
import { createPreviewToken } from "@/lib/cms/pageRules";
import { loadBoard } from "@/lib/places/data";
import { contentOfRow } from "@/lib/places/publicData";
import { livePath, publishProblem } from "@/lib/places/publication";
import { withStarter } from "@/lib/places/starter";
import { PlaceInput, STAGES, claimsChanged, coverageChanged, ownText, positionProblem, readFacts, readFaqs, readText, type Coverage, type PlaceInputValue } from "@/lib/places/places";

// Only "Publish" and "Unpublish" change the public website. Saving keeps the live page as it was published.
export type PlaceResult = { ok: boolean; error?: string; id?: string };
const fail = (error: string): PlaceResult => ({ ok: false, error });
const done = (id?: string): PlaceResult => {
  revalidatePath("/admin/website/location-manager");
  return { ok: true, id };
};

// Writing needs "edit locations". Confirming coverage, checking claims and deleting need "publish locations".
const EDIT: Permission = "locations.edit";
const PUBLISH: Permission = "locations.publish";
const GONE = "That place no longer exists.";
const CHANGED = "Someone saved this place since you opened it. Reload the page, check their changes, then try again.";

const contentOf = (p: Place): PlaceInputValue => ({
  kind: p.kind === "compound" ? "compound" : "area", emirateId: p.emirateId, parentId: p.parentId, nameEn: p.nameEn, nameAr: p.nameAr, slug: p.slug,
  coverage: p.coverage as Coverage, team: p.team, officeId: p.officeId, services: p.services, nearbyIds: p.nearbyIds, imageUrl: p.imageUrl,
  text: readText(p.text), facts: readFacts(p.facts), faqs: readFaqs(p.faqs),
});
const columns = (v: PlaceInputValue) => ({
  ...v,
  text: v.text as unknown as Prisma.InputJsonValue,
  facts: v.facts as unknown as Prisma.InputJsonValue,
  faqs: v.faqs as unknown as Prisma.InputJsonValue,
});
const lastInGroup = async (emirateId: string, parentId: string | null) =>
  (await prisma.place.findFirst({ where: { emirateId, parentId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } }))?.sortOrder ?? -1;

// Everything the form cannot be trusted for. `id` is null for a new place.
async function placementProblem(id: string | null, v: PlaceInputValue, childSlugs: string[]): Promise<string | null> {
  const [emirate, parent, office, servicePages, nearby] = await Promise.all([
    prisma.serviceArea.findUnique({ where: { id: v.emirateId }, select: { kind: true } }),
    v.parentId ? prisma.place.findUnique({ where: { id: v.parentId }, select: { id: true, kind: true, emirateId: true } }) : null,
    v.officeId ? prisma.branch.findUnique({ where: { id: v.officeId }, select: { id: true } }) : null,
    prisma.servicePage.findMany({ where: { slug: { in: v.services } }, select: { slug: true } }),
    prisma.place.count({ where: { id: { in: v.nearbyIds } } }),
  ]);
  if (emirate?.kind !== "emirate") return "Choose the emirate.";
  const position = positionProblem({ id, kind: v.kind, emirateId: v.emirateId, parentId: v.parentId, hasChildren: childSlugs.length > 0 }, parent);
  if (position) return position;
  if (v.officeId && !office) return "That office no longer exists.";
  if (servicePages.length !== new Set(v.services).size) return "One of the chosen services no longer exists.";
  if (nearby !== new Set(v.nearbyIds).size || (id && v.nearbyIds.includes(id))) return "One of the nearby areas no longer exists.";
  if (childSlugs.includes(v.slug)) return `A compound inside this area already uses the address name “${v.slug}”.`;
  const clash = await prisma.place.findFirst({ where: { emirateId: v.emirateId, slug: { in: [v.slug, ...childSlugs] }, ...(id ? { id: { not: id }, OR: [{ parentId: null }, { parentId: { not: id } }] } : {}) }, select: { slug: true } });
  if (clash) return `Another place in this emirate already uses the address name “${clash.slug}”.`;
  return null;
}

export async function createPlace(input: { kind: string; emirateId: string; parentId: string | null; nameEn: string; nameAr: string; slug: string }): Promise<PlaceResult> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  // A new place starts as Coming soon with nothing confirmed.
  const parsed = PlaceInput.safeParse({ ...input, coverage: "soon", team: "", officeId: null, services: [], nearbyIds: [], imageUrl: "", text: readText({}), facts: [], faqs: [] });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form.");
  const draft = parsed.data;
  const problem = await placementProblem(null, draft, []);
  if (problem) return fail(problem);
  // The page starts as a draft with its titles and descriptions already written from the names.
  const [emirate, parent] = await Promise.all([
    prisma.serviceArea.findUnique({ where: { id: draft.emirateId }, select: { nameEn: true, nameAr: true } }),
    draft.parentId ? prisma.place.findUnique({ where: { id: draft.parentId }, select: { nameEn: true, nameAr: true } }) : null,
  ]);
  const v = { ...draft, text: withStarter(draft.text, { en: [draft.nameEn, parent?.nameEn ?? "", emirate?.nameEn ?? ""], ar: [draft.nameAr, parent?.nameAr ?? "", emirate?.nameAr ?? ""] }) };
  const made = await prisma.place.create({
    data: {
      ...columns(v), sortOrder: (await lastInGroup(v.emirateId, v.parentId)) + 1, updatedById: g.admin.id, updatedByName: g.admin.name,
      versions: { create: { content: v as unknown as Prisma.InputJsonValue, changedByName: g.admin.name } },
    },
  });
  await writeAudit(g.admin, "place.create", "Place", made.id, null, { nameEn: v.nameEn, slug: v.slug, kind: v.kind });
  await revalidateSite(["locations"]);
  return done(made.id);
}

async function apply(before: Place, v: PlaceInputValue, admin: { id: string; name: string }, action: string): Promise<PlaceResult> {
  const children = await prisma.place.findMany({ where: { parentId: before.id }, select: { id: true, slug: true } });
  const problem = await placementProblem(before.id, v, children.map((c) => c.slug));
  if (problem) return fail(problem);
  const old = contentOf(before);
  const moved = old.emirateId !== v.emirateId || old.parentId !== v.parentId;
  const clearCoverage = coverageChanged(old, v) || old.emirateId !== v.emirateId;
  const clearClaims = claimsChanged(old, v) || old.emirateId !== v.emirateId;
  const order = moved ? (await lastInGroup(v.emirateId, v.parentId)) + 1 : before.sortOrder;

  await prisma.$transaction(async (tx) => {
    // Compounds follow their area into another emirate.
    if (old.emirateId !== v.emirateId && children.length) {
      await tx.place.updateMany({ where: { parentId: before.id }, data: { emirateId: v.emirateId, coverageConfirmedAt: null, coverageConfirmedByName: "", claimsCheckedAt: null, claimsCheckedById: null, claimsCheckedByName: "" } });
    }
    await tx.place.update({
      where: { id: before.id },
      data: {
        ...columns(v), sortOrder: order, updatedById: admin.id, updatedByName: admin.name,
        ...(clearCoverage ? { coverageConfirmedAt: null, coverageConfirmedByName: "" } : {}),
        ...(clearClaims ? { claimsCheckedAt: null, claimsCheckedById: null, claimsCheckedByName: "" } : {}),
      },
    });
    await tx.placeVersion.create({ data: { placeId: before.id, content: v as unknown as Prisma.InputJsonValue, changedByName: admin.name } });
  });
  await writeAudit(admin, action, "Place", before.id, old, v);
  // An unpublished place's address and name show on its "coming soon" page.
  if (!before.publishedPath && (old.slug !== v.slug || old.nameEn !== v.nameEn || old.nameAr !== v.nameAr || moved)) await revalidateSite(["locations"]);
  return done(before.id);
}

export async function savePlace(id: string, input: PlaceInputValue, seenUpdatedAt: string): Promise<PlaceResult> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const parsed = PlaceInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form.");
  const before = await prisma.place.findUnique({ where: { id } });
  if (!before) return fail(GONE);
  if (before.updatedAt.toISOString() !== seenUpdatedAt) return fail(CHANGED);
  return apply(before, parsed.data, g.admin, "place.save");
}

// Both confirmations must be about what the person is looking at.
export async function setConfirmation(id: string, which: "coverage" | "claims", on: boolean, seenUpdatedAt: string): Promise<PlaceResult> {
  const g = await guardPermission(PUBLISH);
  if (!g.ok) return fail(g.error);
  const p = await prisma.place.findUnique({ where: { id } });
  if (!p) return fail(GONE);
  if (p.updatedAt.toISOString() !== seenUpdatedAt) return fail(CHANGED);
  if (on && which === "coverage") {
    if (p.coverage === "soon") return fail("Set the status to Active or Limited coverage first.");
    if (!p.team.trim()) return fail("Enter the team responsible first.");
    if (!p.services.length) return fail("Tick the services available here first.");
  }
  if (on && which === "claims") {
    const c = contentOf(p);
    if (!ownText(c, "en") || !ownText(c, "ar")) return fail("There is no page text to check yet.");
  }
  const data = which === "coverage"
    ? { coverageConfirmedAt: on ? new Date() : null, coverageConfirmedByName: on ? g.admin.name : "" }
    : { claimsCheckedAt: on ? new Date() : null, claimsCheckedById: on ? g.admin.id : null, claimsCheckedByName: on ? g.admin.name : "" };
  await prisma.place.update({ where: { id }, data });
  await writeAudit(g.admin, `place.${which}.${on ? "confirm" : "clear"}`, "Place", id, null, { nameEn: p.nameEn, coverage: p.coverage, team: p.team });
  return done(id);
}

export async function setStage(id: string, stage: string): Promise<PlaceResult> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  if (!(STAGES as readonly string[]).includes(stage)) return fail("Choose Draft or Review.");
  const p = await prisma.place.findUnique({ where: { id }, select: { stage: true } });
  if (!p) return fail(GONE);
  await prisma.place.update({ where: { id }, data: { stage } });
  await writeAudit(g.admin, "place.stage", "Place", id, { stage: p.stage }, { stage });
  return done(id);
}

export async function movePlaceInOrder(id: string, direction: "up" | "down"): Promise<PlaceResult> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const p = await prisma.place.findUnique({ where: { id }, select: { emirateId: true, parentId: true } });
  if (!p) return fail(GONE);
  const group = await prisma.place.findMany({ where: { emirateId: p.emirateId, parentId: p.parentId }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }], select: { id: true } });
  const at = group.findIndex((x) => x.id === id);
  const to = direction === "up" ? at - 1 : at + 1;
  if (to < 0 || to >= group.length) return done(id);
  [group[at], group[to]] = [group[to], group[at]];
  // updatedAt is left alone: the order is not part of what anyone reads or confirms.
  await prisma.$transaction(group.map((x, i) => prisma.$executeRaw`UPDATE "Place" SET "sortOrder" = ${i} WHERE "id" = ${x.id}`));
  await writeAudit(g.admin, "place.reorder", "Place", id, null, { direction });
  return done(id);
}

export async function deletePlace(id: string): Promise<PlaceResult> {
  const g = await guardPermission(PUBLISH);
  if (!g.ok) return fail(g.error);
  const p = await prisma.place.findUnique({ where: { id }, include: { _count: { select: { children: true } } } });
  if (!p) return fail(GONE);
  if (p._count.children) return fail("This area has compounds inside it. Move or delete them first.");
  if (p.publishedPath) return fail("This page is on the website. Unpublish it first, then delete it.");
  const pointing = await prisma.place.findMany({ where: { nearbyIds: { has: id } }, select: { id: true, nearbyIds: true } });
  await prisma.$transaction([
    ...pointing.map((o) => prisma.place.update({ where: { id: o.id }, data: { nearbyIds: o.nearbyIds.filter((n) => n !== id) } })),
    prisma.place.delete({ where: { id } }),
  ]);
  await writeAudit(g.admin, "place.delete", "Place", id, contentOf(p), null);
  await revalidateSite(["locations"]);
  return done();
}

// --- the website ------------------------------------------------------------------------------------------------------------
const slugsOf = (...paths: string[]) => [...new Set(["locations", ...paths.filter(Boolean).map((x) => x.slice(1))])];

export async function publishPlace(id: string, seenUpdatedAt: string): Promise<PlaceResult> {
  const g = await guardPermission(PUBLISH);
  if (!g.ok) return fail(g.error);
  const p = await prisma.place.findUnique({ where: { id } });
  if (!p) return fail(GONE);
  if (p.updatedAt.toISOString() !== seenUpdatedAt) return fail(CHANGED);
  // The gate is worked out here again from what is saved: the button on the screen is not trusted.
  const board = await loadBoard();
  const row = board.places.find((x) => x.id === id);
  if (!row) return fail(GONE);
  const parent = p.parentId ? board.places.find((x) => x.id === p.parentId) : null;
  const problem = publishProblem({ gatePasses: row.gate.passes, toFix: row.gate.toFix, isCompound: p.kind === "compound", parentPublished: !!parent?.publishedPath });
  if (problem) return fail(problem);

  const content = contentOfRow(p);
  const path = livePath(row.path);
  const old = p.publishedPath;
  const touched = [path, old];
  const taken = await prisma.$transaction(async (tx) => {
    // One publication at a time, so two places cannot take one address between the check and the write.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('place-publish'))`;
    if (await tx.place.findFirst({ where: { id: { not: id }, publishedPath: path }, select: { id: true } })) return true;
    // An address that changed keeps working: the old one sends visitors to the new one.
    if (old && old !== path) await redirectAddress(tx, old, path);
    else await tx.cmsRedirect.deleteMany({ where: { fromPath: path } });
    // Published compounds live under their area's address, so they move with it.
    if (old && old !== path) {
      for (const child of await tx.place.findMany({ where: { parentId: id, publishedPath: { startsWith: `${old}/` } }, select: { id: true, publishedPath: true } })) {
        const to = `${path}${child.publishedPath.slice(old.length)}`;
        await redirectAddress(tx, child.publishedPath, to);
        await tx.place.update({ where: { id: child.id }, data: { publishedPath: to } });
        touched.push(child.publishedPath, to);
      }
    }
    await tx.place.update({
      where: { id },
      data: {
        publication: { content, verifiedAt: p.coverageConfirmedAt?.toISOString() ?? "" } as unknown as Prisma.InputJsonValue,
        publishedPath: path, publishedAt: new Date(), publishedByName: g.admin.name,
      },
    });
    return false;
  });
  if (taken) return fail("Another published place already uses this address. Change the address name first.");
  await writeAudit(g.admin, "place.publish", "Place", id, old ? { path: old } : null, { path, nameEn: p.nameEn });
  const emiratePage = board.emirates.find((e) => e.id === p.emirateId);
  await revalidateSite(slugsOf(...touched, emiratePage ? `/locations/${emiratePage.slug}` : ""));
  return done(id);
}

export async function unpublishPlace(id: string): Promise<PlaceResult> {
  const g = await guardPermission(PUBLISH);
  if (!g.ok) return fail(g.error);
  const p = await prisma.place.findUnique({ where: { id }, select: { publishedPath: true, nameEn: true } });
  if (!p) return fail(GONE);
  if (!p.publishedPath) return done(id);
  if (await prisma.place.count({ where: { parentId: id, publishedPath: { not: "" } } })) return fail("Unpublish the compounds inside this area first.");
  await prisma.place.update({ where: { id }, data: { publication: Prisma.DbNull, publishedPath: "", publishedAt: null, publishedByName: "" } });
  await writeAudit(g.admin, "place.unpublish", "Place", id, { path: p.publishedPath }, null);
  await revalidateSite(slugsOf(p.publishedPath));
  return done(id);
}

// A link to the saved draft on the website, good for 15 minutes.
export async function placePreviewUrl(id: string): Promise<{ ok: boolean; error?: string; url?: string }> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return { ok: false, error: g.error };
  const base = process.env.SITE_URL ?? (process.env.NODE_ENV === "production" ? "" : "http://localhost:3000");
  if (!base) return { ok: false, error: "Set the SITE_URL environment variable to enable previews." };
  if (!(await prisma.place.findUnique({ where: { id }, select: { id: true } }))) return { ok: false, error: GONE };
  return { ok: true, url: `${base.replace(/\/$/, "")}/preview/place/${id}?token=${createPreviewToken(`place:${id}`)}` };
}

export async function listVersions(placeId: string): Promise<{ id: string; at: string; by: string }[]> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return [];
  const rows = await prisma.placeVersion.findMany({ where: { placeId }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, createdAt: true, changedByName: true } });
  return rows.map((r) => ({ id: r.id, at: r.createdAt.toISOString(), by: r.changedByName }));
}

// Restoring brings the words and settings back as a new save. Where the place sits in the tree stays as it is now.
export async function restoreVersion(placeId: string, versionId: string, seenUpdatedAt: string): Promise<PlaceResult> {
  const g = await guardPermission(EDIT);
  if (!g.ok) return fail(g.error);
  const [p, version] = await Promise.all([prisma.place.findUnique({ where: { id: placeId } }), prisma.placeVersion.findUnique({ where: { id: versionId } })]);
  if (!p || !version || version.placeId !== placeId) return fail("That version no longer exists.");
  if (p.updatedAt.toISOString() !== seenUpdatedAt) return fail(CHANGED);
  const parsed = PlaceInput.safeParse({ ...(version.content as object), kind: p.kind, emirateId: p.emirateId, parentId: p.parentId });
  if (!parsed.success) return fail("That version can no longer be restored.");
  // Services and nearby areas deleted since then are left out.
  const [services, nearby, office] = await Promise.all([
    prisma.servicePage.findMany({ where: { slug: { in: parsed.data.services } }, select: { slug: true } }),
    prisma.place.findMany({ where: { id: { in: parsed.data.nearbyIds, not: placeId } }, select: { id: true } }),
    parsed.data.officeId ? prisma.branch.findUnique({ where: { id: parsed.data.officeId }, select: { id: true } }) : null,
  ]);
  return apply(p, { ...parsed.data, services: services.map((s) => s.slug), nearbyIds: nearby.map((n) => n.id), officeId: office?.id ?? null }, g.admin, "place.restore");
}
