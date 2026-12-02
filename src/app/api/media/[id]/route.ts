import { NextRequest, NextResponse } from "next/server";
import { ON_DEMAND_WIDTHS, pickVariant, shrinkVariant } from "@/lib/media/process";
import { contentDb } from "@/lib/prismaContent";

// Public, immutable image delivery. ?w=960 returns the smallest stored width that is at least 960.
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const want = Number(request.nextUrl.searchParams.get("w")) || undefined;

  const list = await contentDb.mediaVariant.findMany({ where: { assetId: id }, select: { id: true, width: true } });
  let chosen = pickVariant(list, want);
  if (!chosen) return new NextResponse("Not found", { status: 404 });

  // A small size (240 or 640 wide) that does not exist yet: make it from the next wider stored size, keep it, and serve it.
  let made: Buffer | null = null;
  if (want && ON_DEMAND_WIDTHS.includes(want) && chosen.width > want) {
    try {
      const source = await contentDb.mediaVariant.findUnique({ where: { id: chosen.id }, select: { data: true } });
      if (source) {
        const small = await shrinkVariant(Buffer.from(source.data), want);
        const row = await contentDb.mediaVariant
          .create({ data: { assetId: id, width: small.width, height: small.height, format: small.format, bytes: small.bytes, data: new Uint8Array(small.data) }, select: { id: true, width: true } })
          // two visitors asked at the same moment: the other one saved it first
          .catch(() => contentDb.mediaVariant.findUnique({ where: { assetId_width_format: { assetId: id, width: small.width, format: small.format } }, select: { id: true, width: true } }));
        if (row) { chosen = row; made = small.data; }
      }
    } catch { /* serve the size we already have */ }
  }

  const etag = `"${chosen.id}"`;
  const headers = {
    // s-maxage lets Vercel's CDN keep the image too (max-age alone only lets the visitor's browser keep it), so the image bytes leave the database
    // about once per image instead of once per visitor. Database network transfer is metered.
    "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
    ETag: etag,
    "Content-Type": "image/webp",
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Origin": "*",
    "Cross-Origin-Resource-Policy": "cross-origin",
  };
  if (request.headers.get("if-none-match") === etag) return new NextResponse(null, { status: 304, headers });

  if (made) return new NextResponse(new Uint8Array(made), { status: 200, headers });
  const variant = await contentDb.mediaVariant.findUnique({ where: { id: chosen.id }, select: { data: true } });
  if (!variant) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(variant.data), { status: 200, headers });
}
