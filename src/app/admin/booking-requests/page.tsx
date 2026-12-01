import Link from "next/link";
import { MapPin, MessageCircle, Phone } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { guardPermission } from "@/lib/adminGuard";
import { formatDateTimeSlash } from "@/lib/format";
import { AdminTopBar } from "@/components/admin/AdminTopBar";
import { Pagination } from "@/components/admin/Pagination";
import { PAGE_SIZE, parsePage } from "@/lib/pagination";
import { STATUSES, STATUS_LABEL, isStatus, type BookingStatus } from "@/lib/quickBooking/quickBooking";
import { isMissingTable } from "@/lib/quickBooking/missingTable";
import { RequestStatusForm } from "@/components/quickBooking/RequestStatusForm";
import type { Prisma } from "@/generated/prisma";

const TONE: Record<BookingStatus, string> = {
  NEW: "bg-yellow-50 text-yellow-800", CONTACTED: "bg-blue-50 text-blue-700", CONFIRMED: "bg-indigo-50 text-indigo-700",
  COMPLETED: "bg-green-50 text-green-700", CANCELLED: "bg-red-50 text-red-700",
};

function Row({ label, value }: { label: string; value: string }) {
  return value ? (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 text-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd dir="auto" className="whitespace-pre-line break-words text-start text-slate-900">{value}</dd>
    </div>
  ) : null;
}

async function load(q: string, status: string, page: number) {
  const where: Prisma.BookingRequestWhereInput = {};
  if (isStatus(status)) where.status = status;
  if (q) {
    // A phone typed as 050... finds the saved +97150...
    const digits = q.replace(/\D/g, "").replace(/^0+/, "");
    where.OR = [
      { number: { contains: q, mode: "insensitive" } },
      { fullName: { contains: q, mode: "insensitive" } },
      { service: { contains: q, mode: "insensitive" } },
      ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
    ];
  }
  const [counts, matching] = await Promise.all([
    prisma.bookingRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.bookingRequest.count({ where }),
  ]);
  const totalPages = Math.max(1, Math.ceil(matching / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const rows = await prisma.bookingRequest.findMany({
    where, orderBy: { createdAt: "desc" }, skip: (safePage - 1) * PAGE_SIZE, take: PAGE_SIZE,
    include: { photos: { select: { id: true }, orderBy: { createdAt: "asc" } } },
  });
  return { counts, rows, matching, totalPages, safePage };
}

export default async function BookingRequestsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const g = await guardPermission("orders.view");
  if (!g.ok) return <p className="p-6 text-sm text-slate-600">{g.error}</p>;
  const { q = "", status = "all", page: pageParam } = await searchParams;

  const data = await load(q.trim(), status, parsePage(pageParam)).catch((e) => {
    if (isMissingTable(e)) return null;
    throw e;
  });
  if (!data) {
    return (
      <div className="pb-10">
        <AdminTopBar title="Booking Requests" hideMonth />
        <p className="m-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">The booking tables are not in the database yet. Run <code>npx prisma db push</code>, then open this page again.</p>
      </div>
    );
  }
  const count = (s: string) => data.counts.find((c) => c.status === s)?._count._all ?? 0;
  const tab = (value: string, label: string) => (
    <Link key={value} href={`/admin/booking-requests?status=${value}${q ? `&q=${encodeURIComponent(q)}` : ""}`} aria-current={status === value ? "page" : undefined}
      className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${status === value ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700"}`}>
      {label}
    </Link>
  );

  return (
    <div className="pb-10">
      <AdminTopBar title="Booking Requests" hideMonth />
      <div className="px-4 py-6 sm:px-6">
        <h2 className="text-2xl font-bold text-slate-900">Booking Requests</h2>
        <p className="mt-0.5 text-sm text-slate-500">Sent from the website without an account. {count("NEW")} new.</p>

        <div className="mt-4 flex flex-wrap gap-2">
          {tab("all", `All (${data.counts.reduce((sum, c) => sum + c._count._all, 0)})`)}
          {STATUSES.map((s) => tab(s, `${STATUS_LABEL[s]} (${count(s)})`))}
        </div>
        <form className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input type="hidden" name="status" value={status} />
          <input type="search" name="q" defaultValue={q} placeholder="Search by name, phone, service or reference..." className="flex-1 rounded-lg border border-slate-200 px-4 py-2.5 text-sm text-slate-900" />
          <button type="submit" className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700">Search</button>
        </form>

        {!data.rows.length && <p className="mt-6 rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">No booking requests here.</p>}

        <ul className="mt-5 flex flex-col gap-3">
          {data.rows.map((r) => {
            const s = isStatus(r.status) ? r.status : "NEW";
            const place = [r.area, r.emirate].filter(Boolean).join(", ");
            return (
              <li key={r.id} className="rounded-xl border border-slate-200 bg-white">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                    <span className="font-mono text-sm font-semibold text-slate-900">{r.number}</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${TONE[s]}`}>{STATUS_LABEL[s]}</span>
                    <span dir="auto" className="text-sm font-medium text-slate-900">{r.fullName}</span>
                    <span className="text-sm text-slate-600">{r.service}</span>
                    <span dir="auto" className="text-sm text-slate-500">{place}</span>
                    <span className="ml-auto text-xs text-slate-500">{formatDateTimeSlash(r.createdAt)}</span>
                  </summary>
                  <div className="grid gap-5 border-t border-slate-100 p-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
                    <div>
                      <div className="mb-3 flex flex-wrap gap-2">
                        <a href={`https://wa.me/${r.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-green-700 px-3 py-2 text-xs font-semibold text-white"><MessageCircle size={14} aria-hidden /> WhatsApp</a>
                        <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"><Phone size={14} aria-hidden /> Call</a>
                        {r.mapUrl && <a href={r.mapUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"><MapPin size={14} aria-hidden /> Open in Maps</a>}
                      </div>
                      <dl className="flex flex-col gap-1.5">
                        <Row label="Service" value={r.service} />
                        <Row label="Name" value={r.fullName} />
                        <Row label="Mobile" value={r.phone} />
                        <Row label="Emirate" value={r.emirate} />
                        <Row label="Area" value={r.area} />
                        <Row label="Building / villa" value={r.unit} />
                        <Row label="Address" value={r.address} />
                        <Row label="Problem" value={r.details} />
                        <Row label="Price shown" value={r.priceNote} />
                        <Row label="Sent" value={`${formatDateTimeSlash(r.createdAt)} · ${r.language === "ar" ? "Arabic" : "English"}`} />
                        <Row label="Sent from" value={r.sourcePath} />
                        <Row label="Status set" value={r.statusAt ? `${formatDateTimeSlash(r.statusAt)} by ${r.statusByName ?? "—"}` : ""} />
                      </dl>
                      {r.photos.length > 0 && (
                        <ul className="mt-3 flex flex-wrap gap-2">
                          {r.photos.map((p, i) => (
                            <li key={p.id}>
                              <a href={`/admin/booking-requests/photo/${p.id}`} target="_blank" rel="noopener noreferrer">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={`/admin/booking-requests/photo/${p.id}`} alt={`Photo ${i + 1} from the customer`} loading="lazy" className="h-24 w-24 rounded-lg border border-slate-200 object-cover" />
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <RequestStatusForm id={r.id} status={s} staffNotes={r.staffNotes} canManage={g.can("orders.manage")} />
                  </div>
                </details>
              </li>
            );
          })}
        </ul>

        <Pagination basePath="/admin/booking-requests" searchParams={{ q, status }} page={data.safePage} totalPages={data.totalPages} />
      </div>
    </div>
  );
}
