"use client";

import { useActionState, useState } from "react";
import { updateBookingRequest, type Result } from "@/app/admin/booking-requests/actions";
import { STATUSES, STATUS_LABEL } from "@/lib/quickBooking/quickBooking";

export function RequestStatusForm({ id, status, staffNotes, canManage }: { id: string; status: string; staffNotes: string; canManage: boolean }) {
  const [result, action, pending] = useActionState<Result | null, FormData>(updateBookingRequest.bind(null, id), null);
  // Controlled, so what was typed stays on screen after saving.
  const [chosen, setChosen] = useState(status);
  const [notes, setNotes] = useState(staffNotes);
  return (
    <form action={action} className="flex flex-col gap-2">
      <label className="text-xs font-semibold text-slate-500">
        Status
        <select name="status" value={chosen} onChange={(e) => setChosen(e.target.value)} disabled={!canManage} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900">
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      </label>
      <label className="text-xs font-semibold text-slate-500">
        Staff notes (the customer does not see these)
        <textarea name="staffNotes" value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!canManage} rows={3} maxLength={2000} className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900" />
      </label>
      {canManage && (
        <div className="flex items-center gap-3">
          <button type="submit" disabled={pending} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{pending ? "Saving…" : "Save"}</button>
          <span role="status" className={`text-xs ${result?.ok ? "text-green-700" : "text-red-600"}`}>{pending ? "" : result?.ok ? "Saved." : result?.error}</span>
        </div>
      )}
    </form>
  );
}
