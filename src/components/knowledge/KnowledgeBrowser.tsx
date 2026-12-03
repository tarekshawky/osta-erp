"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, Check, ChevronLeft, ChevronRight, Copy, Download, Eye, EyeOff, FolderPlus, History, Pencil, Plus, Search, Trash2, Upload, X } from "lucide-react";
import {
  bulkUpdate, deleteEntries, deleteEntryType, deleteSectionV2, duplicateEntry, exportEntries, findEntries, getEntry, getVersion, importEntries, listKnowledge, moveSectionV2,
  restoreVersion, saveEntryType, saveEntryV2, saveSectionV2, setEntryChecked, type PResult,
} from "@/app/admin/website/knowledge/platform-actions";
import { setSectionVisible } from "@/app/admin/website/knowledge/actions";
import type { EntryFull, EntryRow, PlatformData, SectionNode } from "@/lib/knowledge/platformData";
import {
  LANG_MODES, PAGE_SIZES, videoEmbed, STATUSES, STATUS_LABEL, VISIBILITIES, VISIBILITY_HINT, VISIBILITY_LABEL, slugify, typeLabel, type Attachment, type KnowledgeFilter, type PlatformInput, type Status, type Visibility,
} from "@/lib/knowledge/platform";
import { STATE_LABEL } from "@/lib/knowledge/knowledge";
import { RichTextEditor } from "@/components/cms/RichTextEditor";

const CARD = "rounded-3xl bg-white shadow-lg shadow-indigo-900/5";
const FIELD = "w-full rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-[#10163a] outline-none focus:border-[#4a7dff]";
const SMALL = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#10163a] outline-none focus:border-[#4a7dff]";
const PRIMARY = "flex items-center gap-2 rounded-full bg-gradient-to-r from-[#4a7dff] to-[#2a50c8] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 disabled:opacity-50";
const SOFT = "flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#10163a] shadow-md shadow-indigo-900/10 disabled:opacity-50";
const LABEL = "mb-1 block text-xs font-bold uppercase tracking-wide text-[#6b7399]";

const STATUS_STYLE: Record<Status, string> = { DRAFT: "bg-slate-100 text-slate-600", REVIEW: "bg-amber-50 text-amber-700", PUBLISHED: "bg-emerald-50 text-emerald-700", ARCHIVED: "bg-zinc-200 text-zinc-600" };
const VIS_STYLE: Record<Visibility, string> = { PUBLIC: "bg-blue-50 text-blue-700", AI_ONLY: "bg-violet-50 text-violet-700", INTERNAL: "bg-rose-50 text-rose-700" };
const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dubai" }).format(new Date(iso));
const dateInput = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

type Picks = { services: { slug: string; nameEn: string }[]; places: { id: string; nameEn: string; emirate: string }[] };

const blank = (sectionId: string, type = "FAQ"): PlatformInput => ({
  type, sectionId, titleEn: "", titleAr: "", bodyEn: "", bodyAr: "", contentEn: "", contentAr: "", langMode: "both", sourceUrl: "", status: "DRAFT", visibility: "PUBLIC", slug: "",
  tags: [], relatedIds: [], serviceSlugs: [], placeIds: [], topics: [], schemaOn: true, note: "", reviewDueAt: null, attachments: [],
});
const toInput = (e: EntryFull): PlatformInput => ({
  type: e.type, sectionId: e.sectionId, titleEn: e.titleEn, titleAr: e.titleAr, bodyEn: e.bodyEn, bodyAr: e.bodyAr, contentEn: e.contentEn, contentAr: e.contentAr, langMode: e.langMode, sourceUrl: e.sourceUrl,
  status: e.status, visibility: e.visibility, slug: e.slug, tags: e.tags, relatedIds: e.relatedIds, serviceSlugs: e.serviceSlugs, placeIds: e.placeIds, topics: e.topics, schemaOn: e.schemaOn, note: e.note,
  reviewDueAt: dateInput(e.reviewDueAt) || null, attachments: e.attachments.map((a) => ({ url: a.url, name: a.name, kind: (a.kind === "video" || a.kind === "image" ? a.kind : "file") as Attachment["kind"] })),
});

// Sections as a flat list in tree order, each with its depth.
function flatten(sections: SectionNode[]): (SectionNode & { depth: number })[] {
  const out: (SectionNode & { depth: number })[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const s of sections.filter((x) => x.parentId === parent).sort((a, b) => a.sortOrder - b.sortOrder)) { out.push({ ...s, depth }); walk(s.id, depth + 1); }
  };
  walk(null, 0);
  return out;
}

export function KnowledgeBrowser({ initial, picks, canPublish }: { initial: PlatformData; picks: Picks; canPublish: boolean }) {
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState<KnowledgeFilter>({ page: 1, pageSize: 25 });
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [editor, setEditor] = useState<{ id: string | "new"; form: PlatformInput; full: EntryFull | null; versions: { id: string; createdAt: string; changedByName: string; note: string }[]; saved: string } | null>(null);
  const [naming, setNaming] = useState<{ id: string | null; en: string; ar: string; parentId: string | null } | null>(null);
  const [kinds, setKinds] = useState<{ en: string; ar: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const tree = useMemo(() => flatten(data.sections), [data.sections]);

  const reload = useCallback(async (next: KnowledgeFilter) => {
    const r = await listKnowledge(next);
    if (r.ok) { setData(r.data); setSelected(new Set()); } else setMessage({ ok: false, text: r.error });
  }, []);
  // Typing in the search box waits a moment, so each key is not a trip to the server.
  useEffect(() => {
    const t = setTimeout(() => { if ((filter.q ?? "") !== q.trim()) { const next = { ...filter, q: q.trim(), page: 1 }; setFilter(next); start(() => reload(next)); } }, 350);
    return () => clearTimeout(t);
  }, [q, filter, reload]);

  const apply = (patch: Partial<KnowledgeFilter>) => { const next = { ...filter, ...patch, page: patch.page ?? 1 }; setFilter(next); start(() => reload(next)); };
  const refresh = () => reload(filter);
  const run = (action: () => Promise<PResult<object>>, success: string, after?: () => void) => {
    setMessage(null);
    start(async () => {
      const r = await action().catch(() => ({ ok: false, error: "Could not reach the server. Try again." }) as PResult<object>);
      if (!r.ok) { setMessage({ ok: false, text: r.error }); return; }
      setMessage({ ok: true, text: success });
      after?.();
      await refresh();
    });
  };

  const sectionName = (id: string) => data.sections.find((s) => s.id === id)?.titleEn ?? "";
  const currentSection = filter.sectionId ? data.sections.find((s) => s.id === filter.sectionId) : null;
  const addSectionId = currentSection?.id ?? tree[0]?.id ?? "";

  const openEntry = (row: EntryRow) =>
    start(async () => {
      const r = await getEntry(row.id);
      if (!r.ok) return void setMessage({ ok: false, text: r.error });
      setMessage(null);
      setEditor({ id: row.id, form: toInput(r.entry), full: r.entry, versions: r.versions, saved: JSON.stringify(toInput(r.entry)) });
    });
  const reopen = (id: string) =>
    start(async () => {
      const r = await getEntry(id);
      if (r.ok) setEditor({ id, form: toInput(r.entry), full: r.entry, versions: r.versions, saved: JSON.stringify(toInput(r.entry)) });
    });
  const dirty = !!editor && (editor.id === "new" ? JSON.stringify(editor.form) !== JSON.stringify(blank(editor.form.sectionId, editor.form.type)) : JSON.stringify(editor.form) !== editor.saved);
  const leave = () => !dirty || window.confirm("Leave without saving your changes?");

  // ================================================================ the editor
  if (editor) {
    const f = editor.form;
    const full = editor.full;
    const set = (patch: Partial<PlatformInput>) => setEditor((e) => (e ? { ...e, form: { ...e.form, ...patch } } : e));
    const en = f.langMode !== "ar", ar = f.langMode !== "en";
    const save = () =>
      start(async () => {
        const r = await saveEntryV2(editor.id === "new" ? null : editor.id, f);
        if (!r.ok) return void setMessage({ ok: false, text: r.error });
        setMessage({ ok: true, text: "Saved." });
        await refresh();
        const again = await getEntry(r.id);
        if (again.ok) setEditor({ id: r.id, form: toInput(again.entry), full: again.entry, versions: again.versions, saved: JSON.stringify(toInput(again.entry)) });
      });
    return (
      <section aria-label="Edit entry" className={`${CARD} p-5`}>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => { if (leave()) { setEditor(null); setMessage(null); } }} className={SOFT}><ArrowLeft size={14} /> Back to the list</button>
          <h2 className="mr-auto text-base font-bold text-[#10163a]">{editor.id === "new" ? "New entry" : "Edit entry"}</h2>
          {full && <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_STYLE[full.status]}`}>{STATUS_LABEL[full.status]}</span>}
          {full && <span className="text-xs text-[#6b7399]">Quality {full.score}%</span>}
        </div>
        {message && <p role={message.ok ? "status" : "alert"} className={`mt-3 rounded-2xl px-4 py-3 text-sm ${message.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{message.text}</p>}

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <label><span className={LABEL}>Kind</span>
            <select className={FIELD} value={f.type} onChange={(ev) => set({ type: ev.target.value })}>{data.types.map((t) => <option key={t.key} value={t.key}>{t.labelEn}</option>)}</select></label>
          <label><span className={LABEL}>Section</span>
            <select className={FIELD} value={f.sectionId} onChange={(ev) => set({ sectionId: ev.target.value })}>{tree.map((s) => <option key={s.id} value={s.id}>{"— ".repeat(s.depth)}{s.titleEn}</option>)}</select></label>
          <label><span className={LABEL}>Language</span>
            <select className={FIELD} value={f.langMode} onChange={(ev) => set({ langMode: ev.target.value })}>{LANG_MODES.map((m) => <option key={m} value={m}>{m === "both" ? "English and Arabic" : m === "en" ? "English only" : "Arabic only"}</option>)}</select></label>
          <label><span className={LABEL}>Status</span>
            <select className={FIELD} value={f.status} onChange={(ev) => set({ status: ev.target.value })}>{STATUSES.map((s) => <option key={s} value={s} disabled={(s === "PUBLISHED" || s === "ARCHIVED") && !canPublish}>{STATUS_LABEL[s]}</option>)}</select></label>
          <label><span className={LABEL}>Who may see it</span>
            <select className={FIELD} value={f.visibility} onChange={(ev) => set({ visibility: ev.target.value })}>{VISIBILITIES.map((v) => <option key={v} value={v}>{VISIBILITY_LABEL[v]}</option>)}</select>
            <span className="mt-1 block text-xs text-[#6b7399]">{VISIBILITY_HINT[f.visibility as Visibility]}</span></label>
          <label><span className={LABEL}>Review by</span>
            <input type="date" className={FIELD} value={f.reviewDueAt ?? ""} onChange={(ev) => set({ reviewDueAt: ev.target.value || null })} /></label>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {en && <label><span className={LABEL}>Title (English)</span><input className={FIELD} value={f.titleEn} maxLength={300} onChange={(ev) => set({ titleEn: ev.target.value })} /></label>}
          {ar && <label><span className={LABEL}>العنوان (Arabic)</span><input dir="rtl" className={FIELD} value={f.titleAr} maxLength={300} onChange={(ev) => set({ titleAr: ev.target.value })} /></label>}
          {en && <div><span className={LABEL}>Text (English)</span><RichTextEditor value={f.contentEn || f.bodyEn} onChange={(v) => set({ contentEn: v })} dir="ltr" placeholder="Write the entry…" /></div>}
          {ar && <div><span className={LABEL}>النص (Arabic)</span><RichTextEditor value={f.contentAr || f.bodyAr} onChange={(v) => set({ contentAr: v })} dir="rtl" placeholder="اكتب المحتوى…" /></div>}
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <label><span className={LABEL}>Source page</span><input className={FIELD} value={f.sourceUrl} placeholder="https://… or /page" onChange={(ev) => set({ sourceUrl: ev.target.value })} /></label>
          <label><span className={LABEL}>Page address</span>
            <input className={FIELD} value={f.slug} placeholder={slugify(f.titleEn || f.titleAr) || "made from the title"} onChange={(ev) => set({ slug: ev.target.value.toLowerCase() })} /></label>
          <label><span className={LABEL}>Tags (comma-separated)</span><input className={FIELD} value={f.tags.join(", ")} onChange={(ev) => set({ tags: ev.target.value.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean) })} /></label>
          <label><span className={LABEL}>Topics (comma-separated)</span><input className={FIELD} value={f.topics.join(", ")} onChange={(ev) => set({ topics: ev.target.value.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean) })} /></label>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Chooser label="Services this is about" value={f.serviceSlugs} options={picks.services.map((s) => ({ id: s.slug, label: s.nameEn }))} onChange={(v) => set({ serviceSlugs: v })} />
          <Chooser label="Places (Location Manager)" value={f.placeIds} options={picks.places.map((p) => ({ id: p.id, label: `${p.nameEn} · ${p.emirate}` }))} onChange={(v) => set({ placeIds: v })} />
          <Related value={f.relatedIds} exceptId={editor.id === "new" ? undefined : editor.id} onChange={(v) => set({ relatedIds: v })} />
          <label><span className={LABEL}>Private note</span><textarea rows={3} className={FIELD} value={f.note} onChange={(ev) => set({ note: ev.target.value })} placeholder="Why it is held back, what to check. Never shown." /></label>
        </div>

        <Attachments value={f.attachments} onChange={(v) => set({ attachments: v })} />

        <label className="mt-4 flex items-center gap-2 text-sm text-[#10163a]"><input type="checkbox" checked={f.schemaOn} onChange={(ev) => set({ schemaOn: ev.target.checked })} /> Include it in the structured data of the page (search engines)</label>

        {full && (
          <div className="mt-5 rounded-2xl bg-slate-50 p-4 text-sm text-[#10163a]">
            <p><strong>Check:</strong> {full.verifiedAt ? `${STATE_LABEL[full.state]} · ${day(full.verifiedAt)}${full.verifiedByName ? ` by ${full.verifiedByName}` : ""}` : STATE_LABEL[full.state]}. {full.missing.length ? <span className="text-amber-700">Missing: {full.missing.join(", ")}.</span> : null}</p>
            {dirty && <p className="mt-1 text-xs text-amber-700">Save first, then mark it as checked: the check belongs to the saved text.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {canPublish && !full.verifiedAt && <button type="button" disabled={pending || dirty} onClick={() => run(() => setEntryChecked(full.id, true, full.updatedAt), "Marked as checked.", () => reopen(full.id))} className={SOFT}><Check size={14} /> I checked this text</button>}
              {canPublish && full.verifiedAt && <button type="button" disabled={pending} onClick={() => run(() => setEntryChecked(full.id, false, full.updatedAt), "The check was removed.", () => reopen(full.id))} className={SOFT}>Remove the check</button>}
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button type="button" disabled={pending} onClick={save} className={PRIMARY}>{pending ? "Saving…" : "Save"}</button>
          {full && <button type="button" disabled={pending} onClick={() => { if (leave()) run(() => duplicateEntry(full.id), "Duplicated as a draft.", () => setEditor(null)); }} className={SOFT}><Copy size={14} /> Duplicate</button>}
          {full && <button type="button" disabled={pending} onClick={() => { if (window.confirm("Delete this entry for good? Its versions go with it.")) run(() => deleteEntries([full.id]), "Deleted.", () => setEditor(null)); }} className={`${SOFT} text-red-600`}><Trash2 size={14} /> Delete</button>}
        </div>

        {editor.versions.length > 0 && <Versions versions={editor.versions} onRestore={(id) => { if (window.confirm("Bring this version back as a draft? It will need to be checked again.")) run(() => restoreVersion(id), "Restored as a draft.", () => reopen(editor.id as string)); }} />}
      </section>
    );
  }

  // ================================================================ the list
  const rows = data.entries;
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ids = [...selected];

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
      {/* ---------- the tree of sections ---------- */}
      <nav aria-label="Sections" className="flex flex-col gap-1.5">
        <h2 className="px-1 text-sm font-bold text-[#10163a]">Sections</h2>
        <button type="button" onClick={() => apply({ sectionId: undefined })} aria-current={!filter.sectionId || undefined} className={`rounded-2xl bg-white px-3 py-2.5 text-left text-sm font-semibold shadow-sm ${!filter.sectionId ? "ring-2 ring-[#4a7dff]" : ""}`}>All entries <span className="font-normal text-[#6b7399]">· {data.sections.reduce((n, s) => n + s.entryCount, 0)}</span></button>
        {tree.map((s) => {
          const siblings = data.sections.filter((x) => x.parentId === s.parentId).sort((a, b) => a.sortOrder - b.sortOrder);
          const at = siblings.findIndex((x) => x.id === s.id);
          const current = filter.sectionId === s.id;
          return (
            <div key={s.id} style={{ marginInlineStart: s.depth * 14 }} className={`flex items-center gap-1.5 rounded-2xl bg-white py-2 pl-2 pr-2 shadow-sm ${current ? "ring-2 ring-[#4a7dff]" : ""}`}>
              <span className="flex flex-col">
                <button type="button" aria-label={`Move ${s.titleEn} up`} disabled={at <= 0 || pending} onClick={() => run(() => moveSectionV2(s.id, -1), "Moved.")} className="text-slate-400 hover:text-[#10163a] disabled:opacity-30"><ArrowUp size={13} /></button>
                <button type="button" aria-label={`Move ${s.titleEn} down`} disabled={at >= siblings.length - 1 || pending} onClick={() => run(() => moveSectionV2(s.id, 1), "Moved.")} className="text-slate-400 hover:text-[#10163a] disabled:opacity-30"><ArrowDown size={13} /></button>
              </span>
              <button type="button" aria-current={current || undefined} onClick={() => apply({ sectionId: s.id })} className="min-w-0 flex-1 text-left">
                <span className="block truncate text-sm font-semibold text-[#10163a]">{s.titleEn}</span>
                <span className="block text-[11px] text-[#6b7399]">{s.entryCount} {s.entryCount === 1 ? "entry" : "entries"}{s.auto ? " · auto" : ""}{s.visible ? "" : " · hidden"}</span>
              </button>
              <button type="button" aria-label={`${s.visible ? "Hide" : "Show"} ${s.titleEn}`} disabled={!canPublish || pending} onClick={() => run(() => setSectionVisible(s.id, !s.visible).then((r) => (r.ok ? { ok: true as const } : { ok: false as const, error: r.error ?? "Failed" })), s.visible ? "Section hidden." : "Section shown.")} className="text-slate-400 hover:text-[#10163a] disabled:opacity-30">{s.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
              <button type="button" aria-label={`Rename ${s.titleEn}`} onClick={() => setNaming({ id: s.id, en: s.titleEn, ar: s.titleAr, parentId: s.parentId })} className="text-slate-400 hover:text-[#10163a]"><Pencil size={14} /></button>
            </div>
          );
        })}
        <button type="button" onClick={() => setNaming({ id: null, en: "", ar: "", parentId: filter.sectionId ?? null })} className="flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-indigo-200 py-2.5 text-sm font-bold text-[#10163a]"><FolderPlus size={15} /> Add a section</button>
        {naming && (
          <form className={`${CARD} flex flex-col gap-2 p-3`} onSubmit={(ev) => { ev.preventDefault(); run(() => saveSectionV2(naming.id, { titleEn: naming.en, titleAr: naming.ar, parentId: naming.parentId }), "Section saved.", () => setNaming(null)); }}>
            <input autoFocus aria-label="Section name in English" placeholder="Name in English" value={naming.en} onChange={(ev) => setNaming({ ...naming, en: ev.target.value })} className={FIELD} />
            <input dir="rtl" aria-label="Section name in Arabic" placeholder="الاسم بالعربي" value={naming.ar} onChange={(ev) => setNaming({ ...naming, ar: ev.target.value })} className={FIELD} />
            <label className="text-xs font-bold text-[#6b7399]">Sits inside
              <select className={`${FIELD} mt-1`} value={naming.parentId ?? ""} onChange={(ev) => setNaming({ ...naming, parentId: ev.target.value || null })}><option value="">— nothing (top level)</option>{tree.filter((s) => s.id !== naming.id).map((s) => <option key={s.id} value={s.id}>{"— ".repeat(s.depth)}{s.titleEn}</option>)}</select></label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={pending} className={PRIMARY}>Save</button>
              <button type="button" onClick={() => setNaming(null)} className={SOFT}>Cancel</button>
              {naming.id && <button type="button" disabled={pending} onClick={() => { if (window.confirm("Delete this section? It must be empty.")) run(() => deleteSectionV2(naming.id!), "Section deleted.", () => { setNaming(null); if (filter.sectionId === naming.id) apply({ sectionId: undefined }); }); }} className={`${SOFT} text-red-600`}>Delete</button>}
            </div>
          </form>
        )}
      </nav>

      {/* ---------- the entries ---------- */}
      <section aria-label="Entries" className="flex min-w-0 flex-col gap-3">
        <div className={`${CARD} flex flex-wrap items-center gap-2 p-3`}>
          <label className="relative min-w-[12rem] flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
            <input aria-label="Search all entries" placeholder="Search titles, text, tags, addresses…" value={q} onChange={(ev) => setQ(ev.target.value)} className={`${FIELD} pl-9`} />
          </label>
          <select aria-label="Kind" className={SMALL} value={filter.type ?? ""} onChange={(ev) => apply({ type: ev.target.value || undefined })}><option value="">All kinds</option>{data.types.map((t) => <option key={t.key} value={t.key}>{t.labelEn}</option>)}</select>
          <select aria-label="Status" className={SMALL} value={filter.status ?? ""} onChange={(ev) => apply({ status: ev.target.value || undefined })}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]} ({data.counts[s]})</option>)}</select>
          <select aria-label="Visibility" className={SMALL} value={filter.visibility ?? ""} onChange={(ev) => apply({ visibility: ev.target.value || undefined })}><option value="">All visibility</option>{VISIBILITIES.map((v) => <option key={v} value={v}>{VISIBILITY_LABEL[v]}</option>)}</select>
          <select aria-label="Language" className={SMALL} value={filter.language ?? ""} onChange={(ev) => apply({ language: ev.target.value || undefined })}><option value="">Any language</option><option value="en">English</option><option value="ar">Arabic</option></select>
          <select aria-label="Needs attention" className={SMALL} value={filter.needs ?? ""} onChange={(ev) => apply({ needs: ev.target.value || undefined })}><option value="">Everything</option><option value="unchecked">Not checked ({data.counts.unchecked})</option><option value="review">Review overdue ({data.counts.overdue})</option></select>
          <select aria-label="Tag" className={SMALL} value={filter.tag ?? ""} onChange={(ev) => apply({ tag: ev.target.value || undefined })}><option value="">Any tag</option>{data.tags.map((t) => <option key={t} value={t}>{t}</option>)}</select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setEditor({ id: "new", form: blank(addSectionId), full: null, versions: [], saved: "" })} disabled={!addSectionId} className={PRIMARY}><Plus size={16} /> New entry</button>
          {(["json", "csv"] as const).map((fmt) => (
            <button key={fmt} type="button" disabled={pending} className={SOFT} onClick={() => start(async () => { const r = await exportEntries(filter, fmt); if (!r.ok) return void setMessage({ ok: false, text: r.error }); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([r.json], { type: fmt === "csv" ? "text/csv;charset=utf-8" : "application/json" })); a.download = `knowledge-${new Date().toISOString().slice(0, 10)}.${r.extension}`; a.click(); URL.revokeObjectURL(a.href); setMessage({ ok: true, text: `Exported ${r.count} entries (everything the filters match).${fmt === "csv" ? " The CSV holds plain text only." : ""}` }); })}><Download size={14} /> Export {fmt.toUpperCase()}</button>
          ))}
          <button type="button" disabled={pending} className={SOFT} onClick={() => fileRef.current?.click()}><Upload size={14} /> Import</button>
          <input ref={fileRef} type="file" accept="application/json,.json,text/csv,.csv" className="hidden" onChange={(ev) => { const file = ev.target.files?.[0]; ev.target.value = ""; if (!file) return; start(async () => { const r = await importEntries(await file.text()); if (!r.ok) return void setMessage({ ok: false, text: r.error }); setMessage({ ok: r.errors.length === 0, text: `${r.created} entries added as unchecked drafts.${r.errors.length ? ` Not added: ${r.errors.join(" ")}` : ""}` }); await refresh(); }); }} />
          <button type="button" className={SOFT} onClick={() => setKinds(kinds ? null : { en: "", ar: "" })}>Kinds of entry</button>
          <span className="ml-auto text-xs text-[#6b7399]">{data.total} {data.total === 1 ? "entry" : "entries"}</span>
        </div>

        {kinds && (
          <div className={`${CARD} p-4`}>
            <p className="text-sm font-bold text-[#10163a]">Your own kinds of entry</p>
            <p className="mt-1 text-xs text-[#6b7399]">The built-in kinds are always there. Add one when your content needs another, for example “Safety notes”.</p>
            <ul className="mt-2 flex flex-wrap gap-2">{data.customTypes.map((t) => <li key={t.key} className="flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{t.labelEn} · <bdi dir="rtl">{t.labelAr}</bdi><button type="button" aria-label={`Delete the kind ${t.labelEn}`} onClick={() => run(() => deleteEntryType(t.key), "Kind removed.")} className="ml-1 text-slate-400 hover:text-red-600"><X size={12} /></button></li>)}{data.customTypes.length === 0 && <li className="text-xs text-[#6b7399]">None yet.</li>}</ul>
            <form className="mt-3 flex flex-wrap gap-2" onSubmit={(ev) => { ev.preventDefault(); run(() => saveEntryType(kinds.en, kinds.ar), "Kind added.", () => setKinds({ en: "", ar: "" })); }}>
              <input aria-label="Kind name in English" placeholder="Name in English" value={kinds.en} onChange={(ev) => setKinds({ ...kinds, en: ev.target.value })} className={`${FIELD} max-w-[14rem]`} />
              <input dir="rtl" aria-label="Kind name in Arabic" placeholder="الاسم بالعربي" value={kinds.ar} onChange={(ev) => setKinds({ ...kinds, ar: ev.target.value })} className={`${FIELD} max-w-[14rem]`} />
              <button type="submit" disabled={pending} className={PRIMARY}>Add</button>
            </form>
          </div>
        )}

        {message && <p role={message.ok ? "status" : "alert"} className={`rounded-2xl px-4 py-3 text-sm ${message.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{message.text}</p>}

        {ids.length > 0 && (
          <div className={`${CARD} flex flex-wrap items-center gap-2 p-3 text-xs`} role="region" aria-label="Bulk actions">
            <strong className="text-[#10163a]">{ids.length} selected</strong>
            <select aria-label="Set status" className={SMALL} defaultValue="" onChange={(ev) => { const v = ev.target.value; ev.target.value = ""; if (v && window.confirm(`Set ${ids.length} entries to “${STATUS_LABEL[v as Status]}”? Incomplete entries are skipped.`)) run(() => bulkUpdate(ids, { status: v }).then((r) => (r.ok ? (r.skipped.length ? { ok: false as const, error: `${r.changed} changed. Skipped: ${r.skipped.slice(0, 5).join(" ")}` } : { ok: true as const }) : r)), `Status changed.`); }}><option value="">Set status…</option>{STATUSES.map((s) => <option key={s} value={s} disabled={(s === "PUBLISHED" || s === "ARCHIVED") && !canPublish}>{STATUS_LABEL[s]}</option>)}</select>
            <select aria-label="Set visibility" className={SMALL} defaultValue="" disabled={!canPublish} onChange={(ev) => { const v = ev.target.value; ev.target.value = ""; if (v) run(() => bulkUpdate(ids, { visibility: v }), "Visibility changed."); }}><option value="">Set visibility…</option>{VISIBILITIES.map((v) => <option key={v} value={v}>{VISIBILITY_LABEL[v]}</option>)}</select>
            <select aria-label="Move to section" className={SMALL} defaultValue="" onChange={(ev) => { const v = ev.target.value; ev.target.value = ""; if (v) run(() => bulkUpdate(ids, { sectionId: v }), "Moved."); }}><option value="">Move to…</option>{tree.map((s) => <option key={s.id} value={s.id}>{"— ".repeat(s.depth)}{s.titleEn}</option>)}</select>
            <button type="button" className={SMALL} onClick={() => { const t = window.prompt("Tag to add to the selected entries:"); if (t?.trim()) run(() => bulkUpdate(ids, { addTags: [t] }), "Tag added."); }}>Add tag</button>
            <button type="button" className={`${SMALL} text-red-600`} onClick={() => { if (window.confirm(`Delete ${ids.length} entries for good?`)) run(() => deleteEntries(ids), "Deleted."); }}>Delete</button>
            <button type="button" className={SMALL} onClick={() => setSelected(new Set())}>Clear</button>
          </div>
        )}

        <div className={`${CARD} overflow-x-auto`}>
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-[#6b7399]"><tr>
              <th className="w-10 p-3"><input type="checkbox" aria-label="Select this page" checked={allOnPage} onChange={() => setSelected(allOnPage ? new Set() : new Set(rows.map((r) => r.id)))} /></th>
              <th className="p-3">Entry</th><th className="p-3">Kind</th><th className="p-3">Status</th><th className="p-3">Who</th><th className="p-3">Lang</th><th className="p-3">Quality</th><th className="p-3">Check</th><th className="p-3">Updated</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 align-top hover:bg-slate-50/60">
                  <td className="p-3"><input type="checkbox" aria-label={`Select ${r.titleEn}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
                  <td className="p-3"><button type="button" onClick={() => openEntry(r)} className="text-left font-semibold text-[#10163a] hover:text-[#2a50c8]">{r.titleEn || r.titleAr}</button>
                    <div className="mt-0.5 text-xs text-[#6b7399]">{r.sectionTitle}{r.tags.length ? ` · ${r.tags.slice(0, 3).join(", ")}` : ""}</div></td>
                  <td className="p-3 text-xs">{typeLabel(r.type, data.customTypes)}</td>
                  <td className="p-3"><span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span></td>
                  <td className="p-3"><span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${VIS_STYLE[r.visibility]}`}>{VISIBILITY_LABEL[r.visibility]}</span></td>
                  <td className="p-3 text-xs">{r.langMode === "both" ? "EN · AR" : r.langMode.toUpperCase()}</td>
                  <td className="p-3" title={r.missing.length ? `Missing: ${r.missing.join(", ")}` : "Complete"}><span className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-slate-200 align-middle"><span className={`block h-full ${r.score >= 80 ? "bg-emerald-500" : r.score >= 50 ? "bg-amber-400" : "bg-rose-400"}`} style={{ width: `${r.score}%` }} /></span> <span className="text-xs text-[#6b7399]">{r.score}%</span></td>
                  <td className="p-3 text-xs">{STATE_LABEL[r.state]}{r.review === "overdue" && <span className="ml-1 inline-flex items-center gap-0.5 text-rose-600"><AlertTriangle size={11} /> review due</span>}</td>
                  <td className="p-3 text-xs text-[#6b7399]">{day(r.updatedAt)}{r.updatedByName ? <div>{r.updatedByName}</div> : null}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={9} className="p-8 text-center text-sm text-[#6b7399]">{pending ? "Loading…" : "No entries match."}</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[#6b7399]">
          <button type="button" aria-label="Previous page" disabled={data.page <= 1 || pending} onClick={() => apply({ page: data.page - 1 })} className={SOFT}><ChevronLeft size={14} /></button>
          <span>Page {data.page} of {data.pages}</span>
          <button type="button" aria-label="Next page" disabled={data.page >= data.pages || pending} onClick={() => apply({ page: data.page + 1 })} className={SOFT}><ChevronRight size={14} /></button>
          <label className="ml-auto flex items-center gap-2">Per page <select className={SMALL} value={data.pageSize} onChange={(ev) => apply({ pageSize: Number(ev.target.value) })}>{PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        </div>
      </section>
    </div>
  );
  void sectionName;
}

// A list of linked items (services, places): the chosen ones as chips, and a menu to add another.
function Chooser({ label, value, options, onChange }: { label: string; value: string[]; options: { id: string; label: string }[]; onChange: (v: string[]) => void }) {
  const name = (id: string) => options.find((o) => o.id === id)?.label ?? id;
  return (
    <div>
      <span className={LABEL}>{label}</span>
      <div className="flex flex-wrap gap-1.5">{value.map((id) => <span key={id} className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold">{name(id)}<button type="button" aria-label={`Remove ${name(id)}`} onClick={() => onChange(value.filter((x) => x !== id))} className="text-slate-400 hover:text-red-600"><X size={12} /></button></span>)}</div>
      <select aria-label={`Add to ${label}`} className={`${SMALL} mt-2`} value="" onChange={(ev) => { if (ev.target.value) onChange([...value, ev.target.value]); }}><option value="">Add…</option>{options.filter((o) => !value.includes(o.id)).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
    </div>
  );
}

// Related entries: type to search the whole knowledge base, pick to link.
function Related({ value, exceptId, onChange }: { value: string[]; exceptId?: string; onChange: (v: string[]) => void }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ id: string; titleEn: string; sectionTitle: string }[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    const wanted = text.trim();
    // An empty box finds nothing; otherwise wait a moment after the last key, then ask.
    const t = setTimeout(() => void (wanted ? findEntries(wanted, exceptId) : Promise.resolve([])).then(setFound), wanted ? 250 : 0);
    return () => clearTimeout(t);
  }, [text, exceptId]);
  return (
    <div>
      <span className={LABEL}>Related entries</span>
      <div className="flex flex-wrap gap-1.5">{value.map((id) => <span key={id} className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold">{names[id] ?? "Linked entry"}<button type="button" aria-label="Remove the link" onClick={() => onChange(value.filter((x) => x !== id))} className="text-slate-400 hover:text-red-600"><X size={12} /></button></span>)}</div>
      <input aria-label="Search for an entry to link" placeholder="Search for an entry to link…" value={text} onChange={(ev) => setText(ev.target.value)} className={`${FIELD} mt-2`} />
      {found.length > 0 && <ul className="mt-1 max-h-44 overflow-auto rounded-2xl border border-slate-200 bg-white text-sm">{found.filter((f) => !value.includes(f.id)).map((f) => <li key={f.id}><button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-50" onClick={() => { setNames((n) => ({ ...n, [f.id]: f.titleEn })); onChange([...value, f.id]); setText(""); setFound([]); }}>{f.titleEn} <span className="text-xs text-[#6b7399]">· {f.sectionTitle}</span></button></li>)}</ul>}
    </div>
  );
}

function Versions({ versions, onRestore }: { versions: { id: string; createdAt: string; changedByName: string; note: string }[]; onRestore: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  return (
    <details className="mt-5 rounded-2xl bg-slate-50 p-4">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-bold text-[#10163a]"><History size={14} /> Version history ({versions.length})</summary>
      <ul className="mt-3 flex flex-col gap-2">
        {versions.map((v) => (
          <li key={v.id} className="rounded-xl bg-white p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-[#10163a]">{day(v.createdAt)}</span><span className="text-[#6b7399]">{v.changedByName || "—"}</span><span className="text-[#6b7399]">{v.note}</span>
              <button type="button" className="ml-auto font-bold text-[#2a50c8]" onClick={async () => { if (open === v.id) { setOpen(null); return; } const r = await getVersion(v.id); if (r.ok) { setOpen(v.id); setText(String(r.content.titleEn ?? "") + "\n\n" + String(r.content.bodyEn ?? "") + (r.content.bodyAr ? "\n\n" + String(r.content.bodyAr) : "")); } }}>{open === v.id ? "Hide" : "Read"}</button>
              <button type="button" className="font-bold text-[#2a50c8]" onClick={() => onRestore(v.id)}>Restore</button></div>
            {open === v.id && <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-[11px] leading-5 text-[#10163a]">{text}</pre>}
          </li>
        ))}
      </ul>
    </details>
  );
}

// Files, videos and pictures that go with an entry: a name, an address and what it is. Shown on the public article.
function Attachments({ value, onChange }: { value: Attachment[]; onChange: (v: Attachment[]) => void }) {
  const [draft, setDraft] = useState<Attachment>({ url: "", name: "", kind: "file" });
  const problem = !draft.url.trim() ? null : !/^(https:\/\/\S+|\/(?!\/)\S*)$/.test(draft.url.trim()) ? "The address must start with https:// or /" : draft.kind === "video" && !videoEmbed(draft.url.trim()) ? "A video must be a YouTube or Vimeo link, or a direct .mp4 / .webm file." : null;
  return (
    <div className="mt-4 rounded-2xl bg-slate-50 p-4">
      <span className={LABEL}>Files, videos and pictures</span>
      <ul className="flex flex-col gap-1.5">
        {value.map((a, i) => (
          <li key={`${a.url}-${i}`} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs"><strong className="uppercase text-[#6b7399]">{a.kind}</strong><span className="min-w-0 flex-1 truncate">{a.name || a.url}</span>
            <button type="button" aria-label={`Remove ${a.name || a.url}`} onClick={() => onChange(value.filter((_, n) => n !== i))} className="text-slate-400 hover:text-red-600"><X size={13} /></button></li>
        ))}
        {value.length === 0 && <li className="text-xs text-[#6b7399]">None yet. Add a PDF, a YouTube or Vimeo video, or a picture.</li>}
      </ul>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <select aria-label="Kind of attachment" className={SMALL} value={draft.kind} onChange={(ev) => setDraft({ ...draft, kind: ev.target.value as Attachment["kind"] })}><option value="file">File (PDF …)</option><option value="video">Video</option><option value="image">Picture</option></select>
        <input aria-label="Attachment name" placeholder="Name shown to visitors" value={draft.name} onChange={(ev) => setDraft({ ...draft, name: ev.target.value })} className={`${FIELD} max-w-[14rem]`} />
        <input aria-label="Attachment address" placeholder="https://… or /…" value={draft.url} onChange={(ev) => setDraft({ ...draft, url: ev.target.value })} className={`${FIELD} min-w-[14rem] flex-1`} />
        <button type="button" disabled={!draft.url.trim() || !!problem} onClick={() => { onChange([...value, { ...draft, url: draft.url.trim(), name: draft.name.trim() }]); setDraft({ url: "", name: "", kind: draft.kind }); }} className={SOFT}><Plus size={14} /> Add</button>
      </div>
      {problem && <p role="alert" className="mt-2 text-xs text-red-600">{problem}</p>}
    </div>
  );
}
