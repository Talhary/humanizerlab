"use client";

import { diffWords } from "diff";
import {
  AlignLeft,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  FileUp,
  GitCompareArrows,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  Wand2,
  Waves,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { SAMPLE_AI_TEXT } from "@/lib/prompts";
import { countWords, findCliches, rhythmBand, segmentSentences, totalClicheCount, type RhythmBand } from "@/lib/text-metrics";

export const MAX_INPUT_CHARS = 15_000;
export const MIN_INPUT_CHARS = 10;

type ViewMode = "clean" | "diff" | "rhythm";

const RHYTHM_STYLES: Record<RhythmBand, { cls: string; label: string; swatch: string }> = {
  short: { cls: "bg-sky-500/15 text-sky-100", label: "Short (<10 words)", swatch: "bg-sky-500/60" },
  medium: { cls: "bg-violet-500/15 text-violet-100", label: "Medium (10–20)", swatch: "bg-violet-500/60" },
  long: { cls: "bg-amber-500/15 text-amber-100", label: "Long (>20)", swatch: "bg-amber-500/60" },
};

export interface EditorPaneProps {
  input: string;
  onInputChange: (value: string) => void;
  output: string;
  /** The input the current output was generated from (for Diff View). */
  outputSource: string;
  loading: boolean;
  progressLabel: string;
  onHumanize: () => void;
  freezeKeywords: string[];
  customBannedWords: string[];
  onNotice: (message: string) => void;
}

function IconButton({
  onClick,
  children,
  label,
  disabled,
}: {
  onClick: () => void;
  children: ReactNode;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
      <span>{label}</span>
    </button>
  );
}

function DiffView({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => diffWords(before, after), [before, after]);
  return (
    <div className="whitespace-pre-wrap break-words leading-7 text-zinc-200">
      {parts.map((p, i) =>
        p.added ? (
          <ins key={i} className="mx-px rounded-sm bg-emerald-500/15 px-0.5 text-emerald-300 no-underline">
            {p.value}
          </ins>
        ) : p.removed ? (
          <del key={i} className="mx-px rounded-sm bg-red-500/10 px-0.5 text-red-400/90 line-through decoration-red-400/70">
            {p.value}
          </del>
        ) : (
          <span key={i}>{p.value}</span>
        ),
      )}
    </div>
  );
}

function RhythmView({ text }: { text: string }) {
  const pieces = useMemo(() => {
    const spans = segmentSentences(text);
    const out: Array<{ key: string; text: string; band?: RhythmBand; words?: number }> = [];
    let cursor = 0;
    spans.forEach((s, i) => {
      if (s.start > cursor) out.push({ key: `g${i}`, text: text.slice(cursor, s.start) });
      out.push({ key: `s${i}`, text: s.text, band: rhythmBand(s.wordCount), words: s.wordCount });
      cursor = s.end;
    });
    if (cursor < text.length) out.push({ key: "tail", text: text.slice(cursor) });
    return out;
  }, [text]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-3 text-xs text-zinc-400">
        {(Object.keys(RHYTHM_STYLES) as RhythmBand[]).map((b) => (
          <span key={b} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-sm ${RHYTHM_STYLES[b].swatch}`} />
            {RHYTHM_STYLES[b].label}
          </span>
        ))}
      </div>
      <div className="whitespace-pre-wrap break-words leading-8">
        {pieces.map((p) =>
          p.band ? (
            <span
              key={p.key}
              title={`${p.words} words`}
              className={`rounded px-0.5 py-0.5 box-decoration-clone ${RHYTHM_STYLES[p.band].cls}`}
            >
              {p.text}
            </span>
          ) : (
            <span key={p.key}>{p.text}</span>
          ),
        )}
      </div>
    </div>
  );
}

export default function EditorPane(props: EditorPaneProps) {
  const { input, onInputChange, output, outputSource, loading, onNotice } = props;
  const [mobileTab, setMobileTab] = useState<"input" | "output">("input");
  const [viewMode, setViewMode] = useState<ViewMode>("clean");
  const [copied, setCopied] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  // Jump to the output tab on mobile when a new result arrives.
  const [seenOutput, setSeenOutput] = useState(output);
  if (output !== seenOutput) {
    setSeenOutput(output);
    if (output) setMobileTab("output");
  }

  const words = useMemo(() => countWords(input), [input]);
  const clicheMatches = useMemo(
    () => findCliches(input, props.customBannedWords, props.freezeKeywords),
    [input, props.customBannedWords, props.freezeKeywords],
  );
  const clicheTotal = totalClicheCount(clicheMatches);
  const outputWords = useMemo(() => countWords(output), [output]);
  const tooLong = input.length > MAX_INPUT_CHARS;
  const canSubmit = !loading && input.trim().length >= MIN_INPUT_CHARS && !tooLong;

  const loadFile = async (file: File) => {
    if (!/\.(txt|md|markdown)$/i.test(file.name) && !file.type.startsWith("text/")) {
      onNotice("Only .txt and .md files are supported.");
      return;
    }
    const text = await file.text();
    if (text.length > MAX_INPUT_CHARS) {
      onNotice(`File truncated to ${MAX_INPUT_CHARS.toLocaleString()} characters.`);
      onInputChange(text.slice(0, MAX_INPUT_CHARS));
    } else {
      onInputChange(text);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) onInputChange(text.slice(0, MAX_INPUT_CHARS));
      else onNotice("Clipboard is empty.");
    } catch {
      onNotice("Clipboard access was blocked. Use Ctrl/Cmd+V in the text box instead.");
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotice("Couldn't copy to the clipboard.");
    }
  };

  const download = () => {
    const blob = new Blob([output], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `humanized-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabBtn = (tab: "input" | "output", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mobileTab === tab}
      onClick={() => setMobileTab(tab)}
      className={`flex-1 rounded-md py-2 text-sm font-medium transition ${
        mobileTab === tab ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
      }`}
    >
      {label}
    </button>
  );

  const viewBtn = (mode: ViewMode, label: string, icon: ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={viewMode === mode}
      onClick={() => setViewMode(mode)}
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
        viewMode === mode ? "bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-500/40" : "text-zinc-400 hover:text-zinc-200"
      }`}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label="Editor panes" className="flex gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-1 lg:hidden">
        {tabBtn("input", "Input")}
        {tabBtn("output", output ? "Output ✓" : "Output")}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* ------------------------------ Input ------------------------------ */}
        <section
          aria-label="Input"
          className={`${mobileTab === "input" ? "flex" : "hidden"} min-h-[28rem] flex-col rounded-xl border bg-zinc-900 lg:flex ${
            dragging ? "border-indigo-500 ring-2 ring-indigo-500/30" : "border-zinc-800"
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={onDrop}
        >
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2.5">
            <h2 className="text-sm font-semibold text-zinc-200">Original text</h2>
            <div className="flex flex-wrap gap-1.5">
              <IconButton onClick={paste} label="Paste" disabled={loading}>
                <ClipboardPaste className="h-3.5 w-3.5" />
              </IconButton>
              <IconButton onClick={() => onInputChange(SAMPLE_AI_TEXT)} label="Sample AI text" disabled={loading}>
                <Sparkles className="h-3.5 w-3.5" />
              </IconButton>
              <IconButton onClick={() => fileRef.current?.click()} label="Upload" disabled={loading}>
                <FileUp className="h-3.5 w-3.5" />
              </IconButton>
              <IconButton onClick={() => onInputChange("")} label="Clear" disabled={loading || !input}>
                <Trash2 className="h-3.5 w-3.5" />
              </IconButton>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.md,.markdown,text/plain,text/markdown"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void loadFile(f);
                  e.target.value = "";
                }}
              />
            </div>
          </header>

          <div className="relative flex-1">
            <textarea
              value={input}
              onChange={(e) => onInputChange(e.target.value)}
              readOnly={loading}
              placeholder="Paste AI-generated text here, or drop a .txt / .md file…"
              aria-label="Text to humanize"
              spellCheck
              className="absolute inset-0 h-full w-full resize-none bg-transparent px-4 py-3 text-[15px] leading-7 text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
            />
            {dragging && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-b-xl bg-zinc-950/80 text-sm font-medium text-indigo-300">
                Drop your .txt or .md file
              </div>
            )}
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              <span>{words.toLocaleString()} words</span>
              <span aria-hidden>·</span>
              <span className={tooLong ? "font-medium text-red-400" : ""}>
                {input.length.toLocaleString()} / {MAX_INPUT_CHARS.toLocaleString()} chars
              </span>
              <span
                title={clicheMatches.map((c) => `${c.term} ×${c.count}`).join("\n") || "No AI clichés detected"}
                className={`rounded-full px-2 py-0.5 font-medium ring-1 ${
                  clicheTotal > 0 ? "bg-amber-500/10 text-amber-300 ring-amber-500/30" : "bg-zinc-800 text-zinc-400 ring-zinc-700"
                }`}
              >
                {clicheTotal} AI cliché{clicheTotal === 1 ? "" : "s"}
              </span>
            </div>
            <button
              type="button"
              onClick={props.onHumanize}
              disabled={!canSubmit}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-emerald-500 to-indigo-500 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/10 transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:brightness-100"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {loading ? props.progressLabel : "Humanize Text"}
            </button>
          </footer>
        </section>

        {/* ------------------------------ Output ----------------------------- */}
        <section
          aria-label="Output"
          className={`${mobileTab === "output" ? "flex" : "hidden"} min-h-[28rem] flex-col rounded-xl border border-zinc-800 bg-zinc-900 lg:flex`}
        >
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2.5">
            <div role="tablist" aria-label="Output view" className="flex gap-1">
              {viewBtn("clean", "Clean", <AlignLeft className="h-3.5 w-3.5" />)}
              {viewBtn("diff", "Diff", <GitCompareArrows className="h-3.5 w-3.5" />)}
              {viewBtn("rhythm", "Rhythm", <Waves className="h-3.5 w-3.5" />)}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <IconButton onClick={copy} label={copied ? "Copied!" : "Copy"} disabled={!output}>
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </IconButton>
              <IconButton onClick={download} label=".txt" disabled={!output}>
                <Download className="h-3.5 w-3.5" />
              </IconButton>
              <IconButton onClick={props.onHumanize} label="Re-Humanize" disabled={!output || !canSubmit}>
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </IconButton>
            </div>
          </header>

          <div className="relative flex-1 overflow-y-auto px-4 py-3 text-[15px]" aria-live="polite" aria-busy={loading}>
            {loading && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-zinc-900/85 backdrop-blur-[1px]">
                <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
                <p className="text-sm text-zinc-300">{props.progressLabel}</p>
                <p className="text-xs text-zinc-500">Multi-pass rewrite with automatic quality checks</p>
              </div>
            )}
            {!output ? (
              <div className="flex h-full min-h-64 flex-col items-center justify-center gap-2 text-center text-sm text-zinc-500">
                <Wand2 className="h-6 w-6 text-zinc-700" />
                <p>Your humanized text will appear here.</p>
                <p className="text-xs text-zinc-600">Try “Sample AI text” to see it in action.</p>
              </div>
            ) : viewMode === "clean" ? (
              <div className="whitespace-pre-wrap break-words leading-7 text-zinc-100">{output}</div>
            ) : viewMode === "diff" ? (
              <DiffView before={outputSource} after={output} />
            ) : (
              <RhythmView text={output} />
            )}
          </div>

          {output && (
            <footer className="border-t border-zinc-800 px-4 py-2.5 text-xs text-zinc-500">
              {outputWords.toLocaleString()} words · {output.length.toLocaleString()} chars
            </footer>
          )}
        </section>
      </div>
    </div>
  );
}
