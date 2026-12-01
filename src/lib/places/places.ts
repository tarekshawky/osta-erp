// Location Manager: areas and compounds under an emirate. Pure rules, shared by the screen and the server actions.
// The quality gate here is section 7 of the Location Pages spec: it decides whether a page may be published.
import { z } from "zod";
import { closestMatch, maskNames } from "@/lib/seo/similarity";

export const KINDS = ["area", "compound"] as const;
export const COVERAGE = ["active", "limited", "soon"] as const;
export type Coverage = (typeof COVERAGE)[number];
export const COVERAGE_LABEL: Record<Coverage, string> = { active: "Active", limited: "Limited coverage", soon: "Coming soon" };
export const STAGES = ["draft", "review"] as const;

export const SIMILARITY_LIMIT = 0.4;
export const MIN_FACTS = 3;
export const MIN_QUESTIONS = 4;
export const STALE_DAYS = 90;
export const SHORT_WORDS = 150;
export const TITLE_MAX = 70;
export const DESCRIPTION_MIN = 50;
export const DESCRIPTION_MAX = 170;

export const TEXT_KEYS = [
  "h1En", "h1Ar", "answerEn", "answerAr", "introEn", "introAr", "localEn", "localAr",
  "imageAltEn", "imageAltAr", "seoTitleEn", "seoTitleAr", "seoDescriptionEn", "seoDescriptionAr",
] as const;
export type TextKey = (typeof TEXT_KEYS)[number];
export type PlaceText = Record<TextKey, string>;
export type Fact = { textEn: string; textAr: string; source: string };
export type Faq = { questionEn: string; questionAr: string; answerEn: string; answerAr: string };

const line = (max: number) => z.string().trim().max(max);
export const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const PlaceInput = z.object({
  kind: z.enum(KINDS),
  emirateId: z.string().min(1, "Choose the emirate."),
  parentId: z.string().nullable(),
  nameEn: line(80).min(1, "The English name is required."),
  nameAr: line(80).min(1, "The Arabic name is required."),
  slug: line(60).regex(SLUG, "The address name takes small English letters, numbers and single hyphens, for example al-yasmeen."),
  coverage: z.enum(COVERAGE),
  team: line(80),
  officeId: z.string().nullable(),
  services: z.array(z.string().max(160)).max(40),
  nearbyIds: z.array(z.string().max(40)).max(20),
  imageUrl: line(600).refine((v) => v === "" || /^(\/(?!\/)|https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(v), "Choose an image from the library."),
  text: z.object(Object.fromEntries(TEXT_KEYS.map((k) => [k, line(4000)])) as Record<TextKey, z.ZodString>),
  facts: z.array(z.object({ textEn: line(400), textAr: line(400), source: line(600) })).max(30),
  faqs: z.array(z.object({ questionEn: line(200), questionAr: line(200), answerEn: line(900), answerAr: line(900) })).max(20),
});
export type PlaceInputValue = z.infer<typeof PlaceInput>;

export const emptyText = (): PlaceText => Object.fromEntries(TEXT_KEYS.map((k) => [k, ""])) as PlaceText;

// What is stored as JSON may be older or hand-edited: read it forgivingly.
export function readText(v: unknown): PlaceText {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return Object.fromEntries(TEXT_KEYS.map((k) => [k, typeof o[k] === "string" ? (o[k] as string) : ""])) as PlaceText;
}
function readRows<K extends string>(v: unknown, keys: readonly K[]): Record<K, string>[] {
  if (!Array.isArray(v)) return [];
  return v.filter((r) => r && typeof r === "object").map((r) => Object.fromEntries(keys.map((k) => [k, String((r as Record<string, unknown>)[k] ?? "")])) as Record<K, string>);
}
export const readFacts = (v: unknown): Fact[] => readRows(v, ["textEn", "textAr", "source"] as const);
export const readFaqs = (v: unknown): Faq[] => readRows(v, ["questionEn", "questionAr", "answerEn", "answerAr"] as const);

// The address the page will have once the public pages exist: /locations/{emirate}/{area}/ and a third level for a compound.
export function placePath(emirateSlug: string, slug: string, parentSlug?: string | null): string {
  return `/locations/${emirateSlug}/${parentSlug ? `${parentSlug}/` : ""}${slug}/`;
}

export function slugFrom(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

// Where a place may sit: an area directly under its emirate, a compound inside an area of the same emirate.
export function positionProblem(
  p: { id: string | null; kind: string; emirateId: string; parentId: string | null; hasChildren: boolean },
  parent: { id: string; kind: string; emirateId: string } | null
): string | null {
  if (p.kind === "area") return p.parentId ? "An area sits directly under its emirate." : null;
  if (!p.parentId || !parent) return "Choose the area this compound is in.";
  if (parent.id === p.id) return "A compound cannot be inside itself.";
  if (parent.kind !== "area") return "A compound can only be inside an area.";
  if (parent.emirateId !== p.emirateId) return "The area is in a different emirate.";
  if (p.hasChildren) return "This area has compounds inside it. Move them first.";
  return null;
}

type Content = Pick<PlaceInputValue, "nameEn" | "nameAr" | "slug" | "coverage" | "team" | "officeId" | "services" | "nearbyIds" | "imageUrl" | "text" | "facts" | "faqs">;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// The team confirms what is covered and by whom. Changing any of that needs a new confirmation.
export const coverageChanged = (a: Content, b: Content) =>
  a.coverage !== b.coverage || a.team !== b.team || a.officeId !== b.officeId || !same([...a.services].sort(), [...b.services].sort());

// "No invented team, branch or address" is checked by a person reading the text: any change to what visitors read needs a new check.
export const claimsChanged = (a: Content, b: Content) =>
  a.nameEn !== b.nameEn || a.nameAr !== b.nameAr || a.team !== b.team || a.officeId !== b.officeId || !same(a.text, b.text) || !same(a.facts, b.facts) || !same(a.faqs, b.faqs);

const words = (s: string) => s.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
const hasGap = (s: string) => /\[[^\]]*\]/.test(s);
const filled = (...v: string[]) => v.every((s) => s.trim() !== "" && !hasGap(s));

export const goodFacts = (facts: Fact[]) => {
  const seen = new Set<string>();
  return facts.filter((f) => {
    const key = f.textEn.trim().toLowerCase();
    if (!filled(f.textEn, f.textAr, f.source) || f.source.trim().length < 5 || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

// The page's own words, without the shared blocks every area page repeats.
export function ownText(c: { text: PlaceText; facts: Fact[]; faqs: Faq[] }, lang: "en" | "ar"): string {
  const L = lang === "en" ? "En" : "Ar";
  return [
    c.text[`h1${L}`], c.text[`answer${L}`], c.text[`intro${L}`], c.text[`local${L}`],
    ...c.facts.map((f) => f[`text${L}`]),
    ...c.faqs.flatMap((f) => [f[`question${L}`], f[`answer${L}`]]),
  ].join(" ").replace(/\s+/g, " ").trim();
}

export type OtherPage = { label: string; names: { en: string[]; ar: string[] }; en: string; ar: string; answers: string[] };

// Names are swapped for one placeholder on both sides, so a page that only changes the area name counts as the same page.
// Longest first, so "Al Rashidiya 1" is replaced before "Al Rashidiya".
const masked = (text: string, names: string[]) => maskNames(text, [...names].sort((a, b) => b.length - a.length));
const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const maskedAnswer = (answer: string, names: string[]) => flat(masked(answer, names));

export type GateItem = { id: string; ok: boolean; label: string; detail: string; fix: string };
export type Gate = { items: GateItem[]; warnings: string[]; toFix: number; passes: boolean };

export type GateInput = {
  place: Content & {
    coverageConfirmedAt: Date | string | null;
    claimsCheckedAt: Date | string | null;
    claimsCheckedById: string | null;
    updatedById: string | null;
  };
  names: { en: string[]; ar: string[] }; // the place, its parent and its emirate
  others: OtherPage[];
  nearbyServed: number; // chosen nearby areas that exist and are Active or Limited
  servicePages: number; // chosen services that have a published service page
  emiratePage: boolean; // the emirate has a published page
  slugTaken: boolean;
  titleTaken: boolean;
  now?: Date;
};

export function qualityGate(g: GateInput): Gate {
  const p = g.place;
  const facts = goodFacts(p.facts);
  const items: GateItem[] = [];
  const add = (id: string, ok: boolean, label: string, detail: string, fix: string) => items.push({ id, ok, label, detail, fix: ok ? "" : fix });

  const served = p.coverage !== "soon";
  add("coverage", served && !!p.coverageConfirmedAt, "Coverage confirmed by the team", served ? "" : "Coming soon",
    served ? "The responsible team confirms the status and services, then press “Confirm coverage”." : "Only Active or Limited coverage pages can be published.");

  add("facts", facts.length >= MIN_FACTS, `${MIN_FACTS} or more verified local facts with sources`, String(facts.length),
    "Each fact needs English, Arabic and a source or a note on how it was checked. Repeated facts count once.");

  const scores = (["en", "ar"] as const).map((lang) => {
    const mine = masked(ownText(p, lang), g.names[lang]);
    const best = closestMatch(mine, g.others.map((o) => ({ label: o.label, text: masked(o[lang], o.names[lang]) })));
    return { enough: words(mine) >= 20, best };
  });
  const closest = scores.map((s) => s.best).filter((b) => !!b).sort((a, b) => b!.score - a!.score)[0] ?? null;
  const enough = scores.every((s) => s.enough);
  add("similarity", enough && (closest?.score ?? 0) < SIMILARITY_LIMIT, "Different from other area pages",
    !enough ? "Not enough text" : closest && closest.score > 0 ? `${Math.round(closest.score * 100)}% like ${closest.label}` : "0% similar",
    !enough ? "Write the page text in both languages first." : `It must stay below ${SIMILARITY_LIMIT * 100}%. Write what is true only for this place.`);

  const elsewhere = new Set(g.others.flatMap((o) => o.answers));
  const asked = new Set<string>();
  const answered = new Set<string>();
  const questions = p.faqs.filter((f) => {
    if (!filled(f.questionEn, f.questionAr, f.answerEn, f.answerAr)) return false;
    const q = flat(f.questionEn);
    const a = maskedAnswer(f.answerEn, g.names.en);
    if (asked.has(q) || answered.has(a) || elsewhere.has(a)) return false;
    asked.add(q);
    answered.add(a);
    return true;
  }).length;
  add("questions", questions >= MIN_QUESTIONS, `${MIN_QUESTIONS} or more questions answered for this place`, String(questions),
    "Each needs question and answer in both languages. An answer copied from another area (even with the name changed) does not count.");

  const links = [g.nearbyServed > 0, g.servicePages > 0, g.emiratePage].filter(Boolean).length;
  const missingLinks = [!g.nearbyServed && "a nearby area that is Active or Limited", !g.servicePages && "a ticked service with a service page", !g.emiratePage && "a published page for the emirate"].filter(Boolean);
  add("links", links === 3, "Links: nearby area, service page, emirate page", `${links} of 3`, `Still needed: ${missingLinks.join(", ")}.`);

  const t = p.text;
  const search: string[] = [];
  if (!filled(t.h1En, t.h1Ar)) search.push("H1 in both languages");
  if (!filled(t.seoTitleEn, t.seoTitleAr)) search.push("SEO title in both languages");
  else if (t.seoTitleEn.length > TITLE_MAX || t.seoTitleAr.length > TITLE_MAX) search.push(`titles of ${TITLE_MAX} characters or fewer`);
  if (![t.seoDescriptionEn, t.seoDescriptionAr].every((d) => filled(d) && d.length >= DESCRIPTION_MIN && d.length <= DESCRIPTION_MAX)) {
    search.push(`descriptions of ${DESCRIPTION_MIN} to ${DESCRIPTION_MAX} characters in both languages`);
  }
  if (g.titleTaken) search.push("a title no other area uses");
  if (g.slugTaken) search.push("an address name no other place uses");
  add("search", search.length === 0, "H1, title, description and address", "", `Still needed: ${search.join(", ")}.`);

  const gaps = [...Object.values(t), ...p.facts.flatMap((f) => [f.textEn, f.textAr, f.source]), ...p.faqs.flatMap((f) => Object.values(f))].filter(hasGap).length;
  add("gaps", gaps === 0, "No unfilled [gaps] in the text", gaps ? String(gaps) : "", "Replace every [bracketed] part with a real fact, or remove it.");

  add("claims", !!p.claimsCheckedAt, "A person checked: no invented team, branch or address", "", "Read the page text, then press “I checked the claims”.");

  const warnings: string[] = [];
  if (words(ownText(p, "en")) < SHORT_WORDS) warnings.push(`Short page: under ${SHORT_WORDS} words of its own.`);
  if (p.imageUrl && !(p.text.imageAltEn.trim() && p.text.imageAltAr.trim())) warnings.push("The image has no alt text in both languages.");
  if (!p.imageUrl) warnings.push("No image.");
  const confirmed = p.coverageConfirmedAt ? new Date(p.coverageConfirmedAt) : null;
  if (!confirmed || (g.now ?? new Date()).getTime() - confirmed.getTime() > STALE_DAYS * 86_400_000) warnings.push(`Not verified in the last ${STALE_DAYS} days.`);
  if (!p.claimsCheckedById || p.claimsCheckedById === p.updatedById) warnings.push("No review by a second person.");

  const toFix = items.filter((i) => !i.ok).length;
  return { items, warnings, toFix, passes: toFix === 0 };
}
