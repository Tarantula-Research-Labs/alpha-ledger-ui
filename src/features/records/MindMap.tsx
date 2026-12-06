"use client";

// A mind map record (jsMind): organise ideas as a tree. Click a node to select it, then use the toolbar
// (or the keyboard: Tab = child, Enter = sibling, F2 or double-click = rename, Delete = remove, Space = fold).
// The map is saved as jsMind's "node_tree" JSON. Opened through next/dynamic, so the library loads only here.
import "jsmind/style/jsmind.css";
import type JsMind from "jsmind";
import { useEffect, useRef, useState } from "react";
import r from "./records.module.css";

const newId = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const NEW_TOPIC = "New idea";

export function MindMap({ content, editing, onChange }: { content: Record<string, unknown>; editing: boolean; onChange: (map: Record<string, unknown>) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const jm = useRef<JsMind | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(onChange);
  latest.current = onChange;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let dead = false;
    let map: JsMind | null = null;
    const save = () => {
      timer.current = null;
      if (map) latest.current(map.get_data("node_tree") as Record<string, unknown>);
    };
    void import("jsmind").then((mod) => {
      if (dead) return;
      const Lib = ((mod as unknown as { default?: typeof JsMind }).default ?? (mod as unknown as typeof JsMind)) as typeof JsMind;
      try {
        map = new Lib({
          container: el,
          editable: editing,
          theme: null,
          mode: "full",
          support_html: false,
          shortcut: { enable: editing },
          view: { line_color: "#7d8aa0", line_width: 2, draggable: true, hide_scrollbars_when_draggable: true, node_overflow: "wrap" },
        });
        map.show(content);
        if (editing) map.select_node(map.get_root());
        // Any change to the nodes (add, rename, delete, move) is saved half a second later.
        map.add_event_listener((type) => {
          if (type !== Lib.event_type.edit) return;
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(save, 500);
        });
        jm.current = map;
      } catch {
        setFailed(true);
      }
    });
    return () => {
      dead = true;
      // Save what's pending when switching records or leaving the page.
      if (timer.current) {
        clearTimeout(timer.current);
        save();
      }
      jm.current = null;
      map = null;
      el.innerHTML = "";
    };
    // The map is built once per mount; RecordsPage remounts it (key) when the record or the mode changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = () => {
    const m = jm.current;
    const node = m?.get_selected_node();
    return m && node ? { m, node } : null;
  };
  const addChild = () => {
    const s = selected();
    if (!s) return;
    const id = newId();
    s.m.expand_node(s.node);
    if (s.m.add_node(s.node, id, NEW_TOPIC)) {
      s.m.select_node(id);
      s.m.begin_edit(id);
    }
  };
  const addSibling = () => {
    const s = selected();
    if (!s) return;
    if (s.node.isroot) return addChild(); // the centre has no sibling: add a branch instead
    const id = newId();
    if (s.m.add_node(s.node.parent, id, NEW_TOPIC)) {
      s.m.select_node(id);
      s.m.begin_edit(id);
    }
  };
  const rename = () => {
    const s = selected();
    if (s) s.m.begin_edit(s.node);
  };
  const remove = () => {
    const s = selected();
    if (!s || s.node.isroot) return; // the centre stays
    const parent = s.node.parent;
    s.m.remove_node(s.node);
    s.m.select_node(parent);
  };
  const fold = (all: boolean) => {
    const m = jm.current;
    if (!m) return;
    if (all) m.expand_all();
    else m.collapse_all();
  };

  const tools: [string, string, () => void][] = [
    ["+ Branch", "Add a branch under the selected idea (Tab)", addChild],
    ["+ Next to it", "Add an idea beside the selected one (Enter)", addSibling],
    ["Rename", "Rename the selected idea (F2 or double-click)", rename],
    ["Delete", "Delete the selected idea and what's under it (Delete)", remove],
    ["Fold all", "Hide every branch", () => fold(false)],
    ["Unfold all", "Show every branch", () => fold(true)],
  ];

  if (failed) return <p className={r.empty}>This mind map couldn&apos;t be shown.</p>;
  return (
    <>
      {editing && (
        <div className={r.toolbar} role="toolbar" aria-label="Mind map">
          {tools.map(([label, title, run]) => (
            <button key={label} type="button" title={title} aria-label={title} className={r.tool} onClick={run}>
              {label}
            </button>
          ))}
        </div>
      )}
      <div ref={box} className={r.mapBox} />
      {editing && <p className={r.mapHint}>Click an idea to select it, then use the buttons above. Drag the background to move around.</p>}
    </>
  );
}
