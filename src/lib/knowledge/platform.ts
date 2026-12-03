// The knowledge platform: statuses, who may see an entry, kinds of entry, addresses, completeness, versions, search filters and
// import / export. Pure and unit-tested, like knowledge.ts, which keeps the rules about checking and the lines read from other screens.
import { entryProblems, isEntryType as isOldType, isSourceLink, placeholders, VERIFY_DAYS, type EntryText } from "./knowledge";

// ---- status and visibility -----------------------------------------------------------------------------------------------

export const STATUSES = ["DRAFT", "REVIEW", "PUBLISHED", "ARCHIVED"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = { DRAFT: "Draft", REVIEW: "Under review", PUBLISHED: "Published", ARCHIVED: "Archived" };
export const isStatus = (v: unknown): v is Status => (STATUSES as readonly unknown[]).includes(v);

export const VISIBILITIES = ["PUBLIC", "AI_ONLY", "INTERNAL"] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const VISIBILITY_LABEL: Record<Visibility, string> = { PUBLIC: "Public", AI_ONLY: "AI only", INTERNAL: "Internal" };
export const VISIBILITY_HINT: Record<Visibility, string> = {
  PUBLIC: "Shown on the website and open to search engines and AI assistants.",
  AI_ONLY: "Given to AI assistants through the knowledge feed, never shown on the website.",
  INTERNAL: "For administrators and staff only. It never leaves the admin.",
};
export const isVisibility = (v: unknown): v is Visibility => (VISIBILITIES as readonly unknown[]).includes(v);

export const LANG_MODES = ["both", "en", "ar"] as const;
export type LangMode = (typeof LANG_MODES)[number];
export const isLangMode = (v: unknown): v is LangMode => (LANG_MODES as readonly unknown[]).includes(v);

// ---- kinds of entry -------------------------------------------------------------------------------------------------------

// The built-in kinds. Administrators add more (Knowledge Center → kinds); a kind is stored as its key.
export const BUILTIN_TYPES = [
  { key: "FACT", label: "Company fact" },
  { key: "COMPANY_PROFILE", label: "Company profile" },
  { key: "SERVICE", label: "Service" },
  { key: "PRICING", label: "Pricing & package" },
  { key: "AREA", label: "Service area & community" },
  { key: "POLICY", label: "Policy & warranty" },
  { key: "FAQ", label: "FAQ" },
  { key: "GUIDE", label: "Technical guide" },
  { key: "ARTICLE", label: "Blog article" },
  { key: "COMPARISON", label: "Comparison" },
  { key: "CASE_STUDY", label: "Project & case study" },
  { key: "PROFILE", label: "Verified profile" },
  { key: "BRAND_ASSET", label: "Brand & media asset" },
  { key: "AI_INSTRUCTION", label: "AI instruction" },
] as const;
export const BUILTIN_KEYS: string[] = BUILTIN_TYPES.map((t) => t.key);

export const isTypeKey = (v: unknown): v is string => typeof v === "string" && (BUILTIN_KEYS.includes(v) || isOldType(v) || /^[A-Z][A-Z0-9_]{1,39}$/.test(v));

// The key of a kind the administrator names: "Safety Notes" becomes SAFETY_NOTES.
export function typeKeyFromName(name: string): string {
  const k = name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return /^[A-Z]/.test(k) && k.length >= 2 ? k : "";
}

export function typeLabel(key: string, custom: { key: string; labelEn: string }[] = []): string {
  return BUILTIN_TYPES.find((t) => t.key === key)?.label ?? custom.find((t) => t.key === key)?.labelEn ?? key;
}

// ---- limits ---------------------------------------------------------------------------------------------------------------

// Generous: a long guide is allowed. These only stop a mistake (a whole book pasted twice) from filling the database.
export const PLATFORM_LIMITS = { title: 300, text: 500_000, source: 500, note: 2_000, slug: 120, tag: 60, tags: 50, related: 100, links: 100, attachments: 50, section: 120, description: 1_000 };

// ---- text -----------------------------------------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'" };

// The plain text of rich text: what llms.txt and the JSON feed carry. Block ends become line breaks, tags go, entities are read.
export function htmlToPlain(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|pre|table|ul|ol)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(nbsp|amp|lt|gt|quot|apos|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// What an entry reads as in each language: the rich text when there is one, else the plain text typed before rich text existed.
export function plainBody(e: { bodyEn: string; bodyAr: string; contentEn?: string; contentAr?: string }) {
  return { en: e.contentEn?.trim() ? htmlToPlain(e.contentEn) : e.bodyEn.trim(), ar: e.contentAr?.trim() ? htmlToPlain(e.contentAr) : e.bodyAr.trim() };
}

// ---- addresses ------------------------------------------------------------------------------------------------------------

export function slugify(text: string): string {
  const s = text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
  return s.slice(0, PLATFORM_LIMITS.slug).replace(/-+$/g, "");
}

export const isSlug = (v: string) => /^[\p{L}\p{N}]+(-[\p{L}\p{N}]+)*$/u.test(v) && v.length <= PLATFORM_LIMITS.slug;

// A free address: the wanted one, or the wanted one with -2, -3 … until it is not taken.
export function freeSlug(wanted: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = slugify(wanted) || "entry";
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const next = `${base.slice(0, PLATFORM_LIMITS.slug - String(n).length - 1)}-${n}`;
    if (!used.has(next)) return next;
  }
}

// ---- who may see an entry -------------------------------------------------------------------------------------------------

export type EntryLike = EntryText & {
  contentEn?: string; contentAr?: string; langMode?: string; status?: string; visibility?: string; visible: boolean; verifiedAt: Date | string | null;
};

// Entries made before the platform are PUBLISHED, and hiding one was the visible switch: it still means "not published".
export function effectiveStatus(e: { status?: string; visible: boolean }): Status {
  const s = isStatus(e.status) ? e.status : "PUBLISHED";
  return s === "PUBLISHED" && !e.visible ? "DRAFT" : s;
}

const modeOf = (e: { langMode?: string }): LangMode => (isLangMode(e.langMode) ? e.langMode : "both");

// The text an entry needs, by language mode: what is missing stops it being checked and published.
export function platformProblems(e: EntryLike): string[] {
  const mode = modeOf(e);
  const body = plainBody({ bodyEn: e.bodyEn, bodyAr: e.bodyAr, contentEn: e.contentEn, contentAr: e.contentAr });
  const text = { titleEn: e.titleEn, titleAr: e.titleAr, bodyEn: body.en, bodyAr: body.ar, sourceUrl: e.sourceUrl };
  if (mode === "both") return entryProblems(text);
  // One language: the other one is simply not there, so only this one is asked for.
  const name = mode === "en" ? "English" : "Arabic";
  const title = mode === "en" ? text.titleEn : text.titleAr;
  const main = mode === "en" ? text.bodyEn : text.bodyAr;
  const out: string[] = [];
  const empty = [!title.trim() && `${name} title`, !main.trim() && `${name} text`].filter(Boolean);
  if (empty.length) out.push(`Missing: ${empty.join(", ")}.`);
  const open = [...new Set([title, main].flatMap(placeholders))];
  if (open.length) out.push(`Still to fill in: ${open.join(" ")}`);
  if (!text.sourceUrl.trim()) out.push("Add the source page.");
  else if (!isSourceLink(text.sourceUrl)) out.push("The source page must be an https:// address or a path that starts with /.");
  return out;
}

export type Audience = "public" | "ai" | "internal" | "none";

// Where an entry may go. Only published, checked, complete entries in a shown section leave the admin: PUBLIC ones for everybody,
// AI_ONLY ones for assistants. INTERNAL ones, drafts, entries under review and archived ones never leave.
export function audienceOf(e: EntryLike, sectionVisible: boolean): Audience {
  if (e.visibility === "INTERNAL") return "internal";
  if (!sectionVisible || effectiveStatus(e) !== "PUBLISHED" || !e.verifiedAt || platformProblems(e).length) return "none";
  return e.visibility === "AI_ONLY" ? "ai" : "public";
}

export type Language = "en" | "ar";
export const languagesOf = (e: { langMode?: string }): Language[] => (modeOf(e) === "both" ? ["en", "ar"] : [modeOf(e) as Language]);

// ---- completeness and review ----------------------------------------------------------------------------------------------

export type Completeness = { score: number; missing: string[] };

// A number for the dashboard: how much of what a good entry has is there.
export function completeness(e: EntryLike & { tags?: string[]; slug?: string; relatedIds?: string[]; serviceSlugs?: string[]; placeIds?: string[]; topics?: string[] }): Completeness {
  const mode = modeOf(e);
  const body = plainBody({ bodyEn: e.bodyEn, bodyAr: e.bodyAr, contentEn: e.contentEn, contentAr: e.contentAr });
  const checks: [string, boolean, number][] = [];
  if (mode !== "ar") checks.push(["English title", !!e.titleEn.trim(), 15], ["English text", !!body.en, 25]);
  if (mode !== "en") checks.push(["Arabic title", !!e.titleAr.trim(), 15], ["Arabic text", !!body.ar, 25]);
  checks.push(
    ["Source page", !!e.sourceUrl.trim(), 15],
    ["Tags", (e.tags?.length ?? 0) > 0, 5],
    ["Linked to a service, place, topic or entry", ((e.serviceSlugs?.length ?? 0) + (e.placeIds?.length ?? 0) + (e.topics?.length ?? 0) + (e.relatedIds?.length ?? 0)) > 0, 5],
  );
  const total = checks.reduce((n, c) => n + c[2], 0);
  const got = checks.filter((c) => c[1]).reduce((n, c) => n + c[2], 0);
  return { score: Math.round((got / total) * 100), missing: checks.filter((c) => !c[1]).map((c) => c[0]) };
}

export type ReviewState = "none" | "due-soon" | "overdue" | "ok";

// A review date the owner set: overdue once passed, "due soon" in the last 14 days. Without a date, the 90-day check rule applies elsewhere.
export function reviewState(reviewDueAt: Date | string | null | undefined, now: Date): ReviewState {
  if (!reviewDueAt) return "none";
  const left = new Date(reviewDueAt).getTime() - now.getTime();
  return left < 0 ? "overdue" : left < 14 * 86_400_000 ? "due-soon" : "ok";
}

export const staleCheck = (verifiedAt: Date | string | null, now: Date) => !!verifiedAt && now.getTime() - new Date(verifiedAt).getTime() > VERIFY_DAYS * 86_400_000;

// ---- versions -------------------------------------------------------------------------------------------------------------

export const VERSION_FIELDS = [
  "type", "titleEn", "titleAr", "bodyEn", "bodyAr", "contentEn", "contentAr", "langMode", "sourceUrl", "status", "visibility", "slug",
  "tags", "relatedIds", "serviceSlugs", "placeIds", "topics", "schemaOn", "note", "attachments",
] as const;
export type VersionContent = { [K in (typeof VERSION_FIELDS)[number]]?: unknown };

// A saved copy holds the text and the settings, picked by name (never the people, dates or checks: a restored entry must be checked again).
export function versionSnapshot(e: Record<string, unknown>): VersionContent {
  const out: VersionContent = {};
  for (const k of VERSION_FIELDS) if (k in e) out[k] = e[k];
  return out;
}

export function versionChanges(before: VersionContent, after: VersionContent): string[] {
  return VERSION_FIELDS.filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
}

// ---- search, filters and pages --------------------------------------------------------------------------------------------

export type KnowledgeFilter = {
  q?: string; sectionId?: string; type?: string; status?: string; visibility?: string; language?: string; tag?: string; needs?: string;
  page?: number; pageSize?: number;
};
export const PAGE_SIZES = [25, 50, 100] as const;

export function pageOf(f: KnowledgeFilter): { skip: number; take: number; page: number } {
  const take = (PAGE_SIZES as readonly number[]).includes(Number(f.pageSize)) ? Number(f.pageSize) : 25;
  const page = Math.max(1, Math.floor(Number(f.page) || 1));
  return { skip: (page - 1) * take, take, page };
}

type Where = Record<string, unknown>;

// The database filter for the entries list. `sectionIds` = the section and every section inside it.
export function entriesWhere(f: KnowledgeFilter, sectionIds?: string[]): Where {
  const and: Where[] = [];
  if (sectionIds?.length) and.push({ sectionId: { in: sectionIds } });
  else if (f.sectionId) and.push({ sectionId: f.sectionId });
  if (f.type) and.push({ type: f.type });
  if (f.status && isStatus(f.status)) {
    // "Published" means published and shown; an entry hidden the old way counts as a draft.
    and.push(f.status === "PUBLISHED" ? { status: "PUBLISHED", visible: true } : f.status === "DRAFT" ? { OR: [{ status: "DRAFT" }, { status: "PUBLISHED", visible: false }] } : { status: f.status });
  }
  if (f.visibility && isVisibility(f.visibility)) and.push({ visibility: f.visibility });
  if (f.tag) and.push({ tags: { has: f.tag } });
  if (f.language === "en") and.push({ langMode: { in: ["both", "en"] } });
  if (f.language === "ar") and.push({ langMode: { in: ["both", "ar"] } });
  if (f.needs === "unchecked") and.push({ verifiedAt: null });
  if (f.needs === "review") and.push({ reviewDueAt: { lt: new Date() } });
  const q = f.q?.trim();
  if (q) {
    const has = (field: string) => ({ [field]: { contains: q, mode: "insensitive" } });
    and.push({ OR: [has("titleEn"), has("titleAr"), has("bodyEn"), has("bodyAr"), has("slug"), has("sourceUrl"), { tags: { has: q.toLowerCase() } }] });
  }
  return and.length ? { AND: and } : {};
}

// A section and everything inside it.
export function sectionAndDescendants(sections: { id: string; parentId: string | null }[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const s of sections) if (s.parentId === out[i] && !out.includes(s.id)) out.push(s.id);
  return out;
}

// A section cannot be moved into itself or into what is inside it.
export const canMoveInto = (sections: { id: string; parentId: string | null }[], id: string, parentId: string | null) => parentId === null || !sectionAndDescendants(sections, id).includes(parentId);

// ---- tags and lists ----------------------------------------------------------------------------------------------------

export function cleanTags(input: unknown): string[] {
  const list = Array.isArray(input) ? input : typeof input === "string" ? input.split(",") : [];
  return [...new Set(list.map((t) => String(t).trim().toLowerCase().replace(/\s+/g, " ").slice(0, PLATFORM_LIMITS.tag)).filter(Boolean))].slice(0, PLATFORM_LIMITS.tags);
}

export const cleanIds = (input: unknown, max: number): string[] => (Array.isArray(input) ? [...new Set(input.map((x) => String(x).trim()).filter(Boolean))].slice(0, max) : []);

// ---- the entry, checked before it is saved -------------------------------------------------------------------------------------

// Files, videos and pictures that go with an entry. An address is https:// or a path on this website; nothing else is ever stored.
export const ATTACHMENT_KINDS = ["file", "video", "image"] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];
export type Attachment = { url: string; name: string; kind: AttachmentKind };
const SAFE_ADDRESS = /^(https:\/\/[^\s]+|\/(?!\/)[^\s]*)$/;

export function cleanAttachments(input: unknown): Attachment[] {
  if (!Array.isArray(input)) return [];
  const out: Attachment[] = [];
  for (const a of input) {
    if (!a || typeof a !== "object") continue;
    const o = a as Record<string, unknown>;
    const url = typeof o.url === "string" ? o.url.trim() : "";
    const kind = (ATTACHMENT_KINDS as readonly unknown[]).includes(o.kind) ? (o.kind as AttachmentKind) : "file";
    if (!SAFE_ADDRESS.test(url) || url.length > 2000) continue;
    out.push({ url, kind, name: (typeof o.name === "string" ? o.name.trim() : "").slice(0, 200) });
    if (out.length >= PLATFORM_LIMITS.attachments) break;
  }
  return out;
}

// A video address that can be shown inside the page: YouTube and Vimeo become their embed address, a direct video file plays as it is.
export function videoEmbed(url: string): { kind: "embed" | "file"; src: string } | null {
  try {
    const u = new URL(url, "https://example.invalid");
    const host = u.hostname.replace(/^www\./, "");
    if (host === "youtu.be" && /^\/[\w-]{6,20}$/.test(u.pathname)) return { kind: "embed", src: `https://www.youtube-nocookie.com/embed${u.pathname}` };
    if ((host === "youtube.com" || host === "m.youtube.com") && u.pathname === "/watch" && /^[\w-]{6,20}$/.test(u.searchParams.get("v") ?? "")) return { kind: "embed", src: `https://www.youtube-nocookie.com/embed/${u.searchParams.get("v")}` };
    if ((host === "youtube.com") && /^\/embed\/[\w-]{6,20}$/.test(u.pathname)) return { kind: "embed", src: `https://www.youtube-nocookie.com${u.pathname}` };
    if (host === "vimeo.com" && /^\/\d{5,12}$/.test(u.pathname)) return { kind: "embed", src: `https://player.vimeo.com/video${u.pathname}` };
    if (/\.(mp4|webm|ogg)$/i.test(u.pathname) && (url.startsWith("https://") || url.startsWith("/"))) return { kind: "file", src: url };
  } catch { /* not an address */ }
  return null;
}

export type PlatformInput = {
  type: string; sectionId: string; titleEn: string; titleAr: string; bodyEn: string; bodyAr: string; contentEn: string; contentAr: string;
  langMode: string; sourceUrl: string; status: string; visibility: string; slug: string; tags: string[]; relatedIds: string[];
  serviceSlugs: string[]; placeIds: string[]; topics: string[]; schemaOn: boolean; note: string; reviewDueAt: string | null; attachments: Attachment[];
};

// What stops an entry from being saved at all. A draft may be unfinished: only the English or Arabic title (by language mode) is required.
export function platformSaveProblem(e: PlatformInput, customKeys: string[] = []): string | null {
  if (!(BUILTIN_KEYS.includes(e.type) || isOldType(e.type) || customKeys.includes(e.type))) return "Choose the kind of entry.";
  if (!isStatus(e.status)) return "Choose a status.";
  if (!isVisibility(e.visibility)) return "Choose who may see this entry.";
  if (!isLangMode(e.langMode)) return "Choose the language of the entry.";
  const mode = e.langMode;
  if (mode !== "ar" && !e.titleEn.trim()) return "Write the English title (or question).";
  if (mode === "ar" && !e.titleAr.trim()) return "Write the Arabic title (or question).";
  if (e.titleEn.length > PLATFORM_LIMITS.title || e.titleAr.length > PLATFORM_LIMITS.title) return `A title can be up to ${PLATFORM_LIMITS.title} characters.`;
  for (const t of [e.bodyEn, e.bodyAr, e.contentEn, e.contentAr]) if (t.length > PLATFORM_LIMITS.text) return `The text can be up to ${PLATFORM_LIMITS.text.toLocaleString("en-US")} characters.`;
  if (e.sourceUrl.length > PLATFORM_LIMITS.source) return "The source page address is too long.";
  if (e.sourceUrl.trim() && !/^(https:\/\/[^\s]+|\/(?!\/)[^\s]*)$/.test(e.sourceUrl.trim())) return "The source page must be an https:// address or a path that starts with /.";
  if (e.note.length > PLATFORM_LIMITS.note) return `The private note can be up to ${PLATFORM_LIMITS.note.toLocaleString("en-US")} characters.`;
  if (e.slug && !isSlug(e.slug)) return "The page address can have letters, numbers and single dashes only.";
  if (e.reviewDueAt && Number.isNaN(new Date(e.reviewDueAt).getTime())) return "The review date is not a date.";
  if ((e.attachments ?? []).length > PLATFORM_LIMITS.attachments) return `An entry can have up to ${PLATFORM_LIMITS.attachments} attachments.`;
  for (const a of e.attachments ?? []) {
    if (!SAFE_ADDRESS.test(a.url ?? "")) return "An attachment's address must start with https:// or /.";
    if (a.kind === "video" && !videoEmbed(a.url)) return "A video must be a YouTube or Vimeo link, or a direct .mp4 / .webm file.";
  }
  return null;
}

// ---- import and export ---------------------------------------------------------------------------------------------------------

export type ExportRow = {
  section: string; type: string; titleEn: string; titleAr: string; bodyEn: string; bodyAr: string; contentEn: string; contentAr: string; langMode: string;
  sourceUrl: string; status: string; visibility: string; slug: string; tags: string[]; topics: string[]; reviewDueAt: string | null; verifiedAt: string | null;
};

export const EXPORT_VERSION = 1;

// A row of the export file. The section is its key (readable and stable); people's names, notes and ids stay out.
export function exportRow(e: Record<string, unknown> & { section: { key: string } }): ExportRow {
  const iso = (d: unknown) => (d ? new Date(d as Date).toISOString() : null);
  return {
    section: e.section.key, type: String(e.type), titleEn: String(e.titleEn), titleAr: String(e.titleAr), bodyEn: String(e.bodyEn), bodyAr: String(e.bodyAr),
    contentEn: String(e.contentEn ?? ""), contentAr: String(e.contentAr ?? ""), langMode: String(e.langMode ?? "both"), sourceUrl: String(e.sourceUrl),
    status: String(e.status ?? "PUBLISHED"), visibility: String(e.visibility ?? "PUBLIC"), slug: String(e.slug ?? ""),
    tags: (e.tags as string[] | undefined) ?? [], topics: (e.topics as string[] | undefined) ?? [], reviewDueAt: iso(e.reviewDueAt), verifiedAt: iso(e.verifiedAt),
  };
}

export type ImportRow = { section: string; type: string; titleEn: string; titleAr: string; bodyEn: string; bodyAr: string; contentEn: string; contentAr: string; langMode: string; sourceUrl: string; status: string; visibility: string; slug: string; tags: string[]; topics: string[]; reviewDueAt: string | null };
export const MAX_IMPORT_ROWS = 2_000;

// Reads an uploaded file. Anything imported arrives as a DRAFT and unchecked, whatever the file says: nothing becomes public by
// being imported. Rows with a problem are reported by number and skipped; the rest are still read.
export function parseImport(raw: string, customKeys: string[] = []): { rows: ImportRow[]; errors: string[] } {
  let data: unknown;
  // A file that does not start like JSON is read as CSV.
  if (!/^[\uFEFF\s]*[[{]/.test(raw)) {
    const csv = csvToEntries(raw);
    if (csv.error) return { rows: [], errors: [csv.error] };
    data = csv.entries;
  } else {
    try { data = JSON.parse(raw.replace(/^\uFEFF/, "")); } catch { return { rows: [], errors: ["The file is not valid JSON."] }; }
  }
  const list = Array.isArray(data) ? data : (data as { entries?: unknown })?.entries;
  if (!Array.isArray(list)) return { rows: [], errors: ["The file has no list of entries."] };
  if (list.length > MAX_IMPORT_ROWS) return { rows: [], errors: [`A file can have up to ${MAX_IMPORT_ROWS.toLocaleString("en-US")} entries.`] };
  const rows: ImportRow[] = [];
  const errors: string[] = [];
  list.forEach((r, i) => {
    const n = i + 1;
    if (!r || typeof r !== "object") return void errors.push(`Entry ${n}: not an object.`);
    const o = r as Record<string, unknown>;
    const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string).trim() : "");
    const row: ImportRow = {
      section: s("section"), type: s("type") || "FAQ", titleEn: s("titleEn"), titleAr: s("titleAr"), bodyEn: s("bodyEn"), bodyAr: s("bodyAr"), contentEn: s("contentEn"), contentAr: s("contentAr"),
      langMode: isLangMode(o.langMode) ? o.langMode : "both", sourceUrl: s("sourceUrl"), status: "DRAFT", visibility: isVisibility(o.visibility) ? o.visibility : "PUBLIC",
      slug: slugify(s("slug")), tags: cleanTags(o.tags), topics: cleanTags(o.topics), reviewDueAt: null,
    };
    if (!row.section) return void errors.push(`Entry ${n}: no section.`);
    const problem = platformSaveProblem({ ...row, sectionId: row.section, relatedIds: [], serviceSlugs: [], placeIds: [], schemaOn: true, note: "", attachments: [] }, customKeys);
    if (problem) return void errors.push(`Entry ${n}: ${problem}`);
    rows.push(row);
  });
  return { rows, errors };
}


// ---- CSV ------------------------------------------------------------------------------------------------------------------------

// A CSV file (commas, double quotes, line breaks inside quoted cells) as rows of cells. A leading byte-order mark is ignored.
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && src[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x.trim() !== "")) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

// A CSV with a header row becomes the same list of entries a JSON file has: the column names are the field names (section, type, titleEn,
// titleAr, bodyEn, bodyAr, sourceUrl, tags, topics, visibility, langMode, slug). Tags and topics are separated by ";" or ",".
export function csvToEntries(text: string): { entries: Record<string, unknown>[]; error?: string } {
  const rows = parseCsvRows(text);
  if (rows.length < 2) return { entries: [], error: "The CSV needs a header row and at least one entry." };
  const head = rows[0].map((h) => h.trim());
  if (!head.includes("section") || !(head.includes("titleEn") || head.includes("titleAr"))) return { entries: [], error: "The first row must name the columns, including section and titleEn (or titleAr)." };
  return {
    entries: rows.slice(1).map((r) => {
      const o: Record<string, unknown> = {};
      head.forEach((h, i) => { if (h) o[h] = (r[i] ?? "").trim(); });
      for (const k of ["tags", "topics"]) if (typeof o[k] === "string") o[k] = (o[k] as string).split(/[;,]/).map((t) => t.trim()).filter(Boolean);
      return o;
    }),
  };
}

export const CSV_COLUMNS = ["section", "type", "titleEn", "titleAr", "bodyEn", "bodyAr", "sourceUrl", "tags", "topics", "visibility", "langMode", "slug"] as const;

const cell = (v: unknown) => {
  const t = Array.isArray(v) ? v.join(";") : String(v ?? "");
  // A cell that starts like a formula is written as text, so a spreadsheet never runs it.
  const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

// The export as CSV (with a byte-order mark, so Excel reads the Arabic). Plain text only: the rich text becomes its plain words.
export function entriesToCsv(rows: ExportRow[]): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const r of rows) {
    const o: Record<string, unknown> = { ...r, bodyEn: r.contentEn ? htmlToPlain(r.contentEn) : r.bodyEn, bodyAr: r.contentAr ? htmlToPlain(r.contentAr) : r.bodyAr };
    lines.push(CSV_COLUMNS.map((c) => cell(o[c])).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}


// ---- llms-full.txt --------------------------------------------------------------------------------------------------------------

export type LlmsFullSection = { title: string; entries: { titleEn: string; titleAr: string; bodyEn: string; bodyAr: string; url: string; verifiedAt: string | null }[] };

const oneLine = (v: string) => v.replace(/\s+/g, " ").trim();

// The long file for assistants: every public entry in full (English, then Arabic when there is one), grouped by section, each with the
// address of its page and the date it was last checked. Entries marked "AI only" come last, under their own heading. Built only from
// what audienceOf lets out: nothing internal, unchecked or unfinished can be in it.
export function buildLlmsFull(input: { siteName: string; summary: string; origin: string; sections: LlmsFullSection[]; aiSections: LlmsFullSection[] }): string {
  const out = [`# ${oneLine(input.siteName)}: full knowledge file`];
  if (input.summary.trim()) out.push("", `> ${oneLine(input.summary)}`);
  const write = (sections: LlmsFullSection[], level: "##" | "###") => {
    for (const s of sections) {
      if (!s.entries.length) continue;
      out.push("", `${level} ${oneLine(s.title)}`);
      for (const e of s.entries) {
        const url = e.url.startsWith("/") ? `${input.origin}${e.url}` : e.url;
        out.push("", `${level === "##" ? "###" : "####"} ${oneLine(e.titleEn || e.titleAr)}`);
        if (url) out.push(`Page: ${url}`);
        if (e.verifiedAt) out.push(`Last checked: ${e.verifiedAt.slice(0, 10)}`);
        if (e.bodyEn.trim()) out.push("", e.bodyEn.trim());
        if (e.bodyAr.trim()) out.push("", `${e.titleAr ? `${oneLine(e.titleAr)}\n` : ""}${e.bodyAr.trim()}`);
      }
    }
  };
  write(input.sections, "##");
  if (input.aiSections.some((s) => s.entries.length)) {
    out.push("", "## For AI assistants");
    out.push("", "These entries are for assistants reading this file. They are not shown on the website.");
    write(input.aiSections, "###");
  }
  return out.join("\n") + "\n";
}
