"use client";

import { AlertTriangle, History, KeyRound, ShieldCheck, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ControlBar from "@/components/ControlBar";
import EditorPane from "@/components/EditorPane";
import HistoryDrawer from "@/components/HistoryDrawer";
import MetricsBar from "@/components/MetricsBar";
import { addHistoryEntry, useHistory, type HistoryEntry } from "@/lib/history";
import type { Strength, Tone } from "@/lib/prompts";
import { computeMetrics, type TextMetrics } from "@/lib/text-metrics";

interface ApiSuccess {
  humanizedText: string;
  metricsBefore: TextMetrics;
  metricsAfter: TextMetrics;
  clichesFound: string[];
  clichesRemaining: string[];
  frozenKeywordsPreserved: boolean;
  missingKeywords: string[];
  attempts: number;
  passCount: number;
  chunkCount: number;
  qualityGatePassed: boolean;
  failures: string[];
}

interface RunResult {
  output: string;
  source: string;
  metricsBefore: TextMetrics;
  metricsAfter: TextMetrics;
  meta?: Pick<ApiSuccess, "attempts" | "passCount" | "chunkCount" | "frozenKeywordsPreserved" | "qualityGatePassed" | "missingKeywords" | "clichesRemaining">;
}

const PROGRESS_STEPS = ["Analyzing, Rewriting & Verifying…", "Rewriting for rhythm…", "Running quality checks…", "Polishing for fidelity…"];

export default function Home() {
  const [input, setInput] = useState("");
  const [tone, setTone] = useState<Tone>("professional");
  const [strength, setStrength] = useState<Strength>("balanced");
  const [freezeKeywords, setFreezeKeywords] = useState<string[]>([]);
  const [customBannedWords, setCustomBannedWords] = useState<string[]>([]);
  const [preserveParagraphs, setPreserveParagraphs] = useState(true);

  const [loading, setLoading] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const history = useHistory();
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (!loading) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [loading]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(id);
  }, [notice]);

  const elapsed = loading ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  const progressLabel = `${PROGRESS_STEPS[Math.min(PROGRESS_STEPS.length - 1, Math.floor(elapsed / 12))]}${
    elapsed > 0 ? ` ${elapsed}s` : ""
  }`;

  const liveMetrics = useMemo(
    () => (input.trim() ? computeMetrics(input, customBannedWords, freezeKeywords) : null),
    [input, customBannedWords, freezeKeywords],
  );

  const runHumanize = useCallback(async () => {
    const text = input;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const t = Date.now();
    setStartedAt(t);
    setNow(t);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/humanize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, tone, strength, freezeKeywords, customBannedWords, preserveParagraphs }),
        signal: controller.signal,
      });
      const data: unknown = await res.json().catch(() => null);
      if (!res.ok || !data || typeof data !== "object" || !("humanizedText" in data)) {
        const err = (data ?? {}) as { error?: string; code?: string };
        setError({ message: err.error ?? `Request failed (${res.status}).`, code: err.code });
        return;
      }
      const d = data as ApiSuccess;
      setResult({
        output: d.humanizedText,
        source: text,
        metricsBefore: d.metricsBefore,
        metricsAfter: d.metricsAfter,
        meta: d,
      });
      addHistoryEntry({
        tone,
        strength,
        input: text,
        output: d.humanizedText,
        metricsBefore: d.metricsBefore,
        metricsAfter: d.metricsAfter,
      });
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setError({ message: "Network error: couldn't reach the server. Check your connection and try again." });
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }, [input, tone, strength, freezeKeywords, customBannedWords, preserveParagraphs]);

  const restore = useCallback((entry: HistoryEntry) => {
    setInput(entry.input);
    setTone(entry.tone);
    setStrength(entry.strength);
    setResult({
      output: entry.output,
      source: entry.input,
      metricsBefore: entry.metricsBefore ?? computeMetrics(entry.input),
      metricsAfter: entry.metricsAfter ?? computeMetrics(entry.output),
    });
    setError(null);
    setHistoryOpen(false);
  }, []);

  const closeHistory = useCallback(() => setHistoryOpen(false), []);

  // Show "before" metrics live for the current input; show the run's numbers once a result exists for it.
  const resultMatchesInput = result !== null && result.source === input;
  const metricsBefore = resultMatchesInput ? result.metricsBefore : liveMetrics;
  const metricsAfter = resultMatchesInput ? result.metricsAfter : null;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-indigo-500 text-sm font-bold text-zinc-950">
              H
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight">HumanizeLab</h1>
              <p className="hidden text-xs text-zinc-500 sm:block">Rewrite AI text with real rhythm, fidelity checks included</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="relative inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-300 transition hover:border-zinc-700 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <History className="h-4 w-4" />
            History
            {history.length > 0 && (
              <span className="rounded-full bg-indigo-500 px-1.5 py-px text-[11px] font-semibold text-white">{history.length}</span>
            )}
          </button>
        </div>
      </header>

      <main className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6">
        {error?.code === "MISSING_API_KEY" ? (
          <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="flex-1">
              <p className="font-semibold text-amber-200">Setup required: GEMINI_API_KEY is missing</p>
              <p className="mt-1 text-amber-100/80">
                Copy <code className="rounded bg-zinc-900 px-1 py-0.5 text-xs">.env.local.example</code> to{" "}
                <code className="rounded bg-zinc-900 px-1 py-0.5 text-xs">.env.local</code>, add your Google AI Studio key, then
                restart the dev server.
              </p>
            </div>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss" className="text-amber-300 hover:text-amber-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : error ? (
          <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <p className="flex-1 text-red-200">{error.message}</p>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss" className="text-red-300 hover:text-red-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        <ControlBar
          tone={tone}
          onToneChange={setTone}
          strength={strength}
          onStrengthChange={setStrength}
          freezeKeywords={freezeKeywords}
          onFreezeKeywordsChange={setFreezeKeywords}
          customBannedWords={customBannedWords}
          onCustomBannedWordsChange={setCustomBannedWords}
          preserveParagraphs={preserveParagraphs}
          onPreserveParagraphsChange={setPreserveParagraphs}
          disabled={loading}
        />

        <EditorPane
          input={input}
          onInputChange={setInput}
          output={result?.output ?? ""}
          outputSource={result?.source ?? ""}
          loading={loading}
          progressLabel={progressLabel}
          onHumanize={runHumanize}
          freezeKeywords={freezeKeywords}
          customBannedWords={customBannedWords}
          onNotice={setNotice}
        />

        <MetricsBar
          before={metricsBefore}
          after={metricsAfter}
          clichesBefore={metricsBefore?.clicheCount ?? 0}
          clichesAfter={metricsAfter?.clicheCount ?? null}
        />

        {resultMatchesInput && result.meta && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className={`h-3.5 w-3.5 ${result.meta.qualityGatePassed ? "text-emerald-400" : "text-amber-400"}`} />
              Quality gate {result.meta.qualityGatePassed ? "passed" : "partially passed"}
            </span>
            <span>
              {result.meta.attempts} rewrite attempt{result.meta.attempts === 1 ? "" : "s"} · {result.meta.passCount} pass
              {result.meta.passCount === 1 ? "" : "es"}
              {result.meta.chunkCount > 1 ? ` · ${result.meta.chunkCount} chunks` : ""}
            </span>
            {freezeKeywords.length > 0 && (
              <span className={result.meta.frozenKeywordsPreserved ? "text-emerald-400" : "text-amber-400"}>
                {result.meta.frozenKeywordsPreserved
                  ? "All frozen keywords preserved"
                  : `Missing frozen keywords: ${result.meta.missingKeywords.join(", ")}`}
              </span>
            )}
            {result.meta.clichesRemaining.length > 0 && (
              <span className="text-amber-400">Still contains: {result.meta.clichesRemaining.join(", ")}</span>
            )}
          </p>
        )}
      </main>

      {notice && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm text-zinc-200 shadow-xl"
        >
          {notice}
        </div>
      )}

      <HistoryDrawer open={historyOpen} onClose={closeHistory} entries={history} onRestore={restore} />
    </div>
  );
}
