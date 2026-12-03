import { describe, expect, it } from "vitest";
import {
  audienceOf, BUILTIN_TYPES, buildLlmsFull, canMoveInto, cleanAttachments, cleanTags, completeness, csvToEntries, entriesToCsv, parseCsvRows, videoEmbed, effectiveStatus, entriesWhere, exportRow, freeSlug, htmlToPlain, pageOf, parseImport,
  platformProblems, platformSaveProblem, plainBody, reviewState, sectionAndDescendants, slugify, typeKeyFromName, versionChanges, versionSnapshot, type PlatformInput,
} from "./platform";

const now = new Date("2026-12-02T10:00:00Z");
const good = { titleEn: "AC repair", titleAr: "تصليح المكيفات", bodyEn: "We repair split AC.", bodyAr: "نصلح مكيفات السبليت.", sourceUrl: "/services/ac-repair-uae" };
const entry = (o: Record<string, unknown> = {}) => ({ ...good, visible: true, verifiedAt: new Date("2026-12-01T10:00:00Z"), ...o }) as Parameters<typeof audienceOf>[0];
const input = (o: Partial<PlatformInput> = {}): PlatformInput => ({
  type: "FAQ", sectionId: "s", ...good, contentEn: "", contentAr: "", langMode: "both", status: "DRAFT", visibility: "PUBLIC", slug: "", tags: [], relatedIds: [], serviceSlugs: [], placeIds: [], topics: [],
  schemaOn: true, note: "", reviewDueAt: null, attachments: [], ...o,
});

describe("kinds of entry", () => {
  it("has the fourteen kinds asked for", () => expect(BUILTIN_TYPES).toHaveLength(14));
  it("makes a key from a name an administrator types", () => {
    expect(typeKeyFromName("Safety notes")).toBe("SAFETY_NOTES");
    expect(typeKeyFromName("  حقائق  ")).toBe("");
    expect(typeKeyFromName("9 lives")).toBe("");
  });
});

describe("rich text", () => {
  it("reads the plain text of rich text", () => {
    expect(htmlToPlain("<h2>Gas &amp; leaks</h2><p>Call us.<br>Today</p><ul><li>One</li><li>Two</li></ul><script>alert(1)</script>")).toBe("Gas & leaks\nCall us.\nToday\nOne\nTwo");
  });
  it("uses the rich text when there is one and the old plain text otherwise", () => {
    expect(plainBody({ bodyEn: "old", bodyAr: "قديم", contentEn: "<p>new</p>", contentAr: "" })).toEqual({ en: "new", ar: "قديم" });
  });
});

describe("addresses", () => {
  it("makes readable addresses, in both scripts", () => {
    expect(slugify("What is R32 gas?")).toBe("what-is-r32-gas");
    expect(slugify("ما هو غاز R32؟")).toBe("ما-هو-غاز-r32");
    expect(slugify("  --  ")).toBe("");
  });
  it("finds a free address", () => {
    expect(freeSlug("AC repair", [])).toBe("ac-repair");
    expect(freeSlug("AC repair", ["ac-repair", "ac-repair-2"])).toBe("ac-repair-3");
    expect(freeSlug("???", [])).toBe("entry");
  });
});

describe("who may see an entry", () => {
  it("treats an older entry as published, public and complete", () => {
    expect(audienceOf(entry(), true)).toBe("public");
  });
  it("keeps drafts, reviews, archives, unchecked and incomplete entries and hidden sections out of every feed", () => {
    for (const status of ["DRAFT", "REVIEW", "ARCHIVED"]) expect(audienceOf(entry({ status }), true), status).toBe("none");
    expect(audienceOf(entry({ verifiedAt: null }), true)).toBe("none");
    expect(audienceOf(entry({ bodyAr: "" }), true)).toBe("none");
    expect(audienceOf(entry({ bodyEn: "Price [amount]" }), true)).toBe("none");
    expect(audienceOf(entry(), false)).toBe("none");
  });
  it("counts the old hidden switch as a draft", () => {
    expect(effectiveStatus({ status: "PUBLISHED", visible: false })).toBe("DRAFT");
    expect(audienceOf(entry({ visible: false }), true)).toBe("none");
  });
  it("sends AI-only entries to assistants and never to the website, and internal ones nowhere", () => {
    expect(audienceOf(entry({ visibility: "AI_ONLY" }), true)).toBe("ai");
    expect(audienceOf(entry({ visibility: "INTERNAL" }), true)).toBe("internal");
    expect(audienceOf(entry({ visibility: "INTERNAL", status: "DRAFT" }), true)).toBe("internal");
  });
  it("an entry in one language needs only that language", () => {
    expect(audienceOf(entry({ langMode: "en", titleAr: "", bodyAr: "" }), true)).toBe("public");
    expect(audienceOf(entry({ langMode: "ar", titleEn: "", bodyEn: "" }), true)).toBe("public");
    expect(platformProblems(entry({ langMode: "ar", titleAr: "", bodyAr: "" }))).toEqual(["Missing: Arabic title, Arabic text."]);
    expect(platformProblems(entry({ langMode: "en", bodyEn: "" }))).toEqual(["Missing: English text."]);
  });
  it("reads rich text as the text of the entry", () => {
    expect(audienceOf(entry({ bodyEn: "", contentEn: "<p>Long guide</p>" }), true)).toBe("public");
  });
});

describe("completeness and review", () => {
  it("scores how much of a good entry is there", () => {
    expect(completeness(entry({ tags: ["ac"], serviceSlugs: ["ac-repair-uae"] })).score).toBe(100);
    const c = completeness(entry({ titleAr: "", bodyAr: "" }));
    expect(c.missing).toEqual(expect.arrayContaining(["Arabic title", "Arabic text", "Tags"]));
    expect(c.score).toBeLessThan(70);
    expect(completeness(entry({ langMode: "en", titleAr: "", bodyAr: "", tags: ["x"], topics: ["y"] })).score).toBe(100);
  });
  it("says when a review is due", () => {
    expect(reviewState(null, now)).toBe("none");
    expect(reviewState("2026-12-01", now)).toBe("overdue");
    expect(reviewState("2026-12-10", now)).toBe("due-soon");
    expect(reviewState("2027-03-01", now)).toBe("ok");
  });
});

describe("versions", () => {
  it("saves the text and settings by name, never people or dates", () => {
    const snap = versionSnapshot({ ...good, type: "FAQ", verifiedAt: new Date(), verifiedByName: "Sam", updatedAt: new Date(), tags: ["a"] });
    expect(Object.keys(snap)).not.toContain("verifiedAt");
    expect(Object.keys(snap)).not.toContain("verifiedByName");
    expect(snap.tags).toEqual(["a"]);
    expect(versionChanges(snap, { ...snap, titleEn: "Other", tags: ["a", "b"] })).toEqual(["titleEn", "tags"]);
  });
});

describe("sections inside sections", () => {
  const tree = [{ id: "a", parentId: null }, { id: "b", parentId: "a" }, { id: "c", parentId: "b" }, { id: "d", parentId: null }];
  it("finds a section and everything inside it", () => expect(sectionAndDescendants(tree, "a").sort()).toEqual(["a", "b", "c"]));
  it("does not let a section move into itself or into what is inside it", () => {
    expect(canMoveInto(tree, "a", "c")).toBe(false);
    expect(canMoveInto(tree, "a", "a")).toBe(false);
    expect(canMoveInto(tree, "c", "d")).toBe(true);
    expect(canMoveInto(tree, "c", null)).toBe(true);
  });
});

describe("search, filters and pages", () => {
  it("builds nothing for no filter", () => expect(entriesWhere({})).toEqual({}));
  it("filters by section (with its inside), kind, status, visibility, tag and language", () => {
    const w = entriesWhere({ sectionId: "a", type: "FAQ", status: "PUBLISHED", visibility: "AI_ONLY", tag: "gas", language: "ar", needs: "unchecked" }, ["a", "b"]);
    const and = (w as { AND: Record<string, unknown>[] }).AND;
    expect(and).toEqual(expect.arrayContaining([
      { sectionId: { in: ["a", "b"] } }, { type: "FAQ" }, { status: "PUBLISHED", visible: true }, { visibility: "AI_ONLY" }, { tags: { has: "gas" } }, { langMode: { in: ["both", "ar"] } }, { verifiedAt: null },
    ]));
  });
  it("counts the old hidden switch as a draft when filtering", () => {
    expect(entriesWhere({ status: "DRAFT" })).toEqual({ AND: [{ OR: [{ status: "DRAFT" }, { status: "PUBLISHED", visible: false }] }] });
  });
  it("ignores a status or visibility that does not exist", () => expect(entriesWhere({ status: "NOPE", visibility: "NOPE" })).toEqual({}));
  it("searches titles, text, address, source and tags without caring about case", () => {
    const or = ((entriesWhere({ q: " Gas " }) as { AND: { OR: unknown[] }[] }).AND[0]).OR;
    expect(or).toHaveLength(7);
    expect(or[0]).toEqual({ titleEn: { contains: "Gas", mode: "insensitive" } });
  });
  it("pages: a safe size and a first page by default", () => {
    expect(pageOf({})).toEqual({ skip: 0, take: 25, page: 1 });
    expect(pageOf({ page: 3, pageSize: 50 })).toEqual({ skip: 100, take: 50, page: 3 });
    expect(pageOf({ page: -4, pageSize: 7 })).toEqual({ skip: 0, take: 25, page: 1 });
  });
  it("cleans tags", () => expect(cleanTags(" AC, Gas ,ac,, R32 ")).toEqual(["ac", "gas", "r32"]));
});

describe("saving", () => {
  it("accepts a draft with only a title", () => expect(platformSaveProblem(input({ bodyEn: "", bodyAr: "", titleAr: "", sourceUrl: "" }))).toBeNull());
  it("asks for the title of the entry's language", () => {
    expect(platformSaveProblem(input({ titleEn: "" }))).toMatch(/English title/);
    expect(platformSaveProblem(input({ langMode: "ar", titleEn: "", titleAr: "" }))).toMatch(/Arabic title/);
    expect(platformSaveProblem(input({ langMode: "ar", titleEn: "" }))).toBeNull();
  });
  it("accepts long articles and custom kinds, and refuses the rest", () => {
    expect(platformSaveProblem(input({ contentEn: "<p>x</p>".repeat(20_000) }))).toBeNull();
    expect(platformSaveProblem(input({ type: "SAFETY_NOTES" }), ["SAFETY_NOTES"])).toBeNull();
    expect(platformSaveProblem(input({ type: "SAFETY_NOTES" }))).toMatch(/kind/);
    expect(platformSaveProblem(input({ status: "LIVE" }))).toMatch(/status/);
    expect(platformSaveProblem(input({ visibility: "SECRET" }))).toMatch(/who may see/);
    expect(platformSaveProblem(input({ sourceUrl: "javascript:alert(1)" }))).toMatch(/source/);
    expect(platformSaveProblem(input({ slug: "Bad Slug" }))).toMatch(/address/);
    expect(platformSaveProblem(input({ reviewDueAt: "not a date" }))).toMatch(/review date/);
  });
});

describe("import and export", () => {
  const row = { section: "faq", type: "FAQ", titleEn: "Q", titleAr: "س", bodyEn: "A", bodyAr: "ج", sourceUrl: "/x", status: "PUBLISHED", visibility: "AI_ONLY", tags: ["Gas"], verifiedAt: "2026-12-01T00:00:00Z" };
  it("brings everything in as an unchecked draft, whatever the file says", () => {
    const r = parseImport(JSON.stringify([row]));
    expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({ status: "DRAFT", visibility: "AI_ONLY", tags: ["gas"], section: "faq" });
    expect(Object.keys(r.rows[0])).not.toContain("verifiedAt");
  });
  it("reports a bad row by number and still reads the others", () => {
    const r = parseImport(JSON.stringify({ entries: [row, { ...row, section: "" }, { ...row, titleEn: "" }, "x", { ...row, type: "nope" }] }));
    expect(r.rows).toHaveLength(1);
    expect(r.errors).toHaveLength(4);
    expect(r.errors[0]).toMatch(/^Entry 2:/);
  });
  it("refuses a file that is not a list, not JSON, or too big", () => {
    expect(parseImport("{").errors[0]).toMatch(/not valid JSON/);
    expect(parseImport("{}").errors[0]).toMatch(/no list/);
    expect(parseImport(JSON.stringify(Array.from({ length: 2001 }, () => row))).errors[0]).toMatch(/2,000/);
  });
  it("exports a row by name, without people or ids", () => {
    const r = exportRow({ ...row, section: { key: "faq" }, id: "x", verifiedByName: "Sam", note: "private", verifiedAt: new Date("2026-12-01T00:00:00Z") });
    expect(r.section).toBe("faq");
    expect(Object.keys(r)).not.toEqual(expect.arrayContaining(["id", "note", "verifiedByName"]));
    expect(r.verifiedAt).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("attachments", () => {
  it("keeps only safe addresses, a known kind and a short name", () => {
    expect(cleanAttachments([
      { url: "https://x.test/a.pdf", name: " Price list ", kind: "file" }, { url: "/files/b.pdf" }, { url: "javascript:alert(1)", name: "x" }, { url: "//evil.test/x" }, { url: "http://x.test/a", name: "plain http" },
      { url: "https://x.test/p.png", kind: "weird" }, "nope", null,
    ])).toEqual([{ url: "https://x.test/a.pdf", name: "Price list", kind: "file" }, { url: "/files/b.pdf", name: "", kind: "file" }, { url: "https://x.test/p.png", name: "", kind: "file" }]);
    expect(cleanAttachments("x")).toEqual([]);
    expect(cleanAttachments(Array.from({ length: 80 }, (_, i) => ({ url: `https://x.test/${i}` })))).toHaveLength(50);
  });
  it("turns video links into a safe player address", () => {
    expect(videoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({ kind: "embed", src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" });
    expect(videoEmbed("https://youtu.be/dQw4w9WgXcQ")).toEqual({ kind: "embed", src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" });
    expect(videoEmbed("https://vimeo.com/123456789")).toEqual({ kind: "embed", src: "https://player.vimeo.com/video/123456789" });
    expect(videoEmbed("https://x.test/clip.mp4")).toEqual({ kind: "file", src: "https://x.test/clip.mp4" });
    expect(videoEmbed("https://evil.test/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(videoEmbed("javascript:alert(1)")).toBeNull();
    expect(videoEmbed("http://x.test/clip.mp4")).toBeNull();
  });
  it("is checked when an entry is saved", () => {
    expect(platformSaveProblem(input({ attachments: [{ url: "https://x.test/a.pdf", name: "A", kind: "file" }] }))).toBeNull();
    expect(platformSaveProblem(input({ attachments: [{ url: "ftp://x", name: "A", kind: "file" }] }))).toMatch(/address/);
    expect(platformSaveProblem(input({ attachments: [{ url: "https://x.test/page", name: "V", kind: "video" }] }))).toMatch(/YouTube or Vimeo/);
  });
});

describe("CSV", () => {
  it("reads quotes, commas and line breaks inside cells, and a byte-order mark", () => {
    expect(parseCsvRows('\uFEFFa,b\r\n"x, y","say ""hi"""\n"line1\nline2",z\n')).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["line1\nline2", "z"]]);
    expect(parseCsvRows("a,b\n\n,\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("turns a CSV with named columns into entries", () => {
    const r = csvToEntries("section,type,titleEn,titleAr,bodyEn,bodyAr,tags\nfaq,FAQ,Q,س,A,ج,gas;r32");
    expect(r.entries).toEqual([{ section: "faq", type: "FAQ", titleEn: "Q", titleAr: "س", bodyEn: "A", bodyAr: "ج", tags: ["gas", "r32"] }]);
    expect(csvToEntries("a,b\n1,2").error).toMatch(/section/);
    expect(csvToEntries("section,titleEn").error).toMatch(/at least one/);
  });
  it("is imported like a JSON file: as unchecked drafts, and rows with a problem are reported", () => {
    const r = parseImport("section,type,titleEn,titleAr,bodyEn,bodyAr,sourceUrl,visibility\nfaq,FAQ,Q,س,A,ج,/x,AI_ONLY\nfaq,FAQ,,,,,,\n,FAQ,No section,,,,,");
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ section: "faq", status: "DRAFT", visibility: "AI_ONLY" });
    expect(r.errors).toHaveLength(2);
  });
  it("is written so that a spreadsheet cannot run a cell, and Arabic opens in Excel", () => {
    const csv = entriesToCsv([{ section: "faq", type: "FAQ", titleEn: '=HYPERLINK("x")', titleAr: "س", bodyEn: "", bodyAr: "", contentEn: "<p>Hello, <b>world</b></p>", contentAr: "", langMode: "both", sourceUrl: "/x", status: "PUBLISHED", visibility: "PUBLIC", slug: "s", tags: ["a", "b"], topics: [], reviewDueAt: null, verifiedAt: null }]);
    expect(csv.startsWith("\uFEFFsection,type")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('"Hello, world"');
    expect(csv).toContain("a;b");
    expect(parseCsvRows(csv)[1][4]).toBe("Hello, world");
  });
});

describe("llms-full.txt", () => {
  const entry = (o: Record<string, string | null> = {}) => ({ titleEn: "R32 gas", titleAr: "غاز R32", bodyEn: "About R32.", bodyAr: "عن R32.", url: "/knowledge/guides/r32", verifiedAt: "2026-12-01T10:00:00Z", ...o });
  it("has every public entry in full, with its page and check date, and the AI-only ones last under their own heading", () => {
    const t = buildLlmsFull({ siteName: "Osta", summary: "A company.", origin: "https://x.test", sections: [{ title: "Guides", entries: [entry()] }, { title: "Empty", entries: [] }], aiSections: [{ title: "Guides", entries: [entry({ titleEn: "For AI", url: "" , verifiedAt: null })] }] });
    expect(t.startsWith("# Osta: full knowledge file\n\n> A company.")).toBe(true);
    expect(t).toContain("## Guides\n\n### R32 gas\nPage: https://x.test/knowledge/guides/r32\nLast checked: 2026-12-01\n\nAbout R32.\n\nغاز R32\nعن R32.");
    expect(t).not.toContain("## Empty");
    expect(t.indexOf("## For AI assistants")).toBeGreaterThan(t.indexOf("### R32 gas"));
    expect(t).toContain("#### For AI");
    expect(t.endsWith("\n")).toBe(true);
  });
  it("leaves out the AI heading when there is nothing for assistants only", () => {
    expect(buildLlmsFull({ siteName: "Osta", summary: "", origin: "https://x.test", sections: [{ title: "Guides", entries: [entry()] }], aiSections: [{ title: "Guides", entries: [] }] })).not.toContain("For AI assistants");
  });
});
