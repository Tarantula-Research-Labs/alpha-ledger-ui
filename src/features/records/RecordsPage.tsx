"use client";

// Research records: free notes (findings, ideas, to-dos) tagged with experiments and their phases.
// Notes show as a grid grouped by phase; click one to read it formatted, then Edit to change it.
// Works with the server off; edits stay in this browser and sync to S3 when the server is on.
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { Button, PageHeader } from "@/core/ui";
import { RecordEditor } from "./RecordEditor";
import { RecordView } from "./RecordView";
import { mapOutline, recordText, taskProgress, useRecords, type RecordKind, type ResearchRecord, type SyncState } from "./records";
import r from "./records.module.css";

// The mind map editor (and the jsMind library) load only when a mind map is opened.
const MindMap = dynamic(() => import("./MindMap").then((m) => m.MindMap), { ssr: false, loading: () => <p className={r.empty}>Loading the mind map…</p> });

const STATUS: Record<SyncState, string> = {
  synced: "Synced to S3",
  pending: "Saved in this browser · syncing soon",
  syncing: "Syncing…",
  offline: "Server offline · saved in this browser, syncs when it's back",
  error: "Saved in this browser · sync failed",
};

/** A tag is "experiment" or "experiment:phase-folder". */
type Phase = { folder: string; label: string };
const splitTag = (t: string) => {
  const [exp, phase] = t.split(":");
  return { exp, phase: phase ?? "" };
};
const WHOLE = "__whole";
const UNTAGGED = "__untagged";

/** A mind map's card body in the grid: its centre and first branches as a short outline. */
function MapOutline({ content }: { content: Record<string, unknown> }) {
  const { root, branches, count } = mapOutline(content);
  return (
    <div className={`${r.prose} ${r.readOnly} ${r.cardBody}`}>
      <p>
        <b>{root || "Central idea"}</b>
        {count > 1 && <span className={r.itemMeta}> · {count} nodes</span>}
      </p>
      <ul>
        {branches.slice(0, 8).map((b, i) => (
          <li key={i}>{b || "…"}</li>
        ))}
      </ul>
    </div>
  );
}

const KIND_LABEL: Record<RecordKind, string> = { note: "", plan: "Plan · ", mindmap: "Mind map · " };

/** "6 of 10 done" with a thin bar; nothing for a plan with no checkboxes yet. */
function PlanProgress({ content }: { content: Record<string, unknown> }) {
  const { done, total } = taskProgress(content);
  if (!total) return null;
  return (
    <span className={r.progress} title={`${done} of ${total} done`}>
      <span className={r.progressBar}>
        <i style={{ width: `${Math.round((done / total) * 100)}%` }} />
      </span>
      {done} of {total} done
    </span>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function RecordsPage({ phases }: { phases: Phase[] }) {
  const { records, revs, state, error, storeOk, tagNames, create, update, sync } = useRecords();
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const [fExp, setFExp] = useState("");
  const [fPhase, setFPhase] = useState("");
  const [fKind, setFKind] = useState<RecordKind | "">("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newExp, setNewExp] = useState("");
  const [newPhase, setNewPhase] = useState("");

  const phaseLabel = (folder: string) => phases.find((p) => p.folder === folder)?.label ?? folder;
  const tagLabel = (t: string) => {
    const { exp, phase } = splitTag(t);
    return phase ? `${exp} · ${phaseLabel(phase)}` : exp;
  };
  const allExps = useMemo(() => [...new Set([...tagNames, ...records.flatMap((x) => x.experiments.map((t) => splitTag(t).exp))])].sort(), [tagNames, records]);

  // Grid: one group per phase; a note tagged with several phases shows in each. Filters narrow it down.
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, ResearchRecord[]>();
    const add = (key: string, rec: ResearchRecord) => map.set(key, [...(map.get(key) ?? []), rec]);
    for (const rec of records) {
      if (q && !`${rec.title} ${recordText(rec)}`.toLowerCase().includes(q)) continue;
      if (fKind && rec.kind !== fKind) continue;
      const tags = rec.experiments.map(splitTag).filter((t) => (!fExp || t.exp === fExp) && (!fPhase || t.phase === fPhase));
      if (!rec.experiments.length) {
        if (!fExp && !fPhase) add(UNTAGGED, rec);
        continue;
      }
      const keys = new Set(tags.map((t) => t.phase || WHOLE));
      keys.forEach((k) => add(k, rec));
    }
    const order = [...phases.map((p) => p.folder), WHOLE, UNTAGGED, ...[...map.keys()].filter((k) => k !== WHOLE && k !== UNTAGGED && !phases.some((p) => p.folder === k))];
    return order
      .filter((k) => map.has(k))
      .map((k) => ({ key: k, label: k === WHOLE ? "Whole experiment" : k === UNTAGGED ? "Untagged" : phaseLabel(k), items: map.get(k)! }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records, query, fExp, fPhase, fKind, phases]);

  const open = openId ? records.find((x) => x.id === openId) ?? null : null;
  const show = (id: string | null, edit = false) => {
    setOpenId(id);
    setEditing(edit);
    setConfirmDelete(false);
    setAdding(false);
  };

  const make = (kind: RecordKind) => show(create(fExp ? [fPhase ? `${fExp}:${fPhase}` : fExp] : [], kind), true);

  const tagChips = (rec: ResearchRecord, removable: boolean) =>
    rec.experiments.map((t) => (
      <span key={t} className={r.tag} aria-pressed="true">
        {tagLabel(t)}
        {removable && (
          <button type="button" className={r.tagX} aria-label={`Remove tag ${tagLabel(t)}`} onClick={() => update(rec.id, { experiments: rec.experiments.filter((e) => e !== t) })}>
            ×
          </button>
        )}
      </span>
    ));

  return (
    <>
      <PageHeader
        title="Research records"
        sub="Findings, ideas, plans, mind maps and to-dos, grouped by phase. Tags never change an experiment's files."
        actions={
          <span className={r.status} data-state={state} title={error ?? undefined}>
            <i />
            {STATUS[state]}
            {state === "error" && (
              <button type="button" className={r.linkBtn} onClick={() => void sync()}>
                Retry
              </button>
            )}
          </span>
        }
      />
      {!storeOk && <p className={r.warn}>This browser couldn&apos;t save locally (storage full or blocked). Edits are kept only while this page is open.</p>}
      <div className={r.layout}>
        <aside className={r.side}>
          <Button variant="primary" onClick={() => make("note")}>
            + New note
          </Button>
          <Button onClick={() => make("plan")}>+ New plan</Button>
          <Button onClick={() => make("mindmap")}>+ New mind map</Button>
          <input className={r.search} type="search" placeholder="Search records" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search records" />
          <select className={r.search} value={fExp} onChange={(e) => setFExp(e.target.value)} aria-label="Filter by experiment">
            <option value="">All experiments</option>
            {allExps.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select className={r.search} value={fPhase} onChange={(e) => setFPhase(e.target.value)} aria-label="Filter by phase">
            <option value="">All phases</option>
            {phases.map((p) => (
              <option key={p.folder} value={p.folder}>
                {p.label}
              </option>
            ))}
          </select>
          <select className={r.search} value={fKind} onChange={(e) => setFKind(e.target.value as RecordKind | "")} aria-label="Filter by kind">
            <option value="">All kinds</option>
            <option value="note">Notes</option>
            <option value="plan">Plans</option>
            <option value="mindmap">Mind maps</option>
          </select>
          {open && (
            <button type="button" className={r.backBtn} onClick={() => show(null)}>
              ‹ All records
            </button>
          )}
        </aside>

        <section className={r.main}>
          {!open ? (
            /* ---------- Grid ---------- */
            groups.length ? (
              groups.map((g) => (
                <div key={g.key} className={r.group}>
                  <h2 className={r.groupTitle}>
                    {g.label} <span>{g.items.length}</span>
                  </h2>
                  <div className={r.grid}>
                    {g.items.map((rec) => (
                      <button key={`${g.key}-${rec.id}`} type="button" className={r.card} onClick={() => show(rec.id)}>
                        <b className={r.cardTitle}>{rec.title || "Untitled"}</b>
                        <span className={r.cardTags}>{KIND_LABEL[rec.kind]}{rec.experiments.map((t) => splitTag(t).exp).filter((v, i, a) => a.indexOf(v) === i).join(", ") || "No tags"}</span>
                        {rec.kind === "mindmap" ? <MapOutline content={rec.content} /> : <RecordView content={rec.content} className={r.cardBody} />}
                        {rec.kind === "plan" && <PlanProgress content={rec.content} />}
                        <span className={r.itemMeta}>
                          {when(rec.updated_at)}
                          {!rec.synced && <em> · not synced</em>}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            ) : (
              <div className={r.empty}>{records.length ? "No records match." : "No records yet. Create one to start writing; it works with the server off."}</div>
            )
          ) : (
            /* ---------- Read or edit one record ---------- */
            <>
              <div className={r.headRow}>
                {editing ? (
                  <input className={r.title} value={open.title} placeholder="Untitled" onChange={(e) => update(open.id, { title: e.target.value })} aria-label="Title" />
                ) : (
                  <h2 className={r.title}>{open.title || "Untitled"}</h2>
                )}
                <Button variant={editing ? "primary" : "default"} onClick={() => setEditing(!editing)}>
                  {editing ? "Done" : "Edit"}
                </Button>
              </div>
              <div className={r.tags}>
                <span className={r.tagsLabel}>Tags:</span>
                {tagChips(open, editing)}
                {!open.experiments.length && !editing && <span className={r.itemMeta}>None</span>}
                {editing &&
                  (adding ? (
                    <span className={r.addTag}>
                      <select className={r.search} value={newExp} onChange={(e) => setNewExp(e.target.value)} aria-label="Experiment">
                        <option value="">Experiment…</option>
                        {allExps.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                      <select className={r.search} value={newPhase} onChange={(e) => setNewPhase(e.target.value)} aria-label="Phase">
                        <option value="">Whole experiment</option>
                        {phases.map((p) => (
                          <option key={p.folder} value={p.folder}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                      <Button
                        variant="primary"
                        disabled={!newExp}
                        onClick={() => {
                          const t = newPhase ? `${newExp}:${newPhase}` : newExp;
                          if (!open.experiments.includes(t)) update(open.id, { experiments: [...open.experiments, t] });
                          setAdding(false);
                          setNewPhase("");
                        }}
                      >
                        Add
                      </Button>
                      <Button variant="quiet" onClick={() => setAdding(false)}>
                        Cancel
                      </Button>
                    </span>
                  ) : (
                    <button type="button" className={r.tag} onClick={() => setAdding(true)} disabled={!allExps.length} title={allExps.length ? undefined : "Experiments appear here once the server has been on."}>
                      + Add tag
                    </button>
                  ))}
              </div>
              {open.kind === "plan" && <PlanProgress content={open.content} />}
              {open.kind === "mindmap" ? (
                <MindMap key={`${open.id}:${revs[open.id] ?? 0}:${editing}`} content={open.content} editing={editing} onChange={(map) => update(open.id, { content: map })} />
              ) : editing ? (
                <RecordEditor key={`${open.id}:${revs[open.id] ?? 0}`} content={open.content} onChange={(doc) => update(open.id, { content: doc })} />
              ) : (
                <RecordView content={open.content} />
              )}
              <div className={r.footer}>
                <span className={r.itemMeta}>
                  Created {when(open.created_at)} · edited {when(open.updated_at)}
                  {!open.synced && <em> · not synced</em>}
                </span>
                {confirmDelete ? (
                  <span className={r.confirm}>
                    Delete this record?
                    <Button
                      onClick={() => {
                        update(open.id, { deleted: true });
                        show(null);
                      }}
                    >
                      Delete
                    </Button>
                    <Button variant="quiet" onClick={() => setConfirmDelete(false)}>
                      Cancel
                    </Button>
                  </span>
                ) : (
                  <Button variant="quiet" onClick={() => setConfirmDelete(true)}>
                    Delete
                  </Button>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
