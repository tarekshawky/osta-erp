import { describe, expect, it } from "vitest";
import { DESCRIPTION_MAX, DESCRIPTION_MIN, TITLE_MAX, emptyText, type PlaceInputValue } from "./places";
import { hasUnpublishedChanges, livePath, publishProblem, readPublication, shownCoverage, soonPlace, toPublicPlace } from "./publication";
import { starterText, withStarter } from "./starter";

const place: PlaceInputValue = {
  kind: "area", emirateId: "e1", parentId: null, nameEn: "Test Area", nameAr: "منطقة تجريبية", slug: "test-area", coverage: "active", team: "Secret team name",
  officeId: null, services: ["b", "a", "gone"], nearbyIds: [], imageUrl: "", text: { ...emptyText(), h1En: "Heading" },
  facts: [{ textEn: "Fact", textAr: "حقيقة", source: "private source note" }, { textEn: "", textAr: "", source: "empty" }],
  faqs: [{ questionEn: "Q", questionAr: "", answerEn: "A", answerAr: "" }, { questionEn: "Q only", questionAr: "", answerEn: "", answerAr: "" }],
};
const ctx = {
  path: "/locations/ajman/test-area", savedCoverage: "active" as const, emirate: { slug: "ajman", nameEn: "Ajman", nameAr: "عجمان", pageSlug: "ac-services-ajman" }, parent: null,
  services: [{ slug: "a", nameEn: "A", nameAr: "أ" }, { slug: "b", nameEn: "B", nameAr: "ب" }, { slug: "c", nameEn: "C", nameAr: "ج" }], nearby: [], compounds: [], office: null, publishedAt: "", verifiedAt: "",
};

describe("what visitors get", () => {
  const out = toPublicPlace(place, ctx);
  it("never carries the team's name or the fact sources", () => {
    const sent = JSON.stringify(out);
    expect(sent).not.toContain("Secret team name");
    expect(sent).not.toContain("private source note");
    expect(out.facts).toEqual([{ textEn: "Fact", textAr: "حقيقة" }]);
  });
  it("lists only ticked services that are published, in the website's order, and complete questions", () => {
    expect(out.services.map((s) => s.slug)).toEqual(["a", "b"]);
    expect(out.faqs).toHaveLength(1);
  });
  it("keeps a coming soon page out of search", () => {
    expect(out.noindex).toBe(false);
    expect(toPublicPlace(place, { ...ctx, savedCoverage: "soon" })).toMatchObject({ coverage: "soon", noindex: true });
  });
});

describe("coverage shown", () => {
  it("is the more careful of the published copy and the latest save", () => {
    expect(shownCoverage("active", "active")).toBe("active");
    expect(shownCoverage("active", "limited")).toBe("limited");
    expect(shownCoverage("limited", "active")).toBe("limited");
    expect(shownCoverage("active", "soon")).toBe("soon");
  });
});

describe("publishing rules", () => {
  it("needs the quality gate, and an area before its compound", () => {
    expect(publishProblem({ gatePasses: false, toFix: 2, isCompound: false, parentPublished: false })).toMatch(/2 to fix/);
    expect(publishProblem({ gatePasses: true, toFix: 0, isCompound: true, parentPublished: false })).toMatch(/area/);
    expect(publishProblem({ gatePasses: true, toFix: 0, isCompound: true, parentPublished: true })).toBeNull();
  });
  it("notices only changes a visitor could see", () => {
    expect(hasUnpublishedChanges(place, { ...place, team: "Another", facts: place.facts.map((f) => ({ ...f, source: "new note" })) })).toBe(false);
    expect(hasUnpublishedChanges(place, { ...place, services: ["gone", "a", "b"] })).toBe(false);
    expect(hasUnpublishedChanges(place, { ...place, text: { ...place.text, introEn: "New" } })).toBe(true);
    expect(hasUnpublishedChanges(place, { ...place, coverage: "limited" })).toBe(true);
  });
  it("reads the stored copy back, and nothing else", () => {
    expect(readPublication({ content: place, verifiedAt: "x" })?.content.nameEn).toBe("Test Area");
    expect(readPublication(null)).toBeNull();
    expect(readPublication({ content: { nameEn: "half" } })).toBeNull();
  });
  it("drops the closing slash from an address", () => expect(livePath("/locations/ajman/azha/")).toBe("/locations/ajman/azha"));
});

describe("the automatic start of a new page", () => {
  const names = { en: ["Al Helio", "", "Ajman"], ar: ["الحليو", "", "عجمان"] };
  it("writes titles and descriptions within the limits, for long names too", () => {
    for (const n of [names, { en: ["A Very Long Residential Compound Name Number Twenty One", "Another Long Parent Area Name", "Umm Al Quwain"], ar: ["مجمع سكني باسم طويل جداً رقم واحد وعشرين في المنطقة", "منطقة رئيسية باسم طويل", "أم القيوين"] }]) {
      const t = starterText(n);
      for (const k of ["seoTitleEn", "seoTitleAr"] as const) expect(t[k]!.length).toBeLessThanOrEqual(TITLE_MAX);
      for (const k of ["seoDescriptionEn", "seoDescriptionAr"] as const) {
        expect(t[k]!.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
        expect(t[k]!.length).toBeGreaterThanOrEqual(DESCRIPTION_MIN);
      }
    }
  });
  it("invents nothing local, and never replaces what a person wrote", () => {
    const t = starterText(names);
    expect(Object.keys(t)).not.toContain("localEn");
    expect(Object.keys(t)).not.toContain("introEn");
    const mine = withStarter({ ...emptyText(), h1En: "My own heading" }, names);
    expect(mine.h1En).toBe("My own heading");
    expect(mine.h1Ar).toContain("الحليو");
    expect(withStarter(mine, names)).toEqual(mine);
  });
});

describe("the page of a place that is not published yet", () => {
  const soon = soonPlace({ kind: "area", nameEn: place.nameEn, nameAr: place.nameAr, path: "/locations/ajman/test-area", emirate: ctx.emirate, parent: null });
  it("says coming soon and stays out of search", () => expect(soon).toMatchObject({ pending: true, coverage: "soon", noindex: true }));
  it("carries the names and nothing else from the draft", () => {
    expect([soon.facts, soon.faqs, soon.services, soon.nearby, soon.compounds].every((x) => x.length === 0)).toBe(true);
    expect(Object.values(soon.text).every((v) => v === "")).toBe(true);
    expect(soon.office).toBeNull();
    expect(soon.imageUrl).toBe("");
  });
});
