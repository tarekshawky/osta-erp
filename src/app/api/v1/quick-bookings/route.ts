import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError, corsPreflight, CORS_HEADERS } from "@/lib/apiResponse";
import { hashIp, looksLikeBot } from "@/lib/forms/forms";
import { MAX_BODY_BYTES, RATE_LIMIT, nextNumber, numberPrefix, validateBooking } from "@/lib/quickBooking/quickBooking";

export function OPTIONS() {
  return corsPreflight();
}

const prismaCode = (e: unknown) => (e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "");

// A booking sent from the website without an account.
export async function POST(request: NextRequest) {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return apiError("too_large", "The photos are too large. Remove one and try again.", 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text);
    if (!body || typeof body !== "object") throw new Error();
  } catch {
    return apiError("invalid_request", "Request body must be valid JSON.", 400);
  }

  // Bots get a normal-looking answer without a number, and nothing is stored.
  if (looksLikeBot(body.website, body.elapsedMs)) return apiSuccess({ number: "" });

  const result = validateBooking(body);
  if (!result.ok) {
    return Response.json({ error: { code: "validation", message: "Please check the highlighted fields.", fields: result.errors } }, { status: 422, headers: CORS_HEADERS });
  }
  const { photos, idempotencyKey, ...data } = result.data;

  try {
    // Pressing Send twice, or sending again after a lost reply, gives back the same request.
    if (idempotencyKey) {
      const had = await prisma.bookingRequest.findUnique({ where: { idempotencyKey }, select: { number: true } });
      if (had) return apiSuccess({ number: had.number });
    }

    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || request.headers.get("x-real-ip") || "unknown";
    const ipHash = hashIp(ip);
    const since = (ms: number) => prisma.bookingRequest.count({ where: { ipHash, createdAt: { gte: new Date(Date.now() - ms) } } });
    const [lately, today] = await Promise.all([since(10 * 60_000), since(24 * 60 * 60_000)]);
    if (lately >= RATE_LIMIT.perTenMinutes || today >= RATE_LIMIT.perDay) return apiError("rate_limited", "Too many requests. Please message us on WhatsApp.", 429);

    const prefix = numberPrefix(new Date());
    try {
      const created = await prisma.$transaction(
        async (tx) => {
          // Numbers are handed out one request at a time, so two sent at the same moment cannot pick the same one.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('booking-request-number'))`;
          const last = await tx.bookingRequest.findFirst({ where: { number: { startsWith: prefix } }, orderBy: { number: "desc" }, select: { number: true } });
          return tx.bookingRequest.create({
            data: {
              ...data,
              number: nextNumber(prefix, last?.number ?? null),
              ipHash,
              idempotencyKey: idempotencyKey ?? null,
              photos: { create: photos.map((p) => ({ mime: p.mime, size: p.bytes.length, bytes: new Uint8Array(p.bytes) })) },
            },
            select: { number: true },
          });
        },
        { maxWait: 15_000, timeout: 20_000 },
      );
      return apiSuccess({ number: created.number }, { status: 201 });
    } catch (e) {
      // The same send arriving twice at once: the first one saved it.
      if (prismaCode(e) === "P2002" && idempotencyKey) {
        const had = await prisma.bookingRequest.findUnique({ where: { idempotencyKey }, select: { number: true } });
        if (had) return apiSuccess({ number: had.number });
      }
      throw e;
    }
  } catch (e) {
    console.error("[quick-bookings] could not save:", prismaCode(e) || (e instanceof Error ? e.name : "unknown"));
    return apiError("unavailable", "We could not save your request. Please send it on WhatsApp.", 503);
  }
}
