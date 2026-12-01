import { describe, expect, it } from "vitest";
import { MAX_PHOTOS, isMapsUrl, nextNumber, normalisePhone, numberPrefix, readPhoto, validateBooking } from "./quickBooking";

const jpeg = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString("base64")}`;
const good = { service: "AC Repair", fullName: "Test Person", phone: "050 123 4567", emirate: "Ajman", area: "Al Rashidiya" };

describe("normalisePhone", () => {
  it("keeps every way of typing a UAE mobile the same", () => {
    for (const v of ["0501234567", "501234567", "+971501234567", "00971 50 123 4567", "971-50-123-4567", "+9710501234567", "٠٥٠١٢٣٤٥٦٧"]) expect(normalisePhone(v)).toBe("+971501234567");
  });
  it("takes another country's number only with its code", () => {
    expect(normalisePhone("+201001234567")).toBe("+201001234567");
    expect(normalisePhone("0020 100 123 4567")).toBe("+201001234567");
    expect(normalisePhone("1001234567")).toBeNull();
  });
  it("refuses what cannot be called", () => {
    for (const v of ["", "12345", "abc0501234567", "050123456", "+97141234567"]) expect(normalisePhone(v)).toBeNull();
  });
});

describe("isMapsUrl", () => {
  it("accepts Google Maps addresses only", () => {
    for (const v of ["https://maps.google.com/?q=25.4,55.5", "https://www.google.com/maps?q=25.4,55.5", "https://maps.app.goo.gl/abc123", "https://goo.gl/maps/xyz", "https://google.ae/maps/place/x"]) expect(isMapsUrl(v)).toBe(true);
    for (const v of ["http://maps.google.com/?q=1,2", "https://evil.com/maps", "https://google.com.evil.com/maps", "https://www.google.com/search?q=x", "javascript:alert(1)", "https://user@maps.google.com/", "nonsense"]) expect(isMapsUrl(v)).toBe(false);
  });
});

describe("readPhoto", () => {
  it("goes by the first bytes of the file", () => {
    expect(readPhoto(jpeg)?.mime).toBe("image/jpeg");
    expect(readPhoto(`data:image/jpeg;base64,${Buffer.alloc(300, 7).toString("base64")}`)).toBeNull();
    expect(readPhoto("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
  });
});

describe("validateBooking", () => {
  it("accepts the short form and tidies it", () => {
    const r = validateBooking({ ...good, fullName: "  Test \n Person ", photos: [jpeg] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.fullName).toBe("Test Person");
      expect(r.data.phone).toBe("+971501234567");
      expect(r.data.photos).toHaveLength(1);
      expect(r.data.language).toBe("en");
    }
  });
  it("needs a service, name, phone, emirate and somewhere to go", () => {
    const r = validateBooking({ service: "", fullName: "a", phone: "12", emirate: "Cairo" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["emirate", "fullName", "service"]);
    const bad = validateBooking({ ...good, phone: "12", area: "" });
    expect(!bad.ok && Object.keys(bad.errors).sort()).toEqual(["location", "phone"]);
  });
  it("takes a map point in place of a written address", () => {
    expect(validateBooking({ ...good, area: "", mapUrl: "https://www.google.com/maps?q=25.4,55.5" }).ok).toBe(true);
    expect(validateBooking({ ...good, mapUrl: "https://evil.example/x" }).ok).toBe(false);
  });
  it("limits the photos", () => {
    expect(validateBooking({ ...good, photos: Array(MAX_PHOTOS + 1).fill(jpeg) }).ok).toBe(false);
    expect(validateBooking({ ...good, photos: ["data:image/jpeg;base64,AAAA"] }).ok).toBe(false);
  });
});

describe("booking numbers", () => {
  it("count up within the UAE year", () => {
    expect(numberPrefix(new Date("2026-12-31T21:00:00Z"))).toBe("QB-2027-");
    expect(nextNumber("QB-2026-", null)).toBe("QB-2026-000001");
    expect(nextNumber("QB-2026-", "QB-2026-000041")).toBe("QB-2026-000042");
  });
});
