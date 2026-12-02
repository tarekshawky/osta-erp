import { describe, expect, it } from "vitest";
import { clampPage, excerptOf, pagesOf, pathTo, rankMatches, shownSectionIds } from "./publicPages";

const tree = [
  { id: "a", parentId: null, visible: true },
  { id: "b", parentId: "a", visible: true },
  { id: "c", parentId: "b", visible: true },
  { id: "d", parentId: null, visible: false },
  { id: "e", parentId: "d", visible: true },
  { id: "x", parentId: "y", visible: true },
  { id: "y", parentId: "x", visible: true },
];

describe("shown sections", () => {
  it("a section is shown only when it and every section above it is shown", () => {
    expect([...shownSectionIds(tree)].sort()).toEqual(["a", "b", "c"]);
  });
  it("never loops on a broken tree", () => expect(shownSectionIds(tree).has("x")).toBe(false));
  it("finds the way from the top to a section", () => expect(pathTo(tree, "c")).toEqual(["a", "b", "c"]));
});

describe("excerpts and pages", () => {
  it("keeps a short text whole and cuts a long one at a word", () => {
    expect(excerptOf("  Short   text ")).toBe("Short text");
    const long = excerptOf("word ".repeat(100), 50);
    expect(long.endsWith("…")).toBe(true);
    expect(long.length).toBeLessThanOrEqual(51);
    expect(long).not.toMatch(/wor…$/);
  });
  it("counts pages and keeps a page number in range", () => {
    expect(pagesOf(0)).toBe(1);
    expect(pagesOf(20)).toBe(1);
    expect(pagesOf(21)).toBe(2);
    expect(clampPage(5, 21)).toBe(2);
    expect(clampPage("x", 21)).toBe(1);
    expect(clampPage(-3, 21)).toBe(1);
  });
});

describe("search ranking", () => {
  const item = (titleEn: string, tags: string[], updatedAt: string) => ({ titleEn, titleAr: "", tags, updatedAt });
  it("puts title matches first, then tags, then the rest, newest first inside each", () => {
    const r = rankMatches([item("Other", [], "2026-12-03"), item("About gas", [], "2026-12-01"), item("Tagged", ["gas"], "2026-12-02"), item("Gas leaks", [], "2026-12-05")], "gas");
    expect(r.map((x) => x.titleEn)).toEqual(["Gas leaks", "About gas", "Tagged", "Other"]);
  });
});
