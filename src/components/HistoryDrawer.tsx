"use client";

import { Clock, History, Trash2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { clearHistory, removeHistoryEntry, type HistoryEntry } from "@/lib/history";
import { TONE_PROFILES } from "@/lib/prompts";

export interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  entries: HistoryEntry[];
  onRestore: (entry: HistoryEntry) => void;
}

const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function HistoryDrawer({ open, onClose, entries, onRestore }: HistoryDrawerProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <div className={`fixed inset-0 z-50 ${open ? "" : "pointer-events-none"}`} aria-hidden={!open} inert={!open}>
      <div
        className={`absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity ${open ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Rewrite history"
        className={`absolute top-0 right-0 flex h-full w-full max-w-md flex-col border-l border-zinc-800 bg-zinc-950 shadow-2xl transition-transform duration-300 ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <header className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-indigo-400" />
            <h2 className="font-semibold text-zinc-100">History</h2>
            <span className="text-xs text-zinc-500">({entries.length}/20)</span>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            aria-label="Close history"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-3">
          {entries.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-zinc-500">
              <Clock className="h-6 w-6 text-zinc-700" />
              <p>No rewrites yet.</p>
              <p className="text-xs text-zinc-600">Your last 20 runs are saved in this browser.</p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {entries.map((e) => (
                <li key={e.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => onRestore(e)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-3 text-left transition hover:border-indigo-500/50 hover:bg-zinc-900/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    <div className="mb-1.5 flex flex-wrap items-center gap-1.5 pr-7 text-[11px]">
                      <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-medium text-indigo-300">
                        {TONE_PROFILES[e.tone]?.label ?? e.tone}
                      </span>
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-medium capitalize text-emerald-300">
                        {e.strength}
                      </span>
                      {e.metricsBefore && e.metricsAfter && (
                        <span className="text-zinc-500">
                          burstiness {e.metricsBefore.burstinessScore} → {e.metricsAfter.burstinessScore}
                        </span>
                      )}
                    </div>
                    <p className="line-clamp-2 text-sm text-zinc-300">{e.snippet}</p>
                    <p className="mt-1.5 text-[11px] text-zinc-600">{timeFormat.format(e.timestamp)}</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeHistoryEntry(e.id)}
                    className="absolute top-2.5 right-2.5 rounded p-1 text-zinc-600 opacity-0 transition group-hover:opacity-100 hover:bg-zinc-800 hover:text-red-400 focus:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    aria-label="Delete this entry"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {entries.length > 0 && (
          <footer className="border-t border-zinc-800 p-3">
            <button
              type="button"
              onClick={() => {
                if (window.confirm("Clear all saved rewrites?")) clearHistory();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 py-2 text-sm font-medium text-red-300 transition hover:bg-red-500/20"
            >
              <Trash2 className="h-4 w-4" />
              Clear History
            </button>
          </footer>
        )}
      </aside>
    </div>
  );
}
