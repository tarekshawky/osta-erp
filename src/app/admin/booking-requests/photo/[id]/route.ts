import { prisma } from "@/lib/prisma";
import { peekPermission } from "@/lib/adminGuard";

// A customer's photo, for signed-in staff who may see orders. Never cached by anything shared.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const g = await peekPermission("orders.view");
  if ("error" in g) return new Response("Not allowed", { status: g.error === "unauthorized" ? 401 : 403 });
  const { id } = await context.params;
  const photo = await prisma.bookingRequestPhoto.findUnique({ where: { id }, select: { mime: true, bytes: true } });
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(photo.bytes), {
    headers: { "Content-Type": photo.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" },
  });
}
