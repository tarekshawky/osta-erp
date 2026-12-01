// What goes on the website when a place is published. Pure rules, no database.
import { PlaceInput, emptyText, readFacts, readFaqs, readText, type Coverage, type PlaceInputValue, type PlaceText } from "./places";

export type Publication = { content: PlaceInputValue; verifiedAt: string };

// The stored copy is JSON: read it forgivingly, and treat anything unreadable as not published.
export function readPublication(v: unknown): Publication | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { content?: Record<string, unknown>; verifiedAt?: unknown };
  const c = o.content;
  if (!c) return null;
  const parsed = PlaceInput.safeParse({ ...c, text: readText(c.text), facts: readFacts(c.facts), faqs: readFaqs(c.faqs) });
  return parsed.success ? { content: parsed.data, verifiedAt: typeof o.verifiedAt === "string" ? o.verifiedAt : "" } : null;
}

// Only what a visitor could notice. The team's name and the fact sources are never shown, so changing them alone needs no
// new publication.
const visible = (c: PlaceInputValue) => JSON.stringify([
  c.kind, c.emirateId, c.parentId, c.nameEn, c.nameAr, c.slug, c.coverage, c.officeId, [...c.services].sort(), [...c.nearbyIds].sort(), c.imageUrl,
  c.text, c.facts.map((f) => [f.textEn, f.textAr]), c.faqs,
]);
export const hasUnpublishedChanges = (published: PlaceInputValue, saved: PlaceInputValue) => visible(published) !== visible(saved);

// A published address never ends with a slash: that is the form the website serves.
export const livePath = (path: string) => path.replace(/\/+$/, "");

export function publishProblem(p: { gatePasses: boolean; toFix: number; isCompound: boolean; parentPublished: boolean }): string | null {
  if (!p.gatePasses) return `The quality gate still has ${p.toFix} to fix. Save your changes, then fix what it lists.`;
  if (p.isCompound && !p.parentPublished) return "Publish the area this compound is in first.";
  return null;
}

// What visitors may be told about coverage: if either the published copy or the latest save is more careful, say that.
export function shownCoverage(published: Coverage, saved: Coverage): Coverage {
  if (saved === "soon" || published === "soon") return "soon";
  return saved === "limited" || published === "limited" ? "limited" : "active";
}

export type Named = { slug: string; nameEn: string; nameAr: string };
export type PlaceLink = { path: string; nameEn: string; nameAr: string };
export type PublicPlace = {
  path: string; kind: "area" | "compound"; nameEn: string; nameAr: string; coverage: Coverage; noindex: boolean;
  emirate: { slug: string; nameEn: string; nameAr: string; pageSlug: string | null };
  parent: PlaceLink | null;
  text: PlaceText;
  facts: { textEn: string; textAr: string }[];
  faqs: PlaceInputValue["faqs"];
  imageUrl: string;
  services: Named[];
  nearby: PlaceLink[];
  compounds: PlaceLink[];
  office: { nameEn: string; nameAr: string; addressEn: string; addressAr: string; phone: string; telHref: string; mapsUrl: string; businessProfileUrl: string } | null;
  publishedAt: string; verifiedAt: string;
  pending?: boolean; // not published yet: the page only says "coming soon"
};

export function toPublicPlace(content: PlaceInputValue, ctx: {
  path: string; savedCoverage: Coverage; emirate: PublicPlace["emirate"]; parent: PlaceLink | null; services: Named[]; nearby: PlaceLink[]; compounds: PlaceLink[];
  office: PublicPlace["office"]; publishedAt: string; verifiedAt: string;
}): PublicPlace {
  const coverage = shownCoverage(content.coverage, ctx.savedCoverage);
  return {
    path: ctx.path, kind: content.kind, nameEn: content.nameEn, nameAr: content.nameAr, coverage,
    // A "coming soon" page stays out of search results.
    noindex: coverage === "soon",
    emirate: ctx.emirate, parent: ctx.parent, text: content.text,
    // Sources are the team's own notes: they never leave the admin.
    facts: content.facts.filter((f) => f.textEn.trim() || f.textAr.trim()).map((f) => ({ textEn: f.textEn, textAr: f.textAr })),
    faqs: content.faqs.filter((f) => (f.questionEn.trim() && f.answerEn.trim()) || (f.questionAr.trim() && f.answerAr.trim())),
    imageUrl: content.imageUrl,
    // In the order the website lists its services; one that is no longer published is left out.
    services: ctx.services.filter((s) => content.services.includes(s.slug)),
    nearby: ctx.nearby, compounds: ctx.compounds, office: ctx.office, publishedAt: ctx.publishedAt, verifiedAt: ctx.verifiedAt,
  };
}

// Every place has an address on the website from the moment it is added. Until it is published, that page says only that it
// is coming: the names and the way to ask. Nothing typed in the draft is sent, so nothing unchecked (services, facts,
// answers, team, office, coverage) can reach visitors, and it stays out of search results.
export function soonPlace(p: { kind: string; nameEn: string; nameAr: string; path: string; emirate: PublicPlace["emirate"]; parent: PlaceLink | null }): PublicPlace {
  return {
    path: p.path, kind: p.kind === "compound" ? "compound" : "area", nameEn: p.nameEn, nameAr: p.nameAr, coverage: "soon", noindex: true, pending: true,
    emirate: p.emirate, parent: p.parent, text: emptyText(), facts: [], faqs: [], imageUrl: "", services: [], nearby: [], compounds: [], office: null, publishedAt: "", verifiedAt: "",
  };
}
