"use client";

import { useCallback, useEffect, useState } from "react";
import { readRemembered, writeRemembered } from "@/core/remember";
import type { ModelPick } from "@/features/chats/Composer";
import { checkModels, knownModels, type ModelStatus } from "@/features/study/study";

/** Which models answer right now, and the one picked: the last one used under this key, else the first Gemini one (free) that answers. */
export function useModelPick(key: string): ModelPick {
  const [models, setModels] = useState<ModelStatus[] | null>(() => knownModels());
  const [model, setModel] = useState("");
  const [checking, setChecking] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);

  const check = useCallback(async (again: boolean) => {
    setChecking(true);
    try {
      setModels(await checkModels(again));
      setCheckFailed(false);
    } catch {
      setCheckFailed(true);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void check(false);
  }, [check]);

  useEffect(() => {
    if (!models) return;
    const ok = models.filter((m) => m.ok);
    setModel((now) => ([now, readRemembered<string>(key)].map((name) => ok.find((m) => m.name === name)).find(Boolean) ?? ok.find((m) => m.provider !== "openai") ?? ok[0])?.name ?? "");
  }, [models, key]);

  return {
    models,
    checking,
    checkFailed,
    model,
    onModel: (name) => {
      setModel(name);
      writeRemembered(key, name);
    },
    onRecheck: () => void check(true),
  };
}
