"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatDateTime } from "@/core/format";
import { Button, Dialog, EmptyState, PageHeader } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { readRemembered, writeRemembered } from "@/core/remember";
import { ServerGate } from "@/features/experiments/ServerGate";
import { AskPanel } from "./AskPanel";
import { Contents } from "./Contents";
import { FileTree } from "./FileTree";
import { useSavedChoice, useSavedFlag } from "./savedFlag";
import { UploadDialog } from "./UploadDialog";
import { WebPageDialog } from "./WebPageDialog";
import { Viewer } from "./Viewer";
import { addToCachedTree, errorText, foldersOf, removeUpload, STUDY_SECTIONS, syncStudy, UPLOADS_FOLDER, useStudyFiles, type OutlineItem, type Passage, type StudyFile, type StudySection, type SyncResult } from "./study";
import st from "./study.module.css";

const SIDE_TABS = ["files", "contents"] as const;
const plural = (n: number, word: string) => `${n} ${word}`;
const summary = (r: SyncResult) =>
  r.firstSync ? `${plural(r.total, "files")} found` : `${plural(r.new, "new")}, ${plural(r.updated, "updated")}, ${plural(r.removed, "removed")}`;

// One Study section: a folder tree on the left, the reader on the right. A section with a GitHub repo (MScFE, Machine Learning For
// Trading) also lists the repo's PDFs and notebooks (with Sync); every section takes uploads.
// On tablets and phones the tree is a panel that slides over the reader (the Files button).
// The Ask button opens the Ask panel: a third column on wide screens, over the reader on smaller ones.
export function StudyPage({ section: sectionId }: { section: StudySection }) {
  const section = STUDY_SECTIONS.find((x) => x.id === sectionId) ?? STUDY_SECTIONS[0];
  const router = useRouter();
  const params = useSearchParams();
  const selected = params.get("file");
  const { tree, loading, error, refresh, markOpened, addUploaded, dropUploaded } = useStudyFiles(section.id);

  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<{ text: string; failed: boolean } | null>(null);
  const [treeOpen, setTreeOpen] = useState(false); // narrow screens: the file list slid over the reader
  const [treeFolded, setTreeFolded] = useSavedFlag("study.treeFolded"); // desktop: the file list folded away
  const [full, setFull] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [webOpen, setWebOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [pages, setPages] = useState<number | null>(null); // pages of the open PDF, for the Ask panel
  const [page, setPage] = useState<number | null>(null); // the page showing in the open PDF
  const [outline, setOutline] = useState<OutlineItem[] | null>(null); // the open PDF's table of contents (null: none open, or still being read)
  const [jump, setJump] = useState<{ page: number; n: number } | null>(null); // a page the reader is asked to go to
  const [sideTab, setSideTab] = useSavedChoice("study.sideTab", SIDE_TABS); // the last tab chosen above the list, remembered on this browser
  const [wanted, setWanted] = useState<{ path: string; page: number; at: number } | null>(null); // a page of a file that is still opening
  const [passage, setPassage] = useState<Passage | null>(null); // text selected in the PDF, waiting to be asked about
  const [removing, setRemoving] = useState<StudyFile | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const lastUploaded = useRef<{ section: StudySection; path: string } | null>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => void (noteTimer.current && clearTimeout(noteTimer.current)), []);

  // A selected passage belongs to the file it was taken from.
  useEffect(() => setPassage(null), [selected]);
  useEffect(() => setJump(null), [selected]);

  // Coming back to Study: the file that was open comes back (the link in the left strip carries no ?file=). A file that is gone is not reopened.
  const fileKey = `study.file.${section.id}`;
  useEffect(() => writeRemembered("study.lastHref", section.href), [section.href]); // the Study icon in the strip opens this section next time
  useEffect(() => {
    if (selected || !tree) return;
    const last = readRemembered<string>(fileKey);
    if (last && tree.files.some((f) => f.path === last)) router.replace(`${section.href}?file=${encodeURIComponent(last)}`, { scroll: false });
  }, [selected, tree, fileKey, section.href, router]);
  useEffect(() => {
    if (selected && tree?.files.some((f) => f.path === selected)) writeRemembered(fileKey, selected);
  }, [selected, tree, fileKey]);

  // The Ask panel stays open or shut as it was, on screens wide enough to show it beside the reader (below that it covers the reader).
  const askReady = useRef(false);
  useEffect(() => {
    if (readRemembered<boolean>("study.askOpen") && window.matchMedia("(min-width: 1400px)").matches) setAskOpen(true);
    askReady.current = true;
  }, []);
  useEffect(() => {
    if (askReady.current && window.matchMedia("(min-width: 1400px)").matches) writeRemembered("study.askOpen", askOpen);
  }, [askOpen]);

  // Leaving the browser's own full screen (Esc, the phone's back gesture) also leaves ours.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Esc leaves a window-sized full screen (the browser's own full screen handles Esc itself). A menu or dialog that is open takes the Esc first.
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement && !document.querySelector('[role="menu"], [role="dialog"], dialog[open]')) setFull(false);
    };
    window.addEventListener("keydown", onKey, true); // captured, so it looks before the menu or dialog closes itself
    return () => window.removeEventListener("keydown", onKey, true);
  }, [full]);

  // Full screen: the reader area covers the page. On a touch device (phone, tablet) it also asks the browser for its own full screen,
  // which hides the address bar (iPhones and iPads don't allow that, so there the page's own covering is all you get). On a computer it
  // only fills the browser window, so the window can still be snapped or split beside another one.
  function toggleFull() {
    if (full) {
      setFull(false);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    } else {
      setFull(true);
      if (window.matchMedia("(pointer: coarse)").matches) void layoutRef.current?.requestFullscreen?.().catch(() => {});
    }
  }

  // Below 1100px the file list is a slide-over; above it is a column that can be folded away.
  const narrow = () => window.matchMedia("(max-width: 1100px)").matches;
  function showFiles() {
    if (narrow()) {
      setAskOpen(false);
      setTreeOpen(true);
    } else setTreeFolded(false);
  }
  function toggleFiles() {
    if (narrow()) {
      setAskOpen(false);
      setTreeOpen((o) => !o);
    } else setTreeFolded(!treeFolded);
  }

  // Go to a page of the open PDF. A panel that covers the reader (the file list on narrow screens, the Ask panel below 1400px) gets out of the way.
  const goToPage = useCallback((n: number) => {
    setJump({ page: n, n: Date.now() });
    if (window.matchMedia("(max-width: 1100px)").matches) setTreeOpen(false);
    if (window.matchMedia("(max-width: 1399px)").matches) setAskOpen(false);
  }, []);

  // An answer across files names a file and a page: open the file, and go to the page once the PDF has loaded (a reader that is
  // still being set up would miss the request). A path from the server is a repo path or an upload's path inside the section.
  function openCited(path: string, page: number | null) {
    const target = tree?.files.find((f) => f.path === path || f.uploadPath === path || f.path === `${UPLOADS_FOLDER}/${path}`);
    if (!target) return;
    if (window.matchMedia("(max-width: 1399px)").matches) setAskOpen(false);
    if (target.path === selected) {
      if (page && target.kind === "pdf") goToPage(page);
      return;
    }
    setPages(null);
    setWanted(page && target.kind === "pdf" ? { path: target.path, page, at: Date.now() } : null);
    select(target.path);
  }
  useEffect(() => {
    if (!wanted || wanted.path !== selected || pages === null) return;
    setWanted(null);
    if (Date.now() - wanted.at < 60_000) goToPage(wanted.page);
  }, [wanted, selected, pages, goToPage]);

  async function sync() {
    setSyncing(true);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    try {
      const r = await syncStudy(section.id);
      await refresh();
      setSyncNote({ text: summary(r), failed: false });
      noteTimer.current = setTimeout(() => setSyncNote(null), 10_000);
    } catch (e) {
      setSyncNote({ text: errorText(e, "The sync failed."), failed: true });
    } finally {
      setSyncing(false);
    }
  }

  const select = useCallback(
    (path: string) => {
      router.replace(`${section.href}?file=${encodeURIComponent(path)}`, { scroll: false });
      setTreeOpen(false);
    },
    [router, section.href],
  );

  // Closing the upload or the web page dialog opens the file that was saved last.
  function closeUpload() {
    setUploadOpen(false);
    setWebOpen(false);
    const last = lastUploaded.current;
    lastUploaded.current = null;
    if (!last) return;
    if (last.section === section.id) select(last.path);
    else router.push(`${STUDY_SECTIONS.find((x) => x.id === last.section)?.href ?? section.href}?file=${encodeURIComponent(last.path)}`); // saved into another section: go there
  }

  // A file was saved: into the open section it is added to the list here, into another one to that section's list.
  function saved(f: StudyFile, into: StudySection) {
    if (into === section.id) addUploaded(f);
    else addToCachedTree(into, f);
    lastUploaded.current = { section: into, path: f.path };
  }

  async function confirmRemove() {
    if (!removing?.uploadPath) return;
    setRemoveBusy(true);
    try {
      await removeUpload(section.id, removing.uploadPath);
      dropUploaded(removing.path);
      if (selected === removing.path) router.replace(section.href, { scroll: false });
      setRemoving(null);
    } catch (e) {
      setRemoveError(errorText(e, "Couldn't remove the file."));
    } finally {
      setRemoveBusy(false);
    }
  }

  const file = tree?.files.find((f) => f.path === selected) ?? null;
  // While a PDF is open (and its bookmarks have been read) the list has two tabs. The table of contents shows by default when the PDF has one.
  const showTabs = file?.kind === "pdf" && outline !== null;
  const tab = showTabs && (sideTab === "contents" || (sideTab === null && outline.length > 0)) ? "contents" : "files";
  const empty = tree !== null && tree.files.length === 0;
  const neverSynced = section.hasRepo && empty && tree.lastSyncedAt === null;
  // The folders already used by uploads, offered when you type a folder name.
  const uploadFolders = foldersOf((tree?.files ?? []).filter((f) => f.uploadPath !== null).map((f) => f.uploadPath ?? ""));

  const uploadButton = (
    <>
      <Button onClick={() => setUploadOpen(true)}>Upload</Button>
      <Button onClick={() => setWebOpen(true)}>Add web page</Button>
    </>
  );
  const actions = section.hasRepo ? (
    <div className={st.sync}>
      <span className={st.synced} data-failed={syncNote?.failed || undefined} role="status">
        {syncNote ? syncNote.text : tree?.lastSyncedAt ? `Synced ${formatDateTime(tree.lastSyncedAt)}` : "Not synced yet"}
      </span>
      <Button variant="primary" onClick={() => void sync()} disabled={syncing}>
        {syncing ? "Syncing…" : "Sync"}
      </Button>
      {uploadButton}
    </div>
  ) : (
    <div className={st.sync}>
      <span className={st.synced}>{tree ? `${tree.files.length} ${tree.files.length === 1 ? "file" : "files"}` : ""}</span>
      {uploadButton}
    </div>
  );

  return (
    <div className={st.page}>
      <PageHeader
        title={section.label}
        sub={section.hasRepo ? "Files from the section's GitHub repo (PDFs, notebooks, Markdown, CSV, Excel), and files you upload. Sync to pick up new material." : "Files you upload: PDFs, notebooks, images, text, CSV and Excel."}
        actions={actions}
      />
      <ServerGate>
        {loading ? (
          <GearSpinner label="Loading your course files…" />
        ) : error ? (
          <EmptyState title="The course files couldn't be loaded." action={<Button onClick={() => void refresh()}>Try again</Button>}>
            <p>{error}</p>
          </EmptyState>
        ) : neverSynced ? (
          <EmptyState title="Sync to load your course files" action={<Button variant="primary" onClick={() => void sync()} disabled={syncing}>{syncing ? "Syncing…" : "Sync now"}</Button>}>
            <p>The server reads your GitHub repo once and lists its PDFs, notebooks, Markdown, CSV and Excel files here. You can also upload your own files.</p>
          </EmptyState>
        ) : empty ? (
          <EmptyState title="No files yet" action={<Button variant="primary" onClick={() => setUploadOpen(true)}>Upload a file</Button>}>
            <p>Upload PDFs, notebooks, images, text, CSV or Excel files and read them here.</p>
          </EmptyState>
        ) : (
          <div ref={layoutRef} className={st.layout} data-full={full || undefined} data-ask={askOpen || undefined} data-tree-folded={treeFolded || undefined}>
            {(treeOpen || askOpen) && (
              <button
                type="button"
                className={st.scrim}
                aria-label="Close the panel"
                onClick={() => {
                  setTreeOpen(false);
                  setAskOpen(false);
                }}
              />
            )}
            <button type="button" className={st.treeRail} onClick={() => setTreeFolded(false)} aria-label="Show the file list" title="Show the file list">
              ›
            </button>
            <aside className={st.treePane} data-open={treeOpen || undefined} aria-label="Course files">
              {showTabs && (
                <div className={st.tabs} role="tablist" aria-label="Side panel">
                  <button type="button" role="tab" className={st.tab} aria-selected={tab === "files"} onClick={() => setSideTab("files")}>
                    Files
                  </button>
                  <button type="button" role="tab" className={st.tab} aria-selected={tab === "contents"} onClick={() => setSideTab("contents")}>
                    Contents
                  </button>
                </div>
              )}
              {tab === "contents" && outline ? (
                outline.length > 0 ? (
                  <Contents items={outline} page={page} onPick={goToPage} onFold={() => setTreeFolded(true)} />
                ) : (
                  <p className={st.none}>This PDF has no table of contents.</p>
                )
              ) : null}
              {/* The list stays in place behind the Contents tab, so its open folders and search are still there on coming back. */}
              <div className={st.sideBody} hidden={tab === "contents" && outline !== null}>
                <FileTree memoryKey={section.id} files={tree?.files ?? []} selected={selected} onSelect={select} onFold={() => setTreeFolded(true)} />
              </div>
            </aside>
            <Viewer
              section={section.id}
              file={file}
              onOpened={markOpened}
              onBrowse={showFiles}
              onToggleFiles={toggleFiles}
              full={full}
              onToggleFull={toggleFull}
              onRemove={() => {
                setRemoveError(null);
                setRemoving(file);
              }}
              onAsk={() => {
                setTreeOpen(false);
                setAskOpen((o) => !o);
              }}
              askOpen={askOpen}
              onPages={setPages}
              onPage={setPage}
              onOutline={setOutline}
              jump={jump}
              onPassage={(p) => {
                setPassage(p);
                setTreeOpen(false);
                setAskOpen(true);
              }}
            />
            {askOpen && <AskPanel section={section.id} file={file} pages={pages} page={page} onGoToPage={goToPage} passage={passage} onPassageDone={() => setPassage(null)} onOpenCited={openCited} onClose={() => setAskOpen(false)} />}
          </div>
        )}
      </ServerGate>
      <UploadDialog
        section={section.id}
        open={uploadOpen}
        folders={uploadFolders}
        onClose={closeUpload}
        onUploaded={saved}
      />
      <WebPageDialog
        section={section.id}
        open={webOpen}
        folders={uploadFolders}
        onClose={closeUpload}
        onSaved={saved}
      />
      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title="Remove this file?">
        <div className={st.uploadForm}>
          <p>
            <strong>{removing?.uploadPath}</strong> will disappear from this section. Its copy stays in storage, so nothing is lost for good.
          </p>
          {removeError && <p className={st.hint} data-failed>{removeError}</p>}
          <div className={st.dialogActions}>
            <Button variant="quiet" onClick={() => setRemoving(null)} disabled={removeBusy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void confirmRemove()} disabled={removeBusy}>
              {removeBusy ? "Removing…" : "Remove"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
