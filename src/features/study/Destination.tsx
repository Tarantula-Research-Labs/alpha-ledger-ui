"use client";

import { useEffect, useState } from "react";
import { inputClass } from "@/core/ui";
import { loadUploadFolders, STUDY_SECTIONS, type StudySection } from "./study";
import st from "./study.module.css";

const NEW_FOLDER = "\u0000new";

interface Props {
  section: StudySection;
  folder: string;
  onSection: (section: StudySection) => void;
  onFolder: (folder: string) => void;
  /** The section that is open, and its upload folders (known without asking the server). */
  openSection: StudySection;
  openFolders: string[];
  disabled?: boolean;
}

// Where a file goes: a Section dropdown, then a Folder dropdown (the section's existing folders, the top of the section, or a new folder).
export function Destination({ section, folder, onSection, onFolder, openSection, openFolders, disabled }: Props) {
  const [asked, setAsked] = useState<string[] | null>(null);
  const [creating, setCreating] = useState(false);

  // The open section's folders are already known; another section's are asked of the server.
  useEffect(() => {
    setAsked(null);
    if (section === openSection) return;
    let live = true;
    loadUploadFolders(section)
      .then((f) => live && setAsked(f))
      .catch(() => live && setAsked([]));
    return () => {
      live = false;
    };
  }, [section, openSection]);

  const known = section === openSection ? openFolders : (asked ?? []);
  const options = !creating && folder && !known.includes(folder) ? [...known, folder].sort() : known; // a folder typed earlier stays selectable

  return (
    <>
      <label className={st.field}>
        Section
        <select
          className={inputClass}
          value={section}
          onChange={(e) => {
            onSection(e.target.value as StudySection);
            onFolder("");
            setCreating(false);
          }}
          disabled={disabled}
        >
          {STUDY_SECTIONS.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      <label className={st.field}>
        Folder
        <select
          className={inputClass}
          value={creating ? NEW_FOLDER : folder}
          onChange={(e) => {
            if (e.target.value === NEW_FOLDER) {
              setCreating(true);
              onFolder("");
            } else {
              setCreating(false);
              onFolder(e.target.value);
            }
          }}
          disabled={disabled}
        >
          <option value="">(top of the section)</option>
          {options.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
          <option value={NEW_FOLDER}>New folder…</option>
        </select>
      </label>
      {creating && (
        <label className={st.field}>
          New folder name
          <input
            className={inputClass}
            value={folder}
            onChange={(e) => onFolder(e.target.value)}
            placeholder="e.g. Week 3 or Week 3/Homework"
            disabled={disabled}
            autoFocus
          />
        </label>
      )}
    </>
  );
}
