import { describe, it, expect, vi, beforeEach } from "vitest";
import sharp from "sharp";

type Row = { id: string; assetId: string; width: number; height: number; format: string; bytes: number; data: Uint8Array };
const { rows, create } = vi.hoisted(() => {
  const rows: Row[] = [];
  const create = vi.fn(async ({ data }: { data: Omit<Row, "id"> }) => {
    if (rows.some((r) => r.assetId === data.assetId && r.width === data.width && r.format === data.format)) throw new Error("unique");
    const row = { id: `v${rows.length + 1}`, ...data };
    rows.push(row);
    return { id: row.id, width: row.width };
  });
  return { rows, create };
});
vi.mock("@/lib/prismaContent", () => ({
  contentDb: {
    mediaVariant: {
      findMany: async ({ where }: { where: { assetId: string } }) => rows.filter((r) => r.assetId === where.assetId).map((r) => ({ id: r.id, width: r.width })),
      findUnique: async ({ where }: { where: { id?: string; assetId_width_format?: { assetId: string; width: number; format: string } } }) => {
        const k = where.assetId_width_format;
        const r = where.id ? rows.find((x) => x.id === where.id) : rows.find((x) => x.assetId === k?.assetId && x.width === k?.width && x.format === k?.format);
        return r ? { id: r.id, width: r.width, data: r.data } : null;
      },
      create,
    },
  },
}));

import { GET } from "./route";
import { NextRequest } from "next/server";

const call = (w: string) => GET(new NextRequest(`http://x/api/media/a1?w=${w}`), { params: Promise.resolve({ id: "a1" }) });
const webp = (w: number) => sharp({ create: { width: w, height: w, channels: 3, background: "#369" } }).webp().toBuffer();

beforeEach(async () => {
  rows.length = 0;
  create.mockClear();
  for (const w of [480, 960]) rows.push({ id: `s${w}`, assetId: "a1", width: w, height: w, format: "webp", bytes: 1, data: new Uint8Array(await webp(w)) });
});

describe("image route: small sizes made on demand", () => {
  it("makes a 240 wide copy the first time, keeps it, and then serves the kept one", async () => {
    const first = await call("240");
    expect(first.status).toBe(200);
    expect((await sharp(Buffer.from(await first.arrayBuffer())).metadata()).width).toBe(240);
    expect(create).toHaveBeenCalledTimes(1);
    expect(rows.some((r) => r.width === 240)).toBe(true);
    const second = await call("240");
    expect(second.status).toBe(200);
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("makes 640 from the 960 copy", async () => {
    const res = await call("640");
    expect((await sharp(Buffer.from(await res.arrayBuffer())).metadata()).width).toBe(640);
  });
  it("does not make a size that is not on the list", async () => {
    const res = await call("300");
    expect(create).not.toHaveBeenCalled();
    expect((await sharp(Buffer.from(await res.arrayBuffer())).metadata()).width).toBe(480);
  });
  it("still answers when saving the new copy fails", async () => {
    create.mockRejectedValueOnce(new Error("db down"));
    const res = await call("240");
    expect(res.status).toBe(200);
  });
  it("answers 404 for an unknown picture", async () => {
    rows.length = 0;
    expect((await call("240")).status).toBe(404);
  });
});
