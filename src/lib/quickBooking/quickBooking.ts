// Rules for a booking sent from the website without an account. Pure functions: no database, so they are easy to test.
import { z } from "zod";

export const STATUSES = ["NEW", "CONTACTED", "CONFIRMED", "COMPLETED", "CANCELLED"] as const;
export type BookingStatus = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<BookingStatus, string> = { NEW: "New", CONTACTED: "Contacted", CONFIRMED: "Confirmed", COMPLETED: "Completed", CANCELLED: "Cancelled" };
export const isStatus = (v: string): v is BookingStatus => (STATUSES as readonly string[]).includes(v);

// The website offers the same list (src/lib/quickBooking.ts there).
export const EMIRATES = ["Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Al Ain", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"] as const;

export const MAX_PHOTOS = 4;
export const MAX_PHOTO_BYTES = 700_000;
// The website shrinks photos first. Vercel refuses a request over 4.5 MB, so this stays under it.
export const MAX_BODY_BYTES = 4_000_000;
export const RATE_LIMIT = { perTenMinutes: 5, perDay: 20 };

// Arabic and Persian digits typed on a phone keyboard count as digits.
const westernDigits = (v: string) => v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

// A UAE mobile is kept as +9715XXXXXXXX however it was typed. Another country's number needs its code (+ or 00).
export function normalisePhone(raw: string): string | null {
  const typed = westernDigits(raw).replace(/[\s().-]/g, "");
  if (!/^\+?\d+$/.test(typed)) return null;
  const international = typed.startsWith("+") ? typed.slice(1) : typed.startsWith("00") ? typed.slice(2) : null;
  const digits = international ?? typed;
  const uae = /^(?:9710?|0)?(5\d{8})$/.exec(digits);
  if (uae) return `+971${uae[1]}`;
  return international !== null && /^[1-9]\d{7,14}$/.test(international) && !international.startsWith("971") ? `+${international}` : null;
}

// Only Google Maps addresses are kept as a link, because staff will press it.
export function isMapsUrl(value: string): boolean {
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password) return false;
    if (u.hostname === "maps.app.goo.gl") return true;
    if (u.hostname === "goo.gl") return u.pathname.startsWith("/maps");
    if (/^maps\.google\.(com|ae)$/.test(u.hostname)) return true;
    return /^(www\.)?google\.(com|ae)$/.test(u.hostname) && u.pathname.startsWith("/maps");
  } catch {
    return false;
  }
}

// One line of text: control characters and line breaks become spaces.
const line = (max: number) => z.string().max(max * 2).transform((v) => v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim()).pipe(z.string().max(max));
const optionalLine = (max: number) => line(max).optional().default("");

const schema = z.object({
  service: line(120).pipe(z.string().min(2)),
  fullName: line(80).pipe(z.string().min(2)),
  phone: z.string().max(40),
  emirate: z.enum(EMIRATES),
  area: optionalLine(120),
  unit: optionalLine(120),
  address: optionalLine(300),
  mapUrl: optionalLine(600),
  details: z.string().max(1500).optional().default("").transform((v) => v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, " ").trim()),
  priceNote: optionalLine(300),
  language: z.enum(["en", "ar"]).optional().default("en"),
  sourcePath: optionalLine(200),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9-]{16,64}$/).optional(),
  photos: z.array(z.string().max(Math.ceil((MAX_PHOTO_BYTES * 4) / 3) + 100)).max(MAX_PHOTOS).optional().default([]),
});

export type Photo = { mime: "image/jpeg" | "image/png" | "image/webp"; bytes: Buffer };
export type BookingInput = Omit<z.infer<typeof schema>, "photos"> & { photos: Photo[] };

// The file's first bytes decide what it is; the label sent with it is not trusted.
export function readPhoto(dataUrl: string): Photo | null {
  const m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!m) return null;
  const bytes = Buffer.from(m[1], "base64");
  if (bytes.length < 100 || bytes.length > MAX_PHOTO_BYTES) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", bytes };
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", bytes };
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return { mime: "image/webp", bytes };
  return null;
}

export type FieldError = "required" | "invalid" | "too_long";

export function validateBooking(input: unknown): { ok: true; data: BookingInput } | { ok: false; errors: Record<string, FieldError> } {
  const parsed = schema.safeParse(input);
  const errors: Record<string, FieldError> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) errors[String(issue.path[0] ?? "form")] ??= issue.code === "too_big" ? "too_long" : issue.code === "too_small" ? "required" : "invalid";
    return { ok: false, errors };
  }
  const v = parsed.data;
  const phone = normalisePhone(v.phone);
  if (!phone) errors.phone = "invalid";
  if (v.mapUrl && !isMapsUrl(v.mapUrl)) errors.mapUrl = "invalid";
  // Where to go: a map point, or something written that a technician can find.
  if (!v.mapUrl && !v.address && !v.area) errors.location = "required";
  const photos = v.photos.map(readPhoto);
  if (photos.some((p) => !p)) errors.photos = "invalid";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, data: { ...v, phone: phone!, photos: photos as Photo[] } };
}

export const numberPrefix = (at: Date) => `QB-${new Intl.DateTimeFormat("en-CA", { year: "numeric", timeZone: "Asia/Dubai" }).format(at)}-`;
export const nextNumber = (prefix: string, last: string | null) => `${prefix}${String((last ? parseInt(last.slice(prefix.length), 10) || 0 : 0) + 1).padStart(6, "0")}`;
