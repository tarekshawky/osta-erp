import { describe, it, expect } from "vitest";
import { publicBlocks } from "./publicBlocks";
import { createBlock } from "./blocks";
import { toPublicPage } from "./publicPage";

describe("publicBlocks (blog posts and service pages)", () => {
  it("sends valid blocks and nothing for empty or missing data", () => {
    const b = createBlock("richText");
    expect(publicBlocks([b])).toHaveLength(1);
    expect(publicBlocks([])).toEqual([]);
    expect(publicBlocks(null)).toEqual([]);
    expect(publicBlocks(undefined)).toEqual([]);
  });
  it("never sends an invalid body to the public site", () => {
    expect(publicBlocks("not a list")).toEqual([]);
    expect(publicBlocks([{ id: "x", type: "script", props: {}, hidden: false, visibility: { desktop: true, mobile: true } }])).toEqual([]);
    const b = createBlock("richText");
    b.props = { ...b.props, body: { en: "[x](javascript:alert(1))", ar: "" } };
    expect(publicBlocks([b])).toEqual([]);
  });
});

describe("what visitors must not receive", () => {
  const review = (name: string, consent: string) => ({ name, area: "Ajman", date: "2026", stars: 5, text: { en: "Words", ar: "كلام" }, sourceUrl: "", photoUrl: "", consent });
  const figures = [{ value: "7", label: { en: "Emirates", ar: "إمارات" }, source: "PRIVATE SOURCE NOTE" }, { value: "9999+", label: { en: "Customers", ar: "عملاء" }, source: "" }];
  const section = (kind: string) => { const b = createBlock("homeSection"); return { ...b, props: { ...b.props, kind, reviews: [review("Agreed Person", "yes"), review("PRIVATE PERSON", "no")], figures } }; };

  it("drops reviews without consent, unsourced figures and the source notes", () => {
    const sent = JSON.stringify(publicBlocks([section("reviews"), section("why")]));
    expect(sent).toContain("Agreed Person");
    expect(sent).toContain('"value":"7"');
    expect(sent).not.toMatch(/PRIVATE|9999/);
  });
  it("sends no reviews or figures at all from a section that does not show them", () => {
    expect(JSON.stringify(publicBlocks([section("brands")]))).not.toMatch(/Agreed Person|PRIVATE|9999|"value":"7"/);
  });
  it("is applied to published pages and previews too", () => {
    const page = { id: "p", type: "page", updatedAt: new Date() };
    const snapshot = { slug: "", titleEn: "Home", titleAr: "الرئيسية", blocks: [section("reviews"), section("why")], seo: {} };
    for (const preview of [false, true]) expect(JSON.stringify(toPublicPage(page, snapshot, preview))).not.toMatch(/PRIVATE|9999/);
  });
});
