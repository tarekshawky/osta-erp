"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Copy, Link2, Plus, RefreshCw } from "lucide-react";
import { loadStartingContent, publishGeneratedLlms, setPublicPage, type KnowledgeResult } from "@/app/admin/website/knowledge/actions";
import type { KnowledgeCenterData } from "@/lib/knowledge/data";
import type { PlatformData } from "@/lib/knowledge/platformData";
import { KnowledgeBrowser } from "@/components/knowledge/KnowledgeBrowser";

type Picks = { services: { slug: string; nameEn: string }[]; places: { id: string; nameEn: string; emirate: string }[] };
import { AUTO_SOURCES, isAutoSource } from "@/lib/knowledge/knowledge";

const CARD = "rounded-3xl bg-white shadow-lg shadow-indigo-900/5";
const PRIMARY = "flex items-center gap-2 rounded-full bg-gradient-to-r from-[#4a7dff] to-[#2a50c8] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 disabled:opacity-50";
const SOFT = "flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#10163a] shadow-md shadow-indigo-900/10 disabled:opacity-50";
function Switch({ on, label, disabled, onClick }: { on: boolean; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick} className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-50 ${on ? "bg-[#3a63dd]" : "bg-slate-300"}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}

export function KnowledgeCenter({ data, platform, picks, canPublish }: { data: KnowledgeCenterData; platform: PlatformData; picks: Picks; canPublish: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [tab, setTab] = useState<"entries" | "preview">("entries");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const run = (action: () => Promise<KnowledgeResult>, success: string, after?: (r: KnowledgeResult) => void) => {
    setMessage(null);
    start(async () => {
      const r = await action().catch(() => ({ ok: false, error: "Could not reach the server. Try again." }) as KnowledgeResult);
      if (!r.ok) { setMessage({ ok: false, text: r.error ?? "Something went wrong." }); return; }
      setMessage({ ok: true, text: success });
      after?.(r);
      router.refresh();
    });
  };

  if (!data.sections.length) {
    return (
      <div className={`${CARD} mt-6 flex flex-col items-center gap-4 px-6 py-14 text-center`}>
        <h2 className="text-xl font-bold text-[#10163a]">Start with the prepared content</h2>
        <p className="max-w-xl text-sm text-[#6b7399]">It adds the sections and the entries from your knowledge base file and published policies. Nothing is public until you read an entry and mark it as checked.</p>
        <button type="button" disabled={pending} onClick={() => run(loadStartingContent, "Starting content added.")} className={PRIMARY}><Plus size={16} /> {pending ? "Adding…" : "Load starting content"}</button>
        {message && !message.ok && <p role="alert" className="text-sm text-red-600">{message.text}</p>}
      </div>
    );
  }

  const passed = data.checks.filter((c) => c.ok).length;
  const around = 2 * Math.PI * 52;

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {(["entries", "preview"] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className={`rounded-full px-5 py-2 text-xs font-bold shadow-sm shadow-indigo-900/5 ${tab === t ? "bg-[#10163a] text-white" : "bg-white text-[#10163a]"}`}>{t === "entries" ? "Entries" : "Preview"}</button>
        ))}
      </div>
      {message && <p role={message.ok ? "status" : "alert"} className={`mt-3 rounded-2xl px-4 py-3 text-sm ${message.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{message.text}</p>}

      {tab === "preview" ? (
        <div className="mt-4 flex flex-col gap-4">
          {([
            { kind: "llms" as const, title: "llms.txt from what is public now", text: data.llmsText, note: "A short guide: each public entry is a link to its own page, with the start of its text." },
            { kind: "llms-full" as const, title: "llms-full.txt: everything, in full", text: data.llmsFullText, note: "Every public entry in full, in English and Arabic, with its page and the date it was last checked. Entries marked AI only are at the end, under their own heading." },
          ]).map((f) => (
            <section key={f.kind} className={`${CARD} p-6`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#10163a]">{f.title}</h2>
                  <p className="mt-1 max-w-2xl text-sm text-[#6b7399]">{f.note} Only lines read from other screens and checked entries are in it: nothing internal, unchecked or unfinished. Paths that start with / point to {data.origin}.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => navigator.clipboard.writeText(f.text).then(() => setCopied(true)).catch(() => setMessage({ ok: false, text: "Copying was blocked. Select the text and copy it." }))} className={SOFT}><Copy size={14} /> {copied ? "Copied" : "Copy"}</button>
                  <button type="button" disabled={pending} onClick={() => { if (window.confirm(`Replace the ${f.kind}.txt on your website with this text? What is there now is overwritten, so copy it first if you want to keep it.`)) run(() => publishGeneratedLlms(f.kind), `${f.kind}.txt now holds this text and is published.`); }} className={SOFT}>Use as {f.kind}.txt</button>
                  <Link href="/admin/website/technical" className={SOFT}><Link2 size={14} /> Technical files</Link>
                </div>
              </div>
              {message && <p role={message.ok ? "status" : "alert"} className={`mt-3 rounded-2xl px-4 py-3 text-sm ${message.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{message.text}</p>}
              <pre dir="ltr" data-testid={`${f.kind}-preview`} className="mt-4 max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-2xl bg-[#10163a] p-5 text-xs leading-6 text-slate-100">{f.text}</pre>
            </section>
          ))}
        </div>
      ) : (
        <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
          <KnowledgeBrowser initial={platform} picks={picks} canPublish={canPublish} />

          {/* Readiness and what is synced */}
          <aside className="flex flex-col gap-4">
            <section aria-label="Public page" className={`${CARD} p-5`}>
              <div className="flex items-center gap-3">
                <h2 className="mr-auto text-sm font-bold text-[#10163a]">Public page</h2>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${data.page.enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{data.page.enabled ? "on" : "off"}</span>
                <Switch on={data.page.enabled} label="Show the public Knowledge Center page" disabled={!canPublish || pending}
                  onClick={() => {
                    if (!data.page.enabled && !window.confirm(`Open the public page? Visitors will see ${data.page.checked} checked ${data.page.checked === 1 ? "entry" : "entries"} and ${data.page.synced} lines read from other screens. It stays hidden from search engines until you allow indexing.`)) return;
                    run(() => setPublicPage(!data.page.enabled, false), data.page.enabled ? "The public page is off." : "The public page is open. Search engines are asked not to index it.");
                  }} />
              </div>
              <p className="mt-1 text-xs text-[#6b7399]">{data.page.checked} checked · {data.page.synced} synced. The page and /knowledge.json show only these.</p>
              <div className="mt-3 flex items-center gap-3 text-sm text-[#10163a]">
                <span className="mr-auto">Let Google and AI assistants index it</span>
                <Switch on={data.page.indexable} label="Let search engines and AI assistants index the page" disabled={!canPublish || pending || !data.page.enabled}
                  onClick={() => {
                    if (!data.page.indexable && !window.confirm("Allow indexing? Do this only when this website is the one you want Google and AI assistants to quote.")) return;
                    run(() => setPublicPage(true, !data.page.indexable), data.page.indexable ? "Indexing is not allowed." : "Indexing is allowed.");
                  }} />
              </div>
              {data.page.enabled && <a href={data.page.url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-[#2a50c8]"><Link2 size={13} /> Open the public page</a>}
            </section>
            <section aria-label="AI readiness" className={`${CARD} p-5`}>
              <div className="relative mx-auto h-32 w-32">
                <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90" aria-hidden>
                  <circle cx="64" cy="64" r="52" fill="none" stroke="#e9edfb" strokeWidth="14" />
                  {passed > 0 && <circle cx="64" cy="64" r="52" fill="none" stroke="#2fd06e" strokeWidth="14" strokeLinecap="round" strokeDasharray={`${(passed / data.checks.length) * around} ${around}`} />}
                </svg>
                <span className="absolute inset-0 flex items-center justify-center text-2xl font-bold text-[#10163a]">{passed}/{data.checks.length}</span>
              </div>
              <p className="mt-2 text-center text-sm font-bold text-[#10163a]">AI readiness</p>
              <ul className="mt-3 flex flex-col gap-3">
                {data.checks.map((c) => (
                  <li key={c.id} className="text-sm text-[#10163a]">
                    <div className="flex items-start gap-2">
                      {c.ok ? <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" aria-label="Passed" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" aria-label="Needs work" />}
                      <span className="min-w-0 flex-1">{c.label}</span>
                      {!c.ok && c.action && <Link href={c.action.href} className="shrink-0 rounded-full px-3 py-1 text-xs font-bold shadow-sm shadow-indigo-900/15">{c.action.label}</Link>}
                    </div>
                    {!c.ok && c.details.length > 0 && <ul className="ml-6 mt-1 flex flex-col gap-0.5 text-xs text-[#6b7399]">{c.details.map((d) => <li key={d}>{d}</li>)}</ul>}
                  </li>
                ))}
              </ul>
            </section>
            <section className={`${CARD} p-5`}>
              <h2 className="text-sm font-bold text-[#10163a]">Auto-sync</h2>
              <p className="text-xs text-[#6b7399]">Edit once, updates everywhere</p>
              <ul className="mt-3 flex flex-col gap-2.5">
                {data.sections.filter((s) => s.auto && isAutoSource(s.auto)).map((s) => (
                  <li key={s.id} className="flex items-center gap-2 text-sm text-[#10163a]">
                    <RefreshCw size={14} className="shrink-0 text-[#6b7399]" />
                    <Link href={AUTO_SOURCES[s.auto as keyof typeof AUTO_SOURCES].href} className="min-w-0 flex-1 hover:text-[#2a50c8]">{AUTO_SOURCES[s.auto as keyof typeof AUTO_SOURCES].label}</Link>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${s.visible ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{s.visible ? "on" : "off"}</span>
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
      )}
    </>
  );
}
