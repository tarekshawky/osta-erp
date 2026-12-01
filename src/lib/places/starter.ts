// The part of a new place's page that can be written from its name alone, so adding an area gives a page to work on at once.
// Only titles and descriptions: local facts, the description of the area and its questions must come from a person who knows
// them. Pages that differ only by the area's name are what search engines treat as spam, and the quality gate blocks them.
import { DESCRIPTION_MAX, TITLE_MAX, type PlaceText, type TextKey } from "./places";

export type StarterNames = { en: string[]; ar: string[] }; // from the place outwards: [compound?, area, emirate]

const fits = (max: number, ...options: string[]) => options.find((o) => o.length <= max) ?? options[options.length - 1].slice(0, max).trim();

export function starterText(names: StarterNames): Partial<Record<TextKey, string>> {
  const en = names.en.filter(Boolean).join(", ");
  const ar = names.ar.filter(Boolean).join("، ");
  const shortEn = names.en[0];
  const shortAr = names.ar[0];
  return {
    h1En: `AC Repair and Maintenance in ${en}`,
    h1Ar: `تصليح وصيانة المكيفات في ${ar}`,
    seoTitleEn: fits(TITLE_MAX, `AC Repair in ${en} | OSTA Services`, `AC Repair in ${en} | OSTA`, `AC Repair in ${en}`, `AC Repair in ${shortEn}`),
    seoTitleAr: fits(TITLE_MAX, `تصليح المكيفات في ${ar} | خدمات آسطا`, `تصليح المكيفات في ${ar}`, `تصليح المكيفات في ${shortAr}`),
    seoDescriptionEn: fits(DESCRIPTION_MAX, `AC repair, cleaning and home maintenance in ${en}. Send OSTA Services your booking request on WhatsApp, with no account needed.`, `AC repair, cleaning and home maintenance in ${en}. Book with OSTA Services on WhatsApp.`),
    seoDescriptionAr: fits(DESCRIPTION_MAX, `تصليح وتنظيف المكيفات وصيانة المنازل في ${ar}. أرسل طلب الحجز إلى خدمات آسطا عبر واتساب دون إنشاء حساب.`, `تصليح وتنظيف المكيفات وصيانة المنازل في ${ar}. احجز مع خدمات آسطا عبر واتساب.`),
    imageAltEn: `OSTA Services in ${en}`,
    imageAltAr: `خدمات آسطا في ${ar}`,
  };
}

// Fills only what is still empty: nothing a person wrote is ever replaced.
export function withStarter(text: PlaceText, names: StarterNames): PlaceText {
  const out = { ...text };
  for (const [key, value] of Object.entries(starterText(names)) as [TextKey, string][]) if (!out[key].trim()) out[key] = value;
  return out;
}
