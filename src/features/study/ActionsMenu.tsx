"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/core/ui";
import st from "./study.module.css";

export interface MenuAction {
  label: string;
  onSelect: () => void;
  /** Shown with a tick, for something that is switched on (the Ask panel). */
  checked?: boolean;
  disabled?: boolean;
}

// A button that opens a short list of actions under it. Closes when an action is picked, on Esc, and on a click or tap anywhere else
// (a tap inside the reader's frame doesn't reach the page, but it takes focus away from the window, which also closes the list).
export function ActionsMenu({ actions }: { actions: MenuAction[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("blur", close);
    };
  }, [open]);

  return (
    <div className={st.actions} ref={box}>
      <Button variant="quiet" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Actions ▾
      </Button>
      {open && (
        <div className={st.actionsList} role="menu">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              role="menuitem"
              className={st.actionsItem}
              data-checked={a.checked || undefined}
              disabled={a.disabled}
              onClick={() => {
                setOpen(false);
                a.onSelect();
              }}
            >
              <span>{a.label}</span>
              {a.checked && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
