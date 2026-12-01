import { describe, expect, it } from "vitest";
import {
  PlaceInput, claimsChanged, coverageChanged, emptyText, goodFacts, maskedAnswer, ownText, placePath, positionProblem,
  qualityGate, readFacts, readText, slugFrom, type GateInput, type OtherPage,
} from "./places";

const text = {
  ...emptyText(),
  h1En: "AC Cleaning and Repair in Al Yasmeen, Ajman", h1Ar: "تنظيف وإصلاح المكيفات في الياسمين، عجمان",
  answerEn: "Osta cleans and repairs split units for homes in Al Yasmeen with a visit booked by phone or online.",
  answerAr: "تقوم أسطا بتنظيف وإصلاح المكيفات المنفصلة للمنازل في الياسمين بزيارة تحجز بالهاتف أو عبر الإنترنت.",
  introEn: "Most calls from this district are about outdoor units placed on low walls where sand collects quickly.",
  introAr: "معظم الطلبات من هذا الحي تخص الوحدات الخارجية المثبتة على جدران منخفضة حيث يتجمع الرمل بسرعة.",
  localEn: "Villas here usually have one outdoor unit per bedroom, so a full clean takes longer than in a flat.",
  localAr: "الفلل هنا تحتوي عادة على وحدة خارجية لكل غرفة نوم، لذلك يستغرق التنظيف الكامل وقتا أطول من الشقة.",
  imageAltEn: "Technician cleaning an indoor unit", imageAltAr: "فني ينظف وحدة داخلية",
  seoTitleEn: "AC Cleaning and Repair in Al Yasmeen, Ajman", seoTitleAr: "تنظيف وإصلاح المكيفات في الياسمين",
  seoDescriptionEn: "Book AC cleaning and repair in Al Yasmeen, Ajman, with Osta Services. Visits by appointment.",
  seoDescriptionAr: "احجز تنظيف وإصلاح المكيفات في الياسمين بعجمان مع أسطا للخدمات، والزيارة بموعد مسبق.",
};
const fact = (n: string) => ({ textEn: `Fact number ${n} about the homes`, textAr: `معلومة ${n}`, source: "Seen on site by the team" });
const faq = (n: string) => ({ questionEn: `Question ${n}?`, questionAr: `سؤال ${n}؟`, answerEn: `A separate answer about ${n} for these homes.`, answerAr: `إجابة ${n}` });

const place: GateInput["place"] = {
  nameEn: "Al Yasmeen", nameAr: "الياسمين", slug: "al-yasmeen", coverage: "active", team: "Team A", officeId: "o1", services: ["ac-cleaning"], nearbyIds: ["n1"], imageUrl: "/api/media/x",
  text, facts: [fact("one"), fact("two"), fact("three")], faqs: [faq("water"), faq("timing"), faq("parking"), faq("filters")],
  coverageConfirmedAt: new Date("2026-11-01"), claimsCheckedAt: new Date("2026-11-02"), claimsCheckedById: "b", updatedById: "a",
};
const names = { en: ["Al Yasmeen", "Ajman"], ar: ["الياسمين", "عجمان"] };
const ok: GateInput = { place, names, others: [], nearbyServed: 1, servicePages: 1, emiratePage: true, slugTaken: false, titleTaken: false, now: new Date("2026-11-30") };
const failed = (g: GateInput) => qualityGate(g).items.filter((i) => !i.ok).map((i) => i.id);

// The same page with only the names swapped: what search engines treat as a doorway page.
const swap = (s: string) => s.replaceAll("Al Yasmeen", "Al Zorah").replaceAll("الياسمين", "الزوراء");
const twin: OtherPage = {
  label: "Al Zorah", names: { en: ["Al Zorah", "Ajman"], ar: ["الزوراء", "عجمان"] },
  en: swap(ownText(place, "en")), ar: swap(ownText(place, "ar")), answers: [],
};

describe("quality gate", () => {
  it("passes a complete page with no warnings", () => {
    const g = qualityGate({ ...ok, place: { ...place, text: { ...text, localEn: `${text.localEn} ${Array.from({ length: 140 }, (_, i) => `w${i}`).join(" ")}` } } });
    expect(g.items.filter((i) => !i.ok)).toEqual([]);
    expect(g.passes).toBe(true);
    expect(g.warnings).toEqual([]);
  });

  it("blocks Coming soon and coverage nobody confirmed", () => {
    expect(failed({ ...ok, place: { ...place, coverage: "soon" } })).toEqual(["coverage"]);
    expect(failed({ ...ok, place: { ...place, coverageConfirmedAt: null } })).toEqual(["coverage"]);
  });

  it("counts only facts with both languages, a source, no gap, and not repeated", () => {
    const facts = [fact("one"), fact("one"), { ...fact("two"), source: "" }, { ...fact("three"), textAr: "" }, { ...fact("four"), textEn: "[property type]" }, fact("five")];
    expect(goodFacts(facts)).toHaveLength(2);
    expect(failed({ ...ok, place: { ...place, facts: [fact("one"), fact("two")] } })).toContain("facts");
  });

  it("treats a page that only changes the area name as the same page, and says which one", () => {
    const item = qualityGate({ ...ok, others: [twin] }).items.find((i) => i.id === "similarity")!;
    expect(item.ok).toBe(false);
    expect(item.detail).toBe("100% like Al Zorah");
  });

  it("passes a really different page and fails an almost empty one", () => {
    const different: OtherPage = { ...twin, en: "Warehouses near the port need duct work scheduled outside loading hours on weekdays only", ar: "المستودعات القريبة من الميناء تحتاج إلى أعمال مجاري الهواء خارج ساعات التحميل في أيام العمل فقط" };
    expect(failed({ ...ok, others: [different] })).toEqual([]);
    expect(failed({ ...ok, place: { ...place, text: emptyText(), facts: [], faqs: [] } })).toContain("similarity");
  });

  it("does not count an answer copied from another area with the name changed", () => {
    const copied = { ...faq("water"), answerEn: "We fix water leaks in Al Yasmeen the same way." };
    const other: OtherPage = { ...twin, en: "", ar: "", answers: [maskedAnswer("We fix water leaks in Al Zorah the same way.", twin.names.en)] };
    const item = qualityGate({ ...ok, others: [other], place: { ...place, faqs: [copied, faq("timing"), faq("parking"), faq("filters")] } }).items.find((i) => i.id === "questions")!;
    expect(item).toMatchObject({ ok: false, detail: "3" });
  });

  it("does not count repeated questions or half-translated ones", () => {
    const faqs = [faq("water"), faq("water"), { ...faq("timing"), answerAr: "" }, faq("parking"), faq("filters")];
    expect(qualityGate({ ...ok, place: { ...place, faqs } }).items.find((i) => i.id === "questions")!.detail).toBe("3");
  });

  it("needs all three kinds of link and names the missing one", () => {
    const item = qualityGate({ ...ok, emiratePage: false }).items.find((i) => i.id === "links")!;
    expect(item).toMatchObject({ ok: false, detail: "2 of 3", fix: "Still needed: a published page for the emirate." });
  });

  it("checks titles, descriptions, uniqueness, gaps and the claims check", () => {
    expect(failed({ ...ok, place: { ...place, text: { ...text, seoDescriptionEn: "Too short" } } })).toEqual(["search"]);
    expect(failed({ ...ok, titleTaken: true })).toEqual(["search"]);
    expect(failed({ ...ok, slugTaken: true })).toEqual(["search"]);
    expect(failed({ ...ok, place: { ...place, text: { ...text, imageAltEn: "[describe]" } } })).toEqual(["gaps"]);
    expect(failed({ ...ok, place: { ...place, claimsCheckedAt: null } })).toEqual(["claims"]);
  });

  it("warns without blocking: old verification and the same person as writer and checker", () => {
    const g = qualityGate({ ...ok, now: new Date("2027-06-01"), place: { ...place, claimsCheckedById: "a" } });
    expect(g.passes).toBe(true);
    expect(g.warnings).toContain("Not verified in the last 90 days.");
    expect(g.warnings).toContain("No review by a second person.");
  });
});

describe("place rules", () => {
  it("builds the future address, with a third level for a compound", () => {
    expect(placePath("ajman", "al-yasmeen")).toBe("/locations/ajman/al-yasmeen/");
    expect(placePath("ajman", "city-towers", "al-yasmeen")).toBe("/locations/ajman/al-yasmeen/city-towers/");
    expect(slugFrom("  Al Rashidiya 1 ")).toBe("al-rashidiya-1");
    expect(slugFrom("الياسمين")).toBe("");
  });

  it("keeps areas under the emirate and compounds inside an area of the same emirate", () => {
    const area = { id: "p", kind: "area", emirateId: "e1" };
    const c = { id: "c", kind: "compound", emirateId: "e1", parentId: "p", hasChildren: false };
    expect(positionProblem(c, area)).toBeNull();
    expect(positionProblem({ ...c, parentId: null }, null)).toMatch(/Choose the area/);
    expect(positionProblem(c, { ...area, kind: "compound" })).toMatch(/only be inside an area/);
    expect(positionProblem(c, { ...area, emirateId: "e2" })).toMatch(/different emirate/);
    expect(positionProblem({ ...c, id: "p" }, area)).toMatch(/inside itself/);
    expect(positionProblem({ ...c, hasChildren: true }, area)).toMatch(/Move them first/);
    expect(positionProblem({ ...c, kind: "area" }, area)).toMatch(/directly under/);
  });

  it("asks for a new confirmation only when what was confirmed changes", () => {
    expect(coverageChanged(place, { ...place, text: { ...text, introEn: "New" } })).toBe(false);
    expect(coverageChanged(place, { ...place, coverage: "limited" })).toBe(true);
    expect(coverageChanged(place, { ...place, services: [] })).toBe(true);
    expect(claimsChanged(place, { ...place, nearbyIds: [] })).toBe(false);
    expect(claimsChanged(place, { ...place, text: { ...text, introEn: "We have a branch here" } })).toBe(true);
    expect(claimsChanged(place, { ...place, team: "Team B" })).toBe(true);
  });

  it("refuses bad input and reads old stored data safely", () => {
    const input = { kind: "area", emirateId: "e", parentId: null, nameEn: "A", nameAr: "ا", slug: "Bad Slug", coverage: "active", team: "", officeId: null, services: [], nearbyIds: [], imageUrl: "javascript:alert(1)", text: emptyText(), facts: [], faqs: [] };
    const r = PlaceInput.safeParse(input);
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.path[0])).toEqual(expect.arrayContaining(["slug", "imageUrl"]));
    expect(readText(null).h1En).toBe("");
    expect(readFacts([{ textEn: 5 }, null, "x"])).toEqual([{ textEn: "5", textAr: "", source: "" }]);
  });
});
