"use client";

import { useEffect, useState } from "react";
import { Button, Dialog, inputClass } from "@/core/ui";
import { errorText, saveWebPage, type StudyFile, type StudySection } from "./study";
import st from "./study.module.css";

interface Props {
  section: StudySection;
  open: boolean;
  /** Folders already used in this section (offered as you type). */
  folders: string[];
  onClose: () => void;
  /** Called when the page has been saved as a PDF. */
  onSaved: (file: StudyFile) => void;
}

// Paste a web page address: the server makes a PDF of the page and saves it in the section like any uploaded PDF.
export function WebPageDialog({ section, open, folders, onClose, onSaved }: Props) {
  const [url, setUrl] = useState("");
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

  async function save() {
    setBusy(true);
    setResult(null);
    try {
      const saved = await saveWebPage(section, url, folder, title);
      onSaved(saved);
      setResult({ ok: true, text: `Saved as ${saved.uploadPath}` });
      setUrl("");
      setTitle("");
    } catch (e) {
      setResult({ ok: false, text: errorText(e, "Couldn't save the page.") });
    }
    setBusy(false);
  }

  const listId = `study-web-folders-${section}`;
  return (
    <Dialog open={open} onClose={onClose} title="Add a web page">
      <div className={st.uploadForm}>
        <label className={st.field}>
          Web address
          <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" disabled={busy} autoFocus />
        </label>
        <label className={st.field}>
          Folder (optional)
          <input
            className={inputClass}
            list={listId}
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            placeholder="e.g. Week 3 or Week 3/Reading"
            disabled={busy}
          />
          <datalist id={listId}>
            {folders.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </label>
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
