import { Activity, ArrowRight, BookOpen, Ruler, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import type { TextMetrics } from "@/lib/text-metrics";

export interface MetricsBarProps {
  before: TextMetrics | null;
  after: TextMetrics | null;
  clichesBefore: number;
  clichesAfter: number | null;
}

type Direction = "up" | "down" | "neutral";

function Delta({ value, good, suffix = "" }: { value: number; good: Direction; suffix?: string }) {
  if (!Number.isFinite(value) || value === 0) {
    return <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-400">±0{suffix}</span>;
  }
  const positive = value > 0;
  const isGood = good === "neutral" ? null : (good === "up") === positive;
  const cls =
    isGood === null
      ? "bg-zinc-800 text-zinc-300"
      : isGood
        ? "bg-emerald-500/15 text-emerald-300"
        : "bg-red-500/15 text-red-300";
  const rounded = Math.round(value * 10) / 10;
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>
      {positive ? "+" : ""}
      {rounded}
      {suffix}
    </span>
  );
}

function Card({
  icon,
  title,
  hint,
  before,
  after,
  delta,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  before: string;
  after: string | null;
  delta: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4" title={hint}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium text-zinc-400">
          {icon}
          {title}
        </div>
        {after !== null && delta}
      </div>
      <div className="flex items-baseline gap-2 font-mono tabular-nums">
        <span className={`text-lg ${after !== null ? "text-zinc-500" : "text-zinc-100"}`}>{before}</span>
        {after !== null && (
          <>
            <ArrowRight className="h-3.5 w-3.5 self-center text-zinc-600" aria-label="to" />
            <span className="text-2xl font-semibold text-zinc-50">{after}</span>
          </>
        )}
      </div>
      <p className="mt-1 text-[11px] text-zinc-600">{hint}</p>
    </div>
  );
}

export default function MetricsBar({ before, after, clichesBefore, clichesAfter }: MetricsBarProps) {
  if (!before) {
    return (
      <section aria-label="Metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {["Burstiness Score", "AI Clichés", "Avg. Sentence Length", "Reading Grade"].map((t) => (
          <div key={t} className="rounded-xl border border-dashed border-zinc-800 p-4 text-xs text-zinc-600">
            {t}
            <div className="mt-3 h-6 w-16 rounded bg-zinc-900" />
          </div>
        ))}
      </section>
    );
  }

  const has = after !== null;
  return (
    <section aria-label="Before and after metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Card
        icon={<Activity className="h-3.5 w-3.5 text-emerald-400" />}
        title="Burstiness Score"
        hint="Sentence-length variety, 0–100. Human prose usually scores 45+."
        before={String(before.burstinessScore)}
        after={has ? String(after.burstinessScore) : null}
        delta={has && <Delta value={after.burstinessScore - before.burstinessScore} good="up" />}
      />
      <Card
        icon={<ShieldCheck className="h-3.5 w-3.5 text-indigo-400" />}
        title="AI Clichés Removed"
        hint="Built-in and custom banned words/phrases found."
        before={String(clichesBefore)}
        after={clichesAfter !== null ? String(clichesAfter) : null}
        delta={clichesAfter !== null && <Delta value={clichesAfter - clichesBefore} good="down" />}
      />
      <Card
        icon={<Ruler className="h-3.5 w-3.5 text-sky-400" />}
        title="Avg. Sentence Length"
        hint={has ? `Std. dev. ${before.sentenceLengthStdDev} → ${after.sentenceLengthStdDev} words` : "Words per sentence"}
        before={before.avgSentenceLength.toFixed(1)}
        after={has ? after.avgSentenceLength.toFixed(1) : null}
        delta={has && <Delta value={after.avgSentenceLength - before.avgSentenceLength} good="neutral" suffix="w" />}
      />
      <Card
        icon={<BookOpen className="h-3.5 w-3.5 text-amber-400" />}
        title="Reading Grade Level"
        hint="Flesch–Kincaid grade. Lower reads more easily."
        before={before.readingGrade.toFixed(1)}
        after={has ? after.readingGrade.toFixed(1) : null}
        delta={has && <Delta value={after.readingGrade - before.readingGrade} good="down" />}
      />
    </section>
  );
}
