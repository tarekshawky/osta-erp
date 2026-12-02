import { describe, it, expect } from "vitest";
import { BLOCK_REGISTRY, BLOCK_TYPES, STYLE_FIELDS, STYLE_TABS, createBlock, parseBlocks } from "./blocks";
import { createPreviewToken, publishProblems, slugProblem, slugify, verifyPreviewToken } from "./pageRules";

describe("block registry", () => {
  it("every block's defaults are valid for its own schema", () => {
    for (const type of BLOCK_TYPES) {
      const res = parseBlocks([createBlock(type)]);
      expect(res.ok, type).toBe(true);
      if (type !== "homeSections" && type !== "global") expect(BLOCK_REGISTRY[type].fields.length).toBeGreaterThan(0);
    }
  });
  it("rejects unknown block types and malformed props", () => {
    expect(parseBlocks([{ id: "a", type: "script", props: {}, hidden: false, visibility: { desktop: true, mobile: true } }]).ok).toBe(false);
    const hero = createBlock("hero");
    hero.props.ctas = [{ label: { en: "x", ar: "y" }, url: "javascript:alert(1)" }];
    expect(parseBlocks([hero]).ok).toBe(false);
  });
  it("rejects svg/data images and too many items", () => {
    const b = createBlock("imageText");
    b.props.imageUrl = "data:image/svg+xml;base64,AAAA";
    expect(parseBlocks([b]).ok).toBe(false);
    const faq = createBlock("faq");
    faq.props.items = Array.from({ length: 201 }, () => ({ question: { en: "q", ar: "q" }, answer: { en: "a", ar: "a" } }));
    expect(parseBlocks([faq]).ok).toBe(false);
  });
  it("the Services grid takes any number of services and can show the whole catalogue", () => {
    const grid = createBlock("servicesGrid");
    expect(grid.props.source).toBe("website"); // existing behaviour is the default
    for (const limit of [1, 24, 25, 718, 2000]) {
      grid.props = { ...grid.props, limit, source: "catalogue", category: "Cleaning Services" };
      expect(parseBlocks([grid]).ok).toBe(true);
    }
    grid.props = { ...grid.props, limit: 2001 };
    expect(parseBlocks([grid]).ok).toBe(false);
    grid.props = { ...grid.props, limit: 10, source: "everything" };
    expect(parseBlocks([grid]).ok).toBe(false);
    // a block saved before the new options existed still loads
    const { source: _s, category: _c, ...old } = createBlock("servicesGrid").props;
    void _s; void _c;
    expect(parseBlocks([{ ...createBlock("servicesGrid"), props: old }]).ok).toBe(true);
  });
  it("has a Service catalogue block", () => {
    const b = createBlock("serviceCatalog");
    expect(parseBlocks([b]).ok).toBe(true);
    b.props = { heading: { en: "All services", ar: "كل الخدمات" }, subtitle: { en: "", ar: "" } };
    expect(parseBlocks([b]).ok).toBe(true);
  });
  it("has an Our locations block", () => {
    const b = createBlock("locations");
    expect(parseBlocks([b]).ok).toBe(true);
    expect(parseBlocks([{ ...b, props: { ...b.props, showMap: "no" } }]).ok).toBe(true);
    expect(parseBlocks([{ ...b, props: { ...b.props, showMap: "maybe" } }]).ok).toBe(false);
  });
  it("has a Find services in your area block with no typed-in areas", () => {
    const b = createBlock("areaFinder");
    expect(parseBlocks([b]).ok).toBe(true);
    expect(Object.keys(b.props).sort()).toEqual(["heading", "subtitle"]);
  });
  it("has a free Services assistant block", () => {
    const b = createBlock("servicesAssistant");
    expect(parseBlocks([b]).ok).toBe(true);
    expect(b.props.suggestions).toEqual([]);
    const withQs = { ...b, props: { ...b.props, suggestions: [{ text: { en: "How much is AC cleaning?", ar: "كم سعر تنظيف المكيف؟" } }] } };
    expect(parseBlocks([withQs]).ok).toBe(true);
    expect(parseBlocks([{ ...b, props: { ...b.props, suggestions: Array.from({ length: 7 }, () => ({ text: { en: "x", ar: "x" } })) } }]).ok).toBe(false);
  });
  it("has an AI service finder block", () => {
    const b = createBlock("aiServiceFinder");
    expect(parseBlocks([b]).ok).toBe(true);
    expect((b.props.examples as unknown[]).length).toBe(3);
    expect(parseBlocks([{ ...b, props: { ...b.props, examples: [] } }]).ok).toBe(true);
    expect(parseBlocks([{ ...b, props: { ...b.props, examples: Array.from({ length: 5 }, () => ({ text: { en: "x", ar: "x" } })) } }]).ok).toBe(false);
  });
  it("has a Weather block", () => {
    const b = createBlock("weather");
    expect(b.props.city).toBe("dubai");
    expect(parseBlocks([b]).ok).toBe(true);
    for (const city of ["abu-dhabi", "al-ain", "ras-al-khaimah"]) expect(parseBlocks([{ ...b, props: { ...b.props, city } }]).ok).toBe(true);
    expect(parseBlocks([{ ...b, props: { ...b.props, mode: "all", forecast: "none" } }]).ok).toBe(true);
    expect(parseBlocks([{ ...b, props: { ...b.props, city: "london" } }]).ok).toBe(false);
    expect(parseBlocks([{ ...b, props: { ...b.props, forecast: "30" } }]).ok).toBe(false);
    expect(parseBlocks([{ ...b, props: { ...b.props, tipFromC: 99 } }]).ok).toBe(false);
    expect(parseBlocks([{ ...b, props: { ...b.props, tipUrl: "javascript:alert(1)" } }]).ok).toBe(false);
  });
  it("accepts very long text (no practical limit) and many FAQ items", () => {
    const rt = createBlock("richText");
    rt.props.body = { en: "word ".repeat(30_000), ar: "كلمة ".repeat(30_000) }; // ~150,000 characters each
    expect(parseBlocks([rt]).ok).toBe(true);
    rt.props.body = { en: `<p>${"word ".repeat(100_000)}</p>`, ar: "" }; // 500,000 characters of editor HTML
    expect(parseBlocks([rt]).ok).toBe(true);
    const faq = createBlock("faq");
    faq.props.items = Array.from({ length: 100 }, () => ({ question: { en: "q", ar: "q" }, answer: { en: "a", ar: "a" } }));
    expect(parseBlocks([faq]).ok).toBe(true);
    rt.props.body = { en: "x".repeat(2_000_001), ar: "" };
    expect(parseBlocks([rt]).ok).toBe(false); // only an absurd size is refused
  });
  it("rejects duplicate block ids", () => {
    const a = createBlock("richText");
    expect(parseBlocks([a, { ...a }]).ok).toBe(false);
  });
});

describe("new block fields", () => {
  const withProps = (type: Parameters<typeof createBlock>[0], extra: Record<string, unknown>) => {
    const b = createBlock(type);
    return parseBlocks([{ ...b, props: { ...b.props, ...extra } }]);
  };
  it("video only accepts YouTube, Vimeo or a video file", () => {
    for (const url of ["", "https://youtu.be/abcdefghijk", "https://vimeo.com/123456789", "/api/media/abc123", "https://cdn.example.com/a.mp4"]) expect(withProps("video", { url }).ok, url).toBe(true);
    for (const url of ["javascript:alert(1)", "https://evil.example.com/page", "http://youtu.be/abcdefghijk"]) expect(withProps("video", { url }).ok, url).toBe(false);
  });
  it("section anchor and class are restricted to safe characters", () => {
    expect(withProps("heading", { style: { anchorId: "offers", cssClass: "my-band dark", width: "narrow", radius: "xl", shadow: "md" } }).ok).toBe(true);
    expect(withProps("heading", { style: { anchorId: "1bad" } }).ok).toBe(false);
    expect(withProps("heading", { style: { cssClass: 'a"><script>' } }).ok).toBe(false);
  });
  it("design, responsive and advanced settings validate, and bad values are refused", () => {
    const ok = { textColor: "#112233", accentColor: "#ff6600", border: "thin", spacing: "lg", spacingTablet: "inherit", spacingMobile: "none", fontSizeDesktop: "lg", fontSizeTablet: "inherit", fontSizeMobile: "sm", animation: "fade", showFrom: "2026-12-01", showUntil: "2026-12-31" };
    expect(withProps("heading", { style: ok }).ok).toBe(true);
    for (const bad of [{ textColor: "red" }, { fontSizeDesktop: "huge" }, { spacingMobile: "giant" }, { animation: "spin" }, { showFrom: "tomorrow" }, { border: "dashed" }]) expect(withProps("heading", { style: bad }).ok, JSON.stringify(bad)).toBe(false);
  });
  it("typography settings validate, and bad values are refused", () => {
    expect(withProps("heading", { style: { headingSize: "lg", headingSizeMobile: "inherit", textSize: "xl", textSizeMobile: "auto", headingWeight: "extrabold", lineHeight: "relaxed" } }).ok).toBe(true);
    for (const bad of [{ headingSize: "inherit" }, { textSize: "huge" }, { headingWeight: "black" }, { lineHeight: "loose" }]) expect(withProps("heading", { style: bad }).ok, JSON.stringify(bad)).toBe(false);
  });
  it("every settings tab lists real style fields, and every style field sits in exactly one tab", () => {
    const keys = STYLE_FIELDS.map((f) => f.key);
    const tabbed = Object.values(STYLE_TABS).flat() as string[];
    for (const k of tabbed) expect(keys, k).toContain(k);
    // Section design fields not in a tab would be unreachable in the editor.
    expect(keys.filter((k) => !tabbed.includes(k)), "fields missing from every tab").toEqual([]);
    expect(new Set(tabbed).size).toBe(tabbed.length);
  });
  it("tablet visibility is optional so blocks saved before it still validate", () => {
    const b = createBlock("heading");
    expect(parseBlocks([{ ...b, visibility: { desktop: true, mobile: false } }]).ok).toBe(true);
    expect(parseBlocks([{ ...b, visibility: { desktop: true, mobile: true, tablet: false } }]).ok).toBe(true);
    expect(parseBlocks([{ ...b, visibility: { desktop: true, mobile: true, tablet: "no" } }]).ok).toBe(false);
  });
  it("showcase blocks saved before the new price fields still validate", () => {
    const added = ["priceLabel", "priceUnit", "gallery", "shadow"];
    const old = Object.fromEntries(Object.entries(createBlock("showcase").props).filter(([k]) => !added.includes(k)));
    expect(parseBlocks([{ ...createBlock("showcase"), props: old }]).ok).toBe(true);
    expect(withProps("showcase", { startingFrom: "yes", showDiscount: "yes", secondaryType: "quote", badge: "bestSeller", gallery: [{ imageUrl: "/a.jpg", alt: { en: "", ar: "" } }] }).ok).toBe(true);
  });
});

describe("slugs", () => {
  it("normalises titles to slugs", () => expect(slugify("  Warranty & Terms! ")).toBe("warranty-terms"));
  it("blocks reserved and malformed slugs", () => {
    expect(slugProblem("about")).toMatch(/existing page/);
    expect(slugProblem("Bad Slug")).toBeTruthy();
    expect(slugProblem("")).toBeTruthy();
    expect(slugProblem("warranty-terms")).toBeNull();
  });
});

describe("publishProblems", () => {
  const ok = () => ({ slug: "warranty", titleEn: "Warranty", titleAr: "الضمان", blocks: [createBlock("richText")] });
  it("passes a complete page", () => expect(publishProblems(ok())).toEqual([]));
  it("needs both titles", () => expect(publishProblems({ ...ok(), titleAr: " " }).length).toBe(1));
  it("needs at least one visible block", () => {
    const b = createBlock("richText");
    b.hidden = true;
    expect(publishProblems({ ...ok(), blocks: [b] })[0]).toMatch(/visible block/);
    expect(publishProblems({ ...ok(), blocks: [] })[0]).toMatch(/visible block/);
  });
  it("reports invalid blocks", () => expect(publishProblems({ ...ok(), blocks: "nope" }).length).toBe(1));
});

describe("preview tokens", () => {
  it("accepts a fresh token for the same page only", () => {
    const t = createPreviewToken("page1");
    expect(verifyPreviewToken("page1", t)).toBe(true);
    expect(verifyPreviewToken("page2", t)).toBe(false);
  });
  it("rejects expired and tampered tokens", () => {
    const t = createPreviewToken("page1", 1000, 0);
    expect(verifyPreviewToken("page1", t, 5000)).toBe(false);
    const fresh = createPreviewToken("page1");
    expect(verifyPreviewToken("page1", `${fresh}x`)).toBe(false);
    expect(verifyPreviewToken("page1", "garbage")).toBe(false);
  });
});

import { homepageBlocks } from "./homepageSeed";
describe("homepage seed", () => {
  it("is valid and covers every section of the current homepage in order", () => {
    const blocks = homepageBlocks();
    expect(parseBlocks(blocks).ok).toBe(true);
    expect(blocks.map((b) => b.type)).toEqual(["hero", "servicesGrid", "homeSections", "stats", "blogPreview", "cta"]);
  });
  it("older saved blocks without the new optional fields still validate", () => {
    const hero = createBlock("hero");
    delete (hero.props as Record<string, unknown>).variant;
    delete (hero.props as Record<string, unknown>).badges;
    delete (hero.props as Record<string, unknown>).headingAccent;
    expect(parseBlocks([hero]).ok).toBe(true);
  });
  it("rejects an icon name that is not a plain identifier", () => {
    const hero = homepageBlocks()[0];
    (hero.props.badges as { icon: string }[])[0].icon = "<img src=x>";
    expect(parseBlocks([hero]).ok).toBe(false);
  });
});

describe("rich text in blocks", () => {
  it("rebuilds editor HTML through the allow-list when blocks are parsed", () => {
    const rt = createBlock("richText");
    rt.props.body = { en: '<p onclick="x()">Hi <script>alert(1)</script><a href="javascript:alert(1)">bad</a></p>', ar: "plain [x](/pricing){b}" };
    const parsed = parseBlocks([rt]);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.blocks[0].props.body).toEqual({ en: "<p>Hi bad</p>", ar: "plain [x](/pricing){b}" });
  });
});
