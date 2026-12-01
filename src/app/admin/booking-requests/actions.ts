"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { guardPermission, writeAudit } from "@/lib/adminGuard";
import { isStatus } from "@/lib/quickBooking/quickBooking";

export type Result = { ok: boolean; error?: string };

// Status and the staff's own notes. The customer's details are never edited here, so the record stays what they sent.
export async function updateBookingRequest(id: string, _previous: Result | null, form: FormData): Promise<Result> {
  const g = await guardPermission("orders.manage");
  if (!g.ok) return { ok: false, error: g.error };
  const status = String(form.get("status") ?? "");
  const staffNotes = String(form.get("staffNotes") ?? "").slice(0, 2000).trim();
  if (!isStatus(status)) return { ok: false, error: "Choose a status." };

  const before = await prisma.bookingRequest.findUnique({ where: { id }, select: { status: true, staffNotes: true } });
  if (!before) return { ok: false, error: "This request no longer exists." };
  await prisma.bookingRequest.update({
    where: { id },
    data: { status, staffNotes, ...(status !== before.status ? { statusAt: new Date(), statusByName: g.admin.name } : {}) },
  });
  await writeAudit(g.admin, "bookingRequest.update", "BookingRequest", id, before, { status, staffNotes });
  revalidatePath("/admin/booking-requests");
  return { ok: true };
}
