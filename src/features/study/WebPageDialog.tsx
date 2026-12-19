"use client";

import { useEffect, useState } from "react";
import { Button, Dialog, inputClass } from "@/core/ui";
import { errorText, saveWebPage, type StudyFile, type StudySection } from "./study";
import { Destination } from "./Destination";
import st from "./study.module.css";

interface Props {
  /** The section that is open: the dialog starts on it. */
  section: StudySection;
  open: boolean;
  /** Folders already used by uploads in the open section. */
  folders: string[];
  onClose: () => void;
  /** Called when the page has been saved as a PDF, with the section it was saved into. */
  onSaved: (file: StudyFile, section: StudySection) => void;
}

// Paste a web page address: the server makes a PDF of the page and saves it in the section like any uploaded PDF.
export function WebPageDialog({ section, open, folders, onClose, onSaved }: Props) {
  const [url, setUrl] = useState("");
  const [target, setTarget] = useState(section);
  const [folder, setFolder] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  // A fresh start each time the dialog opens (the folder name is kept).
  useEffect(() => {
    if (open) {
      setUrl("");
      setTitle("");
      setResult(null);
    }
  }, [open]);

  // The dialog starts on the open section (and follows it if another section is opened).
  useEffect(() => {
    setTarget(section);
    setFolder("");
  }, [section]);

  async function save() {
    setBusy(true);
    setResult(null);
    try {
      const saved = await saveWebPage(target, url, folder, title);
      onSaved(saved, target);
      setResult({ ok: true, text: `Saved as ${saved.uploadPath}` });
      setUrl("");
      setTitle("");
    } catch (e) {
      setResult({ ok: false, text: errorText(e, "Couldn't save the page.") });
    }
    setBusy(false);
  }

  return (
    <Dialog open={open} onClose={onClose} title="Add a web page">
      <div className={st.uploadForm}>
        <label className={st.field}>
          Web address
          <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" disabled={busy} autoFocus />
        </label>
        <Destination section={target} folder={folder} onSection={setTarget} onFolder={setFolder} openSection={section} openFolders={folders} disabled={busy} />
        <label className={st.field}>
          Title (optional)
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="The page's own title is used when empty" disabled={busy} />
        </label>
        <p className={st.hint}>The server makes a PDF of the page and saves it here. Pages that need JavaScript or a sign-in can't be saved this way.</p>
        {busy && <p className={st.hint} role="status">Making the PDF… this can take up to a minute.</p>}
        {result && (
          <p className={st.hint} data-failed={!result.ok || undefined} aria-live="polite">
            {result.text}
          </p>
        )}
        <div className={st.dialogActions}>
          <Button variant="quiet" onClick={onClose} disabled={busy}>
            {result?.ok ? "Done" : "Cancel"}
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={busy || url.trim().length < 8}>
            {busy ? "Saving…" : "Save as PDF"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
