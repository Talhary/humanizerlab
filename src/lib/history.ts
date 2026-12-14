"use client";

import { useSyncExternalStore } from "react";
import type { Strength, Tone } from "./prompts";
import type { TextMetrics } from "./text-metrics";

export interface HistoryEntry {
  id: string;
  timestamp: number;
  tone: Tone;
  strength: Strength;
  snippet: string;
  input: string;
  output: string;
  metricsBefore?: TextMetrics;
  metricsAfter?: TextMetrics;
}

const STORAGE_KEY = "humanizelab:history:v1";
export const MAX_HISTORY = 20;
const EMPTY: HistoryEntry[] = [];

const listeners = new Set<() => void>();
let cacheRaw: string | null = null;
let cacheValue: HistoryEntry[] = EMPTY;

function read(): HistoryEntry[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cacheRaw) return cacheValue;
  cacheRaw = raw;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    cacheValue = Array.isArray(parsed) ? (parsed as HistoryEntry[]) : EMPTY;
  } catch {
    cacheValue = EMPTY;
  }
  return cacheValue;
}

function write(entries: HistoryEntry[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Quota exceeded or storage disabled: drop the oldest half and retry once.
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, Math.ceil(entries.length / 2))));
    } catch {
      /* storage unavailable — history is best-effort */
    }
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useHistory(): HistoryEntry[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function addHistoryEntry(entry: Omit<HistoryEntry, "id" | "timestamp" | "snippet">) {
  const full: HistoryEntry = {
    ...entry,
    id: typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()),
    timestamp: Date.now(),
    snippet: entry.output.replace(/\s+/g, " ").trim().slice(0, 140),
  };
  write([full, ...read()].slice(0, MAX_HISTORY));
}

export function removeHistoryEntry(id: string) {
  write(read().filter((e) => e.id !== id));
}

export function clearHistory() {
  write([]);
}
