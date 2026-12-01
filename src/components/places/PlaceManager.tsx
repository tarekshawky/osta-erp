"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, History, Lock, Plus, Trash2, X } from "lucide-react";
import { createPlace, deletePlace, listVersions, movePlaceInOrder, placePreviewUrl, publishPlace, restoreVersion, savePlace, setConfirmation, setStage, unpublishPlace, type PlaceResult } from "@/app/admin/website/location-manager/actions";
import { withStarter } from "@/lib/places/starter";
import { ImageUploadField } from "@/components/ImageUploadField";
import type { Board, EmirateRow, PlaceRow } from "@/lib/places/data";
import { COVERAGE, COVERAGE_LABEL, DESCRIPTION_MAX, DESCRIPTION_MIN, TITLE_MAX, placePath, slugFrom, type Coverage, type PlaceInputValue, type TextKey } from "@/lib/places/places";

const CARD = "rounded-3xl bg-white p-5 shadow-lg shadow-indigo-900/5";
const FIELD = "w-full rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-[#10163a] outline-none focus:border-[#4a7dff]";
const LABEL = "mb-1 block text-xs font-semibold text-[#6b7399]";
const PRIMARY = "flex min-h-11 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#4a7dff] to-[#2a50c8] px-5 py-2 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 disabled:cursor-not-allowed disabled:opacity-50";
const SOFT = "flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#10163a] shadow-md shadow-indigo-900/10 disabled:cursor-not-allowed disabled:opacity-50";
const BADGE: Record<Coverage, string> = { active: "bg-emerald-50 text-emerald-700", limited: "bg-amber-50 text-amber-700", soon: "bg-slate-100 text-slate-600" };

const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dubai" }).format(new Date(iso));
const toInput = (p: PlaceRow): PlaceInputValue => ({
  kind: p.kind, emirateId: p.emirateId, parentId: p.parentId, nameEn: p.nameEn, nameAr: p.nameAr, slug: p.slug, coverage: p.coverage, team: p.team,
  officeId: p.officeId, services: p.services, nearbyIds: p.nearbyIds, imageUrl: p.imageUrl, text: p.text, facts: p.facts, faqs: p.faqs,
});

type Run = (action: () => Promise<PlaceResult>, success: string, after?: (r: PlaceResult) => void) => void;
type Adding = { kind: "area" | "compound"; emirateId: string; parentId: string | null; nameEn: string; nameAr: string; slug: string };

function Field({ label, value, onChange, rtl, area, count, placeholder }: { label: string; value: string; onChange: (v: string) => void; rtl?: boolean; area?: boolean; count?: string; placeholder?: string }) {
  const common = { value, dir: rtl ? ("rtl" as const) : ("ltr" as const), placeholder, className: FIELD, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  return (
    <label className="block">
      <span className={`${LABEL} flex justify-between gap-2`}><span>{label}</span>{count && <span className="font-normal">{count}</span>}</span>
      {area ? <textarea rows={3} {...common} /> : <input {...common} />}
    </label>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="mt-6 border-t border-slate-100 pt-4">
      <legend className="sr-only">{title}</legend>
      <h3 className="text-sm font-bold text-[#10163a]">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-[#6b7399]">{hint}</p>}
      <div className="mt-3 flex flex-col gap-3">{children}</div>
    </fieldset>
  );
}

// A neighbouring area can be added from inside the place being edited, without leaving it or losing what was typed. It
// starts as Coming soon, like every new place.
function AddNearby({ emirate, run, pending, added }: { emirate: EmirateRow; run: Run; pending: boolean; added: (id: string) => void }) {
  const [nameEn, setNameEn] = useState("");
  const [nameAr, setNameAr] = useState("");
  const ready = !!nameEn.trim() && !!nameAr.trim() && !!slugFrom(nameEn);
  const add = () => {
    if (!ready || pending) return;
    run(() => createPlace({ kind: "area", emirateId: emirate.id, parentId: null, nameEn, nameAr, slug: slugFrom(nameEn) }), "Area added with its “Coming soon” page, and ticked. Press Save to keep the link.", (r) => {
      added(r.id!);
      setNameEn("");
      setNameAr("");
    });
  };
  // Enter adds the area; it must not do anything to the rest of the screen.
  const onEnter = (e: { key: string; preventDefault: () => void }) => {
    if (e.key === "Enter") { e.preventDefault(); add(); }
  };
  return (
    <div className="rounded-2xl bg-[#f6f8fe] p-3">
      <p className="text-xs font-bold text-[#10163a]">Add a nearby area in {emirate.nameEn}</p>
      <div className="mt-2 grid gap-2 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <label className="block"><span className={LABEL}>New area · English</span><input value={nameEn} onChange={(e) => setNameEn(e.target.value)} onKeyDown={onEnter} className={FIELD} /></label>
        <label className="block"><span className={LABEL}>New area · العربية</span><input dir="rtl" value={nameAr} onChange={(e) => setNameAr(e.target.value)} onKeyDown={onEnter} className={FIELD} /></label>
        <button type="button" onClick={add} disabled={!ready || pending} className={`${SOFT} min-h-11`}><Plus size={13} aria-hidden /> Add and tick</button>
      </div>
      <p className="mt-2 text-xs text-[#6b7399]">Type both names. It starts as Coming soon. It counts for the quality gate only after you open it and set it to Active or Limited.</p>
    </div>
  );
}

function Tree({ board, selected, onSelect, onAdd, run, pending, canEdit }: {
  board: Board; selected: string | null; onSelect: (id: string) => void; onAdd: (a: Adding) => void; run: Run; pending: boolean; canEdit: boolean;
}) {
  const [closed, setClosed] = useState<string[]>([]);
  const [reviewOnly, setReviewOnly] = useState(false);
  const waiting = board.places.filter((p) => p.stage === "review");
  const blank = (kind: Adding["kind"], emirateId: string, parentId: string | null): Adding => ({ kind, emirateId, parentId, nameEn: "", nameAr: "", slug: "" });

  const row = (p: PlaceRow, group: PlaceRow[], depth: number) => {
    const at = group.findIndex((g) => g.id === p.id);
    const on = p.id === selected;
    return (
      <div key={p.id} className={`flex items-center gap-1 rounded-2xl border-2 pr-1 ${on ? "border-[#4a7dff] bg-[#eef3ff]" : "border-transparent hover:bg-white"}`} style={{ marginLeft: depth * 16 }}>
        {/* The badge wraps under a long name instead of cutting it off. */}
        <button type="button" onClick={() => onSelect(p.id)} aria-current={on || undefined} className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-3 py-1.5 text-left">
          <span className="min-w-0 break-words text-sm font-semibold text-[#10163a]">{p.nameEn}</span>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${BADGE[p.coverage]}`}>{p.coverage === "limited" ? "Limited" : COVERAGE_LABEL[p.coverage]}</span>
        </button>
        {on && canEdit && !reviewOnly && (
          <>
            <button type="button" aria-label={`Move ${p.nameEn} up`} disabled={pending || at === 0} onClick={() => run(() => movePlaceInOrder(p.id, "up"), "Order saved.")} className="flex h-9 w-7 items-center justify-center text-[#10163a] disabled:opacity-30"><ArrowUp size={14} /></button>
            <button type="button" aria-label={`Move ${p.nameEn} down`} disabled={pending || at === group.length - 1} onClick={() => run(() => movePlaceInOrder(p.id, "down"), "Order saved.")} className="flex h-9 w-7 items-center justify-center text-[#10163a] disabled:opacity-30"><ArrowDown size={14} /></button>
          </>
        )}
      </div>
    );
  };

  return (
    <nav aria-label="Locations" className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="text-sm font-bold text-[#10163a]">Locations</h2>
        <button type="button" aria-pressed={reviewOnly} onClick={() => setReviewOnly(!reviewOnly)} className={`${SOFT} ${reviewOnly ? "!bg-[#10163a] !text-white" : ""}`}>Needs review: {waiting.length}</button>
      </div>
      {reviewOnly && (waiting.length ? waiting.map((p) => row(p, waiting, 0)) : <p className="px-3 py-2 text-sm text-[#6b7399]">Nothing is waiting for review.</p>)}
      {!reviewOnly && board.emirates.map((e) => {
        const areas = board.places.filter((p) => p.emirateId === e.id && !p.parentId);
        const open = !closed.includes(e.id);
        return (
          <div key={e.id} className="flex flex-col gap-1">
            <div className="flex items-center gap-1">
              <button type="button" aria-expanded={open} onClick={() => setClosed(open ? [...closed, e.id] : closed.filter((c) => c !== e.id))} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-2xl px-2 text-left hover:bg-white">
                {open ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
                <span className="truncate text-sm font-bold text-[#10163a]">{e.nameEn}</span>
                <span className="ml-auto shrink-0 text-xs text-[#6b7399]">{board.places.filter((p) => p.emirateId === e.id).length}</span>
              </button>
              {canEdit && <button type="button" onClick={() => onAdd(blank("area", e.id, null))} aria-label={`Add an area in ${e.nameEn}`} className={SOFT}><Plus size={13} aria-hidden /> Area</button>}
            </div>
            {open && areas.map((a) => {
              const compounds = board.places.filter((p) => p.parentId === a.id);
              return (
                <div key={a.id} className="flex flex-col gap-1">
                  {row(a, areas, 1)}
                  {compounds.map((c) => row(c, compounds, 2))}
                  {canEdit && a.id === selected && <button type="button" onClick={() => onAdd(blank("compound", e.id, a.id))} className={`${SOFT} ml-8 w-fit`}><Plus size={13} aria-hidden /> Compound in {a.nameEn}</button>}
                </div>
              );
            })}
          </div>
        );
      })}
      <p className="mt-2 px-1 text-xs text-[#6b7399]">Emirates come from <Link href="/admin/website/areas" className="font-semibold text-[#2a50c8] underline">Service areas</Link>.</p>
    </nav>
  );
}

function NewPlace({ adding, board, change, cancel, run, pending, mayLeave, created }: {
  adding: Adding; board: Board; change: (a: Adding) => void; cancel: () => void; run: Run; pending: boolean; mayLeave: () => boolean; created: (id: string) => void;
}) {
  const emirate = board.emirates.find((e) => e.id === adding.emirateId)!;
  const parent = board.places.find((p) => p.id === adding.parentId);
  return (
    <form className={CARD} onSubmit={(e) => { e.preventDefault(); if (!mayLeave()) return; run(() => createPlace(adding), "Added. Its page now opens on the website as “Coming soon”, hidden from Google.", (r) => created(r.id!)); }}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-base font-bold text-[#10163a]">New {adding.kind} in {parent ? `${parent.nameEn}, ` : ""}{emirate.nameEn}</h2>
        <button type="button" onClick={cancel} aria-label="Close" className="flex h-9 w-9 items-center justify-center"><X size={16} /></button>
      </div>
      <div className="mt-3 flex flex-col gap-3">
        {/* The address name follows the English name until someone edits it. */}
        <Field label="Name · English" value={adding.nameEn} onChange={(nameEn) => change({ ...adding, nameEn, slug: adding.slug === slugFrom(adding.nameEn) ? slugFrom(nameEn) : adding.slug })} />
        <Field label="Name · العربية" rtl value={adding.nameAr} onChange={(nameAr) => change({ ...adding, nameAr })} />
        <Field label="Address name" value={adding.slug} onChange={(slug) => change({ ...adding, slug })} />
        <p dir="ltr" className="text-xs text-[#6b7399]">{placePath(emirate.slug, adding.slug || "…", parent?.slug)}</p>
        <button type="submit" disabled={pending} className={`${PRIMARY} w-fit`}>{pending ? "Adding…" : "Add it"}</button>
      </div>
    </form>
  );
}

// A look at the saved draft as the website would show it. The link is made first, then pressed, so no browser blocks it.
function PreviewLink({ id, dirty }: { id: string; dirty: boolean }) {
  const [state, setState] = useState<{ url?: string; error?: string; busy?: boolean }>({});
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={dirty || state.busy} onClick={() => { setState({ busy: true }); void placePreviewUrl(id).then((r) => setState(r.ok ? { url: r.url } : { error: r.error })).catch(() => setState({ error: "Could not reach the server. Try again." })); }} className={SOFT}>{state.busy ? "Preparing…" : "Preview"}</button>
      {state.url && <a href={state.url} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-[#2a50c8] underline">Open preview (15 minutes)</a>}
      {state.error && <span role="alert" className="text-xs text-red-700">{state.error}</span>}
      {dirty && <span className="text-xs text-[#6b7399]">Save first.</span>}
    </div>
  );
}

function Editor({ place, board, run, pending, canEdit, canPublish, siteUrl, deleted, onDirty }: {
  place: PlaceRow; board: Board; run: Run; pending: boolean; canEdit: boolean; canPublish: boolean; siteUrl: string; deleted: () => void; onDirty: (dirty: boolean) => void;
}) {
  const [form, setForm] = useState<PlaceInputValue>(() => toInput(place));
  const [versions, setVersions] = useState<{ id: string; at: string; by: string }[] | null>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(toInput(place));
  const set = (patch: Partial<PlaceInputValue>) => setForm((f) => ({ ...f, ...patch }));
  const setText = (key: TextKey) => (value: string) => setForm((f) => ({ ...f, text: { ...f.text, [key]: value } }));
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  // The screen asks before opening another place, so it needs to know about unsaved typing.
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const emirate = board.emirates.find((e) => e.id === form.emirateId) as EmirateRow;
  const parent = board.places.find((p) => p.id === form.parentId);
  const parents = board.places.filter((p) => p.emirateId === form.emirateId && p.kind === "area" && p.id !== place.id);
  const nearbyChoices = board.places.filter((p) => p.id !== place.id);
  const hasChildren = board.places.some((p) => p.parentId === place.id);
  const blocked = pending || dirty;
  const live = !!place.publishedPath;
  // One rule and one action for both places "Publish" can be pressed: beside Draft and Review, and under the quality gate.
  const publishable = canPublish && !blocked && place.gate.passes && (!live || place.unpublishedChanges);
  const publishLabel = !live ? "Publish" : place.unpublishedChanges ? "Publish changes" : "Published";
  const publish = () => run(() => publishPlace(place.id, place.updatedAt), live ? "The page on the website is updated." : "Published. The page is on the website.");
  const starterNames = { en: [form.nameEn, parent?.nameEn ?? "", emirate?.nameEn ?? ""], ar: [form.nameAr, parent?.nameAr ?? "", emirate?.nameAr ?? ""] };
  const emptyTitles = JSON.stringify(withStarter(form.text, starterNames)) !== JSON.stringify(form.text);
  // A chosen service that was unpublished, renamed or deleted, or an office that was closed, must stay visible so it can be removed.
  const staleServices = [...new Set([...place.services, ...form.services])].filter((slug) => !board.services.some((s) => s.slug === slug));
  const serviceChoices = [...board.services, ...staleServices.map((slug) => ({ slug, name: `${slug} (not published now: untick it)` }))];
  const officeIsStale = !!form.officeId && !board.offices.some((o) => o.id === form.officeId);
  const pair = (label: string, key: "h1" | "answer" | "intro" | "local" | "imageAlt" | "seoTitle" | "seoDescription", area = false, max?: string) => (
    <div className="grid gap-3 md:grid-cols-2">
      <Field label={`${label} · English`} area={area} count={max ? `${form.text[`${key}En`].length} ${max}` : undefined} value={form.text[`${key}En`]} onChange={setText(`${key}En`)} />
      <Field label={`${label} · العربية`} area={area} rtl count={max ? `${form.text[`${key}Ar`].length} ${max}` : undefined} value={form.text[`${key}Ar`]} onChange={setText(`${key}Ar`)} />
    </div>
  );

  return (
    <>
      <section aria-label="Details" className={`${CARD} min-w-0`}>
        <h2 className="text-lg font-bold text-[#10163a]">{place.nameEn} · {board.emirates.find((e) => e.id === place.emirateId)?.nameEn}</h2>
        <fieldset disabled={!canEdit} className="min-w-0">
          <p className={`${LABEL} mt-4`}>Coverage status</p>
          <div role="radiogroup" aria-label="Coverage status" className="flex flex-wrap gap-2">
            {COVERAGE.map((c) => <button key={c} type="button" role="radio" aria-checked={form.coverage === c} onClick={() => set({ coverage: c })} className={`${SOFT} ${form.coverage === c ? "!bg-[#10163a] !text-white" : ""}`}>{COVERAGE_LABEL[c]}</button>)}
          </div>

          <div className="mt-4 flex flex-col gap-3">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Name · English" value={form.nameEn} onChange={(nameEn) => set({ nameEn })} />
              <Field label="Name · العربية" rtl value={form.nameAr} onChange={(nameAr) => set({ nameAr })} />
            </div>
            <Field label="Address name" value={form.slug} onChange={(slug) => set({ slug })} />
            <p dir="ltr" className="-mt-1 break-all text-xs text-[#6b7399]">{live ? "Address after publishing" : "Address on the website"}: {placePath(emirate?.slug ?? "", form.slug, parent?.slug)}</p>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Team responsible" value={form.team} onChange={(team) => set({ team })} />
              <label className="block"><span className={LABEL}>Nearest office</span>
                <select value={form.officeId ?? ""} onChange={(e) => set({ officeId: e.target.value || null })} className={FIELD}>
                  <option value="">Not chosen</option>
                  {officeIsStale && <option value={form.officeId!}>An office that is not active now (choose another)</option>}
                  {board.offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </label>
            </div>
          </div>

          <Section title="Services available here" hint="Only ticked services will appear on the page.">
            <div className="grid gap-1 md:grid-cols-2">
              {serviceChoices.map((s) => (
                <label key={s.slug} className="flex min-h-10 items-center gap-2.5 text-sm text-[#10163a]"><input type="checkbox" className="h-4 w-4 accent-[#3a63dd]" checked={form.services.includes(s.slug)} onChange={() => set({ services: toggle(form.services, s.slug) })} />{s.name}</label>
              ))}
              {!serviceChoices.length && <p className="text-sm text-[#6b7399]">No published website services yet.</p>}
            </div>
          </Section>

          <Section title="Verified local facts" hint="Property types, landmarks, building or climate notes. Each needs a source link or a note on how it was checked.">
            {form.facts.map((f, i) => {
              const put = (patch: Partial<typeof f>) => set({ facts: form.facts.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <div key={i} className="rounded-2xl bg-[#f6f8fe] p-3">
                  <div className="grid gap-2 md:grid-cols-2">
                    <Field label={`Fact ${i + 1} · English`} value={f.textEn} onChange={(textEn) => put({ textEn })} />
                    <Field label={`Fact ${i + 1} · العربية`} rtl value={f.textAr} onChange={(textAr) => put({ textAr })} />
                  </div>
                  <div className="mt-2 flex items-end gap-2">
                    <div className="min-w-0 flex-1"><Field label="Source or how it was checked" value={f.source} onChange={(source) => put({ source })} /></div>
                    <button type="button" aria-label={`Remove fact ${i + 1}`} onClick={() => set({ facts: form.facts.filter((_, j) => j !== i) })} className="flex h-11 w-11 shrink-0 items-center justify-center text-red-600"><Trash2 size={15} /></button>
                  </div>
                </div>
              );
            })}
            <button type="button" onClick={() => set({ facts: [...form.facts, { textEn: "", textAr: "", source: "" }] })} className={`${SOFT} w-fit`}><Plus size={13} aria-hidden /> Add a fact</button>
          </Section>

          <Section title="Page text" hint="Only what is true for this place. Shared text such as warranty and booking steps is not typed here.">
            {emptyTitles && (
              <button type="button" onClick={() => setForm((f) => ({ ...f, text: withStarter(f.text, starterNames) }))} className={`${SOFT} w-fit`}><Plus size={13} aria-hidden /> Fill the empty titles and descriptions</button>
            )}
            {pair("Main heading (H1)", "h1")}
            {pair("Short direct answer", "answer", true)}
            {pair("Osta in this area", "intro", true)}
            {pair("Local description", "local", true)}
          </Section>

          <Section title="Questions and answers for this place">
            {form.faqs.map((f, i) => {
              const put = (patch: Partial<typeof f>) => set({ faqs: form.faqs.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <div key={i} className="rounded-2xl bg-[#f6f8fe] p-3">
                  <div className="grid gap-2 md:grid-cols-2">
                    <Field label={`Question ${i + 1} · English`} value={f.questionEn} onChange={(questionEn) => put({ questionEn })} />
                    <Field label={`Question ${i + 1} · العربية`} rtl value={f.questionAr} onChange={(questionAr) => put({ questionAr })} />
                    <Field label="Answer · English" area value={f.answerEn} onChange={(answerEn) => put({ answerEn })} />
                    <Field label="الإجابة · العربية" area rtl value={f.answerAr} onChange={(answerAr) => put({ answerAr })} />
                  </div>
                  <button type="button" onClick={() => set({ faqs: form.faqs.filter((_, j) => j !== i) })} className="mt-2 flex min-h-9 items-center gap-1.5 text-xs font-bold text-red-600"><Trash2 size={13} aria-hidden /> Remove question {i + 1}</button>
                </div>
              );
            })}
            <button type="button" onClick={() => set({ faqs: [...form.faqs, { questionEn: "", questionAr: "", answerEn: "", answerAr: "" }] })} className={`${SOFT} w-fit`}><Plus size={13} aria-hidden /> Add a question</button>
          </Section>

          <Section title="Nearby areas" hint="Tick the places next to this one, so their pages link to each other.">
            <div className="grid gap-1 md:grid-cols-2">
              {nearbyChoices.map((o) => (
                <label key={o.id} className="flex min-h-10 items-center gap-2.5 text-sm text-[#10163a]"><input type="checkbox" className="h-4 w-4 accent-[#3a63dd]" checked={form.nearbyIds.includes(o.id)} onChange={() => set({ nearbyIds: toggle(form.nearbyIds, o.id) })} />
                  {o.nameEn} <span className="text-xs text-[#6b7399]">{board.emirates.find((e) => e.id === o.emirateId)?.nameEn}{o.coverage === "soon" ? " · coming soon" : ""}</span></label>
              ))}
              {!nearbyChoices.length && <p className="text-sm text-[#6b7399]">There is no other place yet. Add one below.</p>}
            </div>
            {canEdit && emirate && <AddNearby emirate={emirate} run={run} pending={pending} added={(id) => setForm((f) => ({ ...f, nearbyIds: [...new Set([...f.nearbyIds, id])] }))} />}
          </Section>

          <Section title="Search result">
            {pair("SEO title", "seoTitle", false, `/ ${TITLE_MAX}`)}
            {pair("Description", "seoDescription", true, `(${DESCRIPTION_MIN} to ${DESCRIPTION_MAX})`)}
          </Section>

          <Section title="Image">
            <ImageUploadField label="Photo for this place" value={form.imageUrl} onChange={(imageUrl) => set({ imageUrl })} />
            {pair("Image alt text", "imageAlt")}
          </Section>

          <Section title="Where it sits">
            <div className="grid gap-3 md:grid-cols-3">
              <label className="block"><span className={LABEL}>Type</span>
                <select value={form.kind} disabled={hasChildren} onChange={(e) => set({ kind: e.target.value === "compound" ? "compound" : "area", parentId: null })} className={FIELD}><option value="area">Area</option><option value="compound">Compound</option></select>
              </label>
              <label className="block"><span className={LABEL}>Emirate</span>
                <select value={form.emirateId} onChange={(e) => set({ emirateId: e.target.value, parentId: null })} className={FIELD}>{board.emirates.map((e) => <option key={e.id} value={e.id}>{e.nameEn}</option>)}</select>
              </label>
              {form.kind === "compound" && (
                <label className="block"><span className={LABEL}>Inside the area</span>
                  <select value={form.parentId ?? ""} onChange={(e) => set({ parentId: e.target.value || null })} className={FIELD}><option value="">Choose an area</option>{parents.map((p) => <option key={p.id} value={p.id}>{p.nameEn}</option>)}</select>
                </label>
              )}
            </div>
            {hasChildren && <p className="text-xs text-[#6b7399]">It has compounds inside it, so it stays an area. Moving it to another emirate takes them along.</p>}
          </Section>
        </fieldset>

        {canEdit && (
          <div className="sticky bottom-3 mt-6 flex flex-wrap items-center gap-3 rounded-3xl border border-slate-100 bg-white/95 p-3 shadow-xl shadow-indigo-900/15">
            <button type="button" disabled={pending || !dirty} onClick={() => run(() => savePlace(place.id, form, place.updatedAt), "Saved.")} className={PRIMARY}>{pending ? "Saving…" : "Save"}</button>
            {dirty && <button type="button" onClick={() => setForm(toInput(place))} className={SOFT}>Discard changes</button>}
            <span className="text-xs text-[#6b7399]">{dirty ? "Not saved yet." : `Saved ${day(place.updatedAt)}${place.updatedByName ? ` · ${place.updatedByName}` : ""}`}</span>
          </div>
        )}
      </section>

      <div className="flex min-w-0 flex-col gap-4 lg:col-start-2 xl:col-start-3">
        <section className={CARD} aria-label="Content stage">
          <h2 className="text-sm font-bold text-[#10163a]">Content</h2>
          <p className="mt-0.5 text-xs text-[#6b7399]">Draft → Review → Published</p>
          {live && (
            <p className="mt-2 text-xs text-[#10163a]">
              On the website since {place.publishedAt ? day(place.publishedAt) : "—"}{place.publishedByName ? ` · ${place.publishedByName}` : ""}.{" "}
              {siteUrl && <a href={`${siteUrl}${place.publishedPath}`} target="_blank" rel="noopener noreferrer" className="font-bold text-[#2a50c8] underline">Open the page</a>}
            </p>
          )}
          {!live && siteUrl && (
            <p className="mt-2 text-xs text-[#10163a]">
              Its address already opens as a “Coming soon” page, hidden from Google, with none of this draft on it.{" "}
              <a href={`${siteUrl}${place.path.replace(/\/+$/, "")}`} target="_blank" rel="noopener noreferrer" className="font-bold text-[#2a50c8] underline">Open it</a>
            </p>
          )}
          {place.unpublishedChanges && <p role="status" className="mt-1 text-xs font-semibold text-amber-700">Saved changes are not on the website yet. Press “Publish changes”.</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {(["draft", "review"] as const).map((s) => <button key={s} type="button" aria-pressed={place.stage === s} disabled={!canEdit || blocked || place.stage === s} onClick={() => run(() => setStage(place.id, s), s === "review" ? "Sent to review." : "Back to draft.")} className={`${SOFT} capitalize ${place.stage === s ? "!bg-[#10163a] !text-white !opacity-100" : ""}`}>{s}</button>)}
            <button type="button" disabled={!publishable} onClick={publish} className={`${SOFT} ${live && !place.unpublishedChanges ? "!bg-emerald-700 !text-white !opacity-100" : publishable ? "!bg-[#2a50c8] !text-white" : ""}`}>
              {live && !place.unpublishedChanges ? <Check size={12} aria-hidden /> : !publishable && <Lock size={12} aria-hidden />} {publishLabel}
            </button>
          </div>
        </section>

        <section className={CARD} aria-label="Quality gate">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#10163a]">Quality gate</h2>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${place.gate.passes ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{place.gate.passes ? "All passed" : `${place.gate.toFix} to fix`}</span>
          </div>
          {dirty && <p role="status" className="mt-2 text-xs font-semibold text-amber-700">These results are for the last save.</p>}
          <ul className="mt-3 flex flex-col gap-3">
            {place.gate.items.map((i) => (
              <li key={i.id} className="flex gap-2.5 text-sm text-[#10163a]">
                {i.ok ? <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" aria-label="Passed" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" aria-label="To fix" />}
                <span className="min-w-0 flex-1"><span className="block">{i.label}</span>{i.fix && <span className="block text-xs text-[#6b7399]">{i.fix}</span>}</span>
                {i.detail && <span className="max-w-24 shrink-0 text-right text-xs text-[#6b7399]">{i.detail}</span>}
              </li>
            ))}
          </ul>

          <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-3">
            {(["coverage", "claims"] as const).map((which) => {
              const at = which === "coverage" ? place.coverageConfirmedAt : place.claimsCheckedAt;
              const by = which === "coverage" ? place.coverageConfirmedByName : place.claimsCheckedByName;
              return at ? (
                <div key={which} className="flex items-center justify-between gap-2 text-xs text-[#10163a]">
                  <span>{which === "coverage" ? "Coverage confirmed" : "Claims checked"} by {by}, {day(at)}</span>
                  {canPublish && <button type="button" disabled={blocked} onClick={() => run(() => setConfirmation(place.id, which, false, place.updatedAt), "Removed.")} className="min-h-9 shrink-0 font-bold text-red-600 disabled:opacity-40">Undo</button>}
                </div>
              ) : (
                <button key={which} type="button" disabled={!canPublish || blocked} onClick={() => run(() => setConfirmation(place.id, which, true, place.updatedAt), which === "coverage" ? "Coverage confirmed." : "Marked as checked.")} className={SOFT}>
                  <Check size={13} aria-hidden /> {which === "coverage" ? "Confirm coverage" : "I checked the claims"}
                </button>
              );
            })}
            {!canPublish && <p className="text-xs text-[#6b7399]">Confirming needs the “publish locations” permission.</p>}
          </div>

          {place.gate.warnings.length > 0 && (
            <div className="mt-4 rounded-2xl bg-[#f6f8fe] p-3">
              <p className="text-xs font-bold text-[#10163a]">Warnings (do not block)</p>
              <ul className="mt-1 list-disc pl-4 text-xs text-[#6b7399]">{place.gate.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          )}

          <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-3">
            <PreviewLink id={place.id} dirty={dirty} />
            <button type="button" disabled={!publishable} onClick={publish} className={`${PRIMARY} w-full`}>
              {!place.gate.passes && <Lock size={14} aria-hidden />} {publishLabel}
            </button>
            <p className="text-xs text-[#6b7399]">
              {!canPublish ? "Publishing needs the “publish locations” permission."
                : dirty ? "Save your changes first."
                : !place.gate.passes ? "Publish opens when everything above passes."
                : live ? "Saving does not change the live page until you publish again."
                : "Publishing replaces the “Coming soon” page with this one and lets Google list it."}
            </p>
            {live && canPublish && (
              <button type="button" disabled={pending} onClick={() => run(() => unpublishPlace(place.id), "Unpublished. Its address now says “Coming soon”.")} className="min-h-9 w-fit text-xs font-bold text-red-600 disabled:opacity-40">Unpublish</button>
            )}
          </div>
        </section>

        <section className={CARD} aria-label="History">
          <button type="button" onClick={() => (versions ? setVersions(null) : void listVersions(place.id).then(setVersions))} aria-expanded={!!versions} className="flex min-h-9 w-full items-center gap-2 text-sm font-bold text-[#10163a]"><History size={15} aria-hidden /> Version history</button>
          {versions && (
            <ul className="mt-2 flex flex-col gap-1">
              {versions.map((v, i) => (
                <li key={v.id} className="flex items-center justify-between gap-2 text-xs text-[#10163a]">
                  <span>{day(v.at)} · {new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" }).format(new Date(v.at))} · {v.by}</span>
                  {i === 0 ? <span className="text-[#6b7399]">latest</span> : canEdit && <button type="button" disabled={blocked} onClick={() => window.confirm("Bring this version back? It is saved as a new version.") && run(() => restoreVersion(place.id, v.id, place.updatedAt), "Version restored.")} className="min-h-9 font-bold text-[#2a50c8] disabled:opacity-40">Restore</button>}
                </li>
              ))}
            </ul>
          )}
          {canPublish && !live && (
            <button type="button" disabled={pending} onClick={() => window.confirm(`Delete “${place.nameEn}” and its history? This cannot be undone.`) && run(() => deletePlace(place.id), "Deleted.", deleted)} className="mt-3 flex min-h-9 items-center gap-1.5 text-xs font-bold text-red-600"><Trash2 size={13} aria-hidden /> Delete this place</button>
          )}
        </section>
      </div>
    </>
  );
}

export function PlaceManager({ board, canEdit, canPublish, siteUrl }: { board: Board; canEdit: boolean; canPublish: boolean; siteUrl: string }) {
  const [pending, start] = useTransition();
  const [selected, setSelected] = useState<string | null>(board.places[0]?.id ?? null);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const place = board.places.find((p) => p.id === selected) ?? null;
  const unsaved = useRef(false);
  const onDirty = useCallback((dirty: boolean) => { unsaved.current = dirty; }, []);
  const mayLeave = () => !unsaved.current || window.confirm("Leave this place without saving your changes?");

  // On this screen, in about 1 save in 12, the reply with the new data arrives but React does not draw it until some other
  // update happens: the button stayed on "Saving…". Any small update makes it draw, so while the reply is in and the screen
  // is still waiting, make one. Measured with repeated saves; remove only after measuring again without it.
  const [, setNudge] = useState(0);
  const waitingToDraw = pending && !!message?.ok;
  useEffect(() => {
    if (!waitingToDraw) return;
    const timer = window.setInterval(() => setNudge((n) => n + 1), 400);
    return () => window.clearInterval(timer);
  }, [waitingToDraw]);

  const run: Run = (action, success, after) => {
    setMessage(null);
    start(async () => {
      const r = await action().catch(() => ({ ok: false, error: "Could not reach the server. Try again." }) as PlaceResult);
      if (!r.ok) { setMessage({ ok: false, text: r.error ?? "Something went wrong." }); return; }
      setMessage({ ok: true, text: success });
      after?.(r);
      // No router.refresh() here: every successful action calls revalidatePath, so its reply already carries the new page.
      // Asking again at the same moment left the screen stuck on "Saving…" in about 1 save in 10.
    });
  };

  if (!board.emirates.length) {
    return <p className={`${CARD} mt-6 text-sm text-[#10163a]`}>Add your emirates first in <Link href="/admin/website/areas" className="font-semibold text-[#2a50c8] underline">Service areas</Link>.</p>;
  }

  return (
    <div className="mt-5">
      <p role="status" aria-live="polite" className={message ? `fixed bottom-4 left-1/2 z-50 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-2xl px-5 py-3 text-sm font-semibold text-white shadow-xl ${message.ok ? "bg-emerald-700" : "bg-red-700"}` : "sr-only"}>
        {message?.text}
        {message && <button type="button" aria-label="Dismiss" onClick={() => setMessage(null)} className="ml-3 align-middle"><X size={14} /></button>}
      </p>
      <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)_20rem]">
        <div className="lg:row-span-2 xl:row-span-1">
          <Tree board={board} selected={selected} canEdit={canEdit} pending={pending} run={run}
            onSelect={(id) => { if (id !== selected && !mayLeave()) return; setAdding(null); setSelected(id); setMessage(null); }}
            onAdd={(a) => { setAdding(a); setMessage(null); }} />
        </div>
        {adding && <NewPlace adding={adding} board={board} change={setAdding} cancel={() => setAdding(null)} run={run} pending={pending} mayLeave={mayLeave} created={(id) => { setAdding(null); setSelected(id); }} />}
        {/* The editor stays mounted while a new place is typed, so unsaved changes are not lost. A save gives it a new key. */}
        {place && (
          <div className={adding ? "hidden" : "contents"}>
            <Editor key={`${place.id}:${place.updatedAt}`} place={place} board={board} run={run} pending={pending} canEdit={canEdit} canPublish={canPublish} siteUrl={siteUrl} deleted={() => setSelected(null)} onDirty={onDirty} />
          </div>
        )}
        {!place && !adding && <p className={`${CARD} text-sm text-[#6b7399]`}>{board.places.length ? "Choose a place on the left." : "No areas yet. Press “+ Area” beside an emirate to add the first one. It starts as Coming soon and nothing is shown on the website."}</p>}
      </div>
    </div>
  );
}
