"use client";

import { ChevronDown, Lock, Ban, X } from "lucide-react";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { AI_CLICHES, STRENGTHS, TONES, TONE_PROFILES, type Strength, type Tone } from "@/lib/prompts";

const STRENGTH_LABELS: Record<Strength, { label: string; hint: string }> = {
  light: { label: "Light", hint: "Minimal edits, keeps structure" },
  balanced: { label: "Balanced", hint: "Rephrase + fidelity polish" },
  aggressive: { label: "Aggressive", hint: "Full rebuild + polish" },
};

interface TagInputProps {
  label: string;
  placeholder: string;
  values: string[];
  onChange: (values: string[]) => void;
  accent: "emerald" | "rose";
  icon: ReactNode;
  max?: number;
}

function TagInput({ label, placeholder, values, onChange, accent, icon, max = 50 }: TagInputProps) {
  const [draft, setDraft] = useState("");
  const id = useId();

  const add = (raw: string) => {
    const parts = raw
      .split(/[,\n]/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const next = [...values];
    for (const p of parts) {
      if (next.length >= max) break;
      if (p.length <= 100 && !next.some((v) => v.toLowerCase() === p.toLowerCase())) next.push(p);
    }
    onChange(next);
    setDraft("");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(draft);
    } else if (e.key === "Backspace" && draft === "" && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  };

  const chip =
    accent === "emerald"
      ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30"
      : "bg-rose-500/10 text-rose-300 ring-rose-500/30";

  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={id} className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
        {icon}
        {label}
      </label>
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 focus-within:border-indigo-500/60 focus-within:ring-1 focus-within:ring-indigo-500/40">
        {values.map((v) => (
          <span key={v} className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs ring-1 ${chip}`}>
            {v}
            <button
              type="button"
              onClick={() => onChange(values.filter((x) => x !== v))}
              className="rounded opacity-70 hover:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-current"
              aria-label={`Remove ${v}`}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => add(draft)}
          placeholder={values.length === 0 ? placeholder : "Add more…"}
          className="min-w-24 flex-1 bg-transparent py-0.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
        />
      </div>
    </div>
  );
}

export interface ControlBarProps {
  tone: Tone;
  onToneChange: (t: Tone) => void;
  strength: Strength;
  onStrengthChange: (s: Strength) => void;
  freezeKeywords: string[];
  onFreezeKeywordsChange: (v: string[]) => void;
  customBannedWords: string[];
  onCustomBannedWordsChange: (v: string[]) => void;
  preserveParagraphs: boolean;
  onPreserveParagraphsChange: (v: boolean) => void;
  disabled?: boolean;
}

export default function ControlBar(props: ControlBarProps) {
  const [bannedOpen, setBannedOpen] = useState(props.customBannedWords.length > 0);
  const switchId = useId();

  return (
    <section
      aria-label="Rewrite settings"
      className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 shadow-sm"
    >
      <fieldset disabled={props.disabled} className="flex flex-col gap-4 disabled:opacity-60">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="mb-1.5 text-xs font-medium text-zinc-400">Tone</p>
            <div role="radiogroup" aria-label="Tone" className="flex flex-wrap gap-1.5">
              {TONES.map((t) => {
                const active = props.tone === t;
                return (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    title={TONE_PROFILES[t].description}
                    onClick={() => props.onToneChange(t)}
                    className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                      active
                        ? "bg-indigo-500 text-white shadow shadow-indigo-500/20"
                        : "bg-zinc-800/80 text-zinc-300 hover:bg-zinc-800 hover:text-white"
                    }`}
                  >
                    {TONE_PROFILES[t].label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <div>
              <p className="mb-1.5 text-xs font-medium text-zinc-400">Strength</p>
              <div role="radiogroup" aria-label="Strength" className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
                {STRENGTHS.map((s) => {
                  const active = props.strength === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      title={STRENGTH_LABELS[s].hint}
                      onClick={() => props.onStrengthChange(s)}
                      className={`rounded-md px-3 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                        active ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40" : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {STRENGTH_LABELS[s].label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2 pb-1.5">
              <button
                id={switchId}
                type="button"
                role="switch"
                aria-checked={props.preserveParagraphs}
                onClick={() => props.onPreserveParagraphsChange(!props.preserveParagraphs)}
                className={`relative h-5 w-9 shrink-0 rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                  props.preserveParagraphs ? "bg-emerald-500" : "bg-zinc-700"
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    props.preserveParagraphs ? "translate-x-4" : ""
                  }`}
                />
              </button>
              <label htmlFor={switchId} className="cursor-pointer text-sm text-zinc-300">
                Preserve paragraphs
              </label>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 md:flex-row md:items-start">
          <TagInput
            label="Freeze keywords (kept verbatim)"
            placeholder="e.g. carbon quantum dots — press Enter"
            values={props.freezeKeywords}
            onChange={props.onFreezeKeywordsChange}
            accent="emerald"
            icon={<Lock className="h-3.5 w-3.5" />}
          />
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setBannedOpen((o) => !o)}
              aria-expanded={bannedOpen}
              className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200"
            >
              <Ban className="h-3.5 w-3.5" />
              Custom banned words{props.customBannedWords.length > 0 ? ` (${props.customBannedWords.length})` : ""}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${bannedOpen ? "rotate-180" : ""}`} />
            </button>
            {bannedOpen ? (
              <TagInput
                label="Words to avoid in addition to the built-in list"
                placeholder="e.g. synergy — press Enter"
                values={props.customBannedWords}
                onChange={props.onCustomBannedWordsChange}
                accent="rose"
                icon={null}
              />
            ) : (
              <p className="text-xs text-zinc-600">{AI_CLICHES.length} built-in AI clichés are always banned. Add your own here.</p>
            )}
          </div>
        </div>
      </fieldset>
    </section>
  );
}
