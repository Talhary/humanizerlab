/**
 * The 5-stage self-correcting humanization pipeline.
 *
 *  1. Pre-analysis          — metrics + cliché scan of the input
 *  2. Smart chunking        — paragraph-aligned chunks for long input
 *  3. Pass 1 rewrite        — high-burstiness rewrite per chunk
 *  4. Quality gate + retry  — up to MAX_REFINEMENTS targeted refinement calls
 *  5. Pass 2 polish         — low-temperature fidelity pass (balanced/aggressive)
 *
 * The model call is injected so the pipeline logic can be unit-tested offline.
 */
import {
  buildPolishSystemPrompt,
  buildPolishUserMessage,
  buildRefineSystemPrompt,
  buildRefineUserMessage,
  buildRewriteSystemPrompt,
  buildRewriteUserMessage,
  type PromptContext,
  type Strength,
  type Tone,
} from "./prompts";
import {
  allBannedTerms,
  chunkText,
  checkFrozenKeywords,
  cleanModelOutput,
  computeMetrics,
  countWords,
  dedupeTerms,
  findCliches,
  hasRoboticPreamble,
  longestUniformRun,
  normalizeText,
  reassembleChunks,
  segmentSentences,
  splitParagraphs,
  type TextChunk,
  type TextMetrics,
} from "./text-metrics";

export const MAX_REFINEMENTS = 2;
export const LENGTH_TOLERANCE = 0.2;
export const BURSTINESS_MIN_GAIN = 15;
export const BURSTINESS_TARGET = 60;

export const STRENGTH_SAMPLING: Record<Strength, { temperature: number; topP: number }> = {
  light: { temperature: 0.7, topP: 0.9 },
  balanced: { temperature: 0.9, topP: 0.95 },
  aggressive: { temperature: 1.0, topP: 0.98 },
};
export const POLISH_TEMPERATURE = 0.3;

export interface HumanizeRequest {
  text: string;
  tone: Tone;
  strength: Strength;
  freezeKeywords: string[];
  customBannedWords: string[];
  preserveParagraphs: boolean;
}

export type GenerateFn = (args: {
  system: string;
  input: string;
  temperature: number;
  topP?: number;
  stage: "rewrite" | "refine" | "polish";
}) => Promise<string>;

export interface QualityEvaluation {
  pass: boolean;
  failures: string[];
  clichesRemaining: string[];
  missingKeywords: string[];
  burstinessBefore: number;
  burstinessAfter: number;
  burstinessOk: boolean;
  lengthRatio: number;
  lengthOk: boolean;
  paragraphsOk: boolean;
  preambleFree: boolean;
  uniformRun: number;
  /** Lower is better. */
  penalty: number;
}

export interface HumanizeResponse {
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

/** Burstiness requirement shared by the gate and the benchmark. */
export function burstinessImproved(before: number, after: number): boolean {
  return after >= before + BURSTINESS_MIN_GAIN || (after >= BURSTINESS_TARGET && after >= before);
}

/** Stage 4 quality gate for one chunk. */
export function evaluateDraft(
  original: string,
  draft: string,
  req: Pick<HumanizeRequest, "freezeKeywords" | "customBannedWords" | "preserveParagraphs">,
): QualityEvaluation {
  const failures: string[] = [];
  const before = computeMetrics(original);
  const after = computeMetrics(draft);

  const remaining = findCliches(draft, req.customBannedWords, req.freezeKeywords);
  const clichesRemaining = remaining.map((c) => c.term);
  if (remaining.length > 0) {
    failures.push(
      `You still used these banned words/phrases: ${remaining
        .map((c) => `"${c.term}"${c.count > 1 ? ` (${c.count}×)` : ""}`)
        .join(", ")}. Replace every occurrence with plain wording.`,
    );
  }

  const kw = checkFrozenKeywords(original, draft, req.freezeKeywords);
  if (!kw.preserved) {
    failures.push(
      `You dropped or altered these frozen terms: ${kw.missing.map((k) => `"${k}"`).join(", ")}. Each must appear verbatim.`,
    );
  }

  const enoughSentences = before.sentenceCount >= 3;
  const burstinessOk = !enoughSentences || burstinessImproved(before.burstinessScore, after.burstinessScore);
  const uniformRun = longestUniformRun(after.sentenceLengths);
  if (!burstinessOk) {
    const target = Math.min(before.burstinessScore + BURSTINESS_MIN_GAIN, Math.max(BURSTINESS_TARGET, before.burstinessScore + 1));
    failures.push(
      `Sentence-length variety is too low (burstiness ${after.burstinessScore}/100, source ${before.burstinessScore}, need at least ${target}). ` +
        `Your sentence lengths were [${after.sentenceLengths.join(", ")}]` +
        (uniformRun >= 3 ? `, with ${uniformRun} similar-length sentences in a row` : "") +
        ". Add several short sentences of 4–8 words and a few long ones of 20–28 words; never put three similar lengths side by side.",
    );
  }

  const lengthRatio = before.wordCount === 0 ? 1 : after.wordCount / before.wordCount;
  const lengthOk = Math.abs(lengthRatio - 1) <= LENGTH_TOLERANCE;
  if (!lengthOk) {
    failures.push(
      `Word count drifted to ${after.wordCount} words versus ${before.wordCount} in the source (${Math.round(
        (lengthRatio - 1) * 100,
      )}%). Stay within ±15%.`,
    );
  }

  const expectedParas = splitParagraphs(original).length;
  const paragraphsOk = !req.preserveParagraphs || after.paragraphCount === expectedParas;
  if (!paragraphsOk) {
    failures.push(
      `The source has ${expectedParas} paragraph(s) but you wrote ${after.paragraphCount}. Keep exactly ${expectedParas}, separated by blank lines.`,
    );
  }

  const preambleFree = !hasRoboticPreamble(draft);
  if (!preambleFree) failures.push("You added a preamble. Output only the rewritten text.");

  const penalty =
    remaining.reduce((a, c) => a + c.count, 0) * 3 +
    kw.missing.length * 5 +
    (burstinessOk ? 0 : 2) +
    (lengthOk ? 0 : 2) +
    (paragraphsOk ? 0 : 2) +
    (preambleFree ? 0 : 5);

  return {
    pass: failures.length === 0,
    failures,
    clichesRemaining,
    missingKeywords: kw.missing,
    burstinessBefore: before.burstinessScore,
    burstinessAfter: after.burstinessScore,
    burstinessOk,
    lengthRatio,
    lengthOk,
    paragraphsOk,
    preambleFree,
    uniformRun,
    penalty,
  };
}

/** True when candidate `a` is strictly better than `b`. */
function isBetter(a: QualityEvaluation, b: QualityEvaluation): boolean {
  if (a.penalty !== b.penalty) return a.penalty < b.penalty;
  return a.burstinessAfter > b.burstinessAfter;
}

interface ChunkResult {
  text: string;
  attempts: number;
  passCount: number;
  evaluation: QualityEvaluation;
}

async function humanizeChunk(chunk: string, req: HumanizeRequest, generate: GenerateFn): Promise<ChunkResult> {
  const sampling = STRENGTH_SAMPLING[req.strength];
  const ctx: PromptContext = {
    tone: req.tone,
    strength: req.strength,
    freezeKeywords: req.freezeKeywords,
    bannedTerms: allBannedTerms(req.customBannedWords).filter(
      // Never ban something the user has asked us to freeze.
      (t) => !req.freezeKeywords.some((k) => k.toLowerCase() === t.toLowerCase()),
    ),
    preserveParagraphs: req.preserveParagraphs,
    paragraphCount: splitParagraphs(chunk).length,
    wordCount: countWords(chunk),
  };
  const sourceLengths = segmentSentences(chunk).map((s) => s.wordCount);

  // Stage 3 — Pass 1
  let draft = cleanModelOutput(
    await generate({
      system: buildRewriteSystemPrompt(ctx),
      input: buildRewriteUserMessage(chunk, sourceLengths),
      temperature: sampling.temperature,
      topP: sampling.topP,
      stage: "rewrite",
    }),
  );
  let evaluation = evaluateDraft(chunk, draft, req);
  let best = { text: draft, evaluation };
  let attempts = 1;

  // Stage 4 — quality gate & targeted refinement
  for (let retry = 0; retry < MAX_REFINEMENTS && !best.evaluation.pass; retry++) {
    draft = cleanModelOutput(
      await generate({
        system: buildRefineSystemPrompt(ctx),
        input: buildRefineUserMessage({
          original: chunk,
          draft: best.text,
          failures: best.evaluation.failures,
          draftSentenceLengths: segmentSentences(best.text).map((s) => s.wordCount),
        }),
        temperature: sampling.temperature,
        topP: sampling.topP,
        stage: "refine",
      }),
    );
    attempts++;
    evaluation = evaluateDraft(chunk, draft, req);
    if (isBetter(evaluation, best.evaluation)) best = { text: draft, evaluation };
  }

  // Stage 5 — fidelity & naturalness polish
  let passCount = 1;
  if (req.strength !== "light") {
    passCount = 2;
    const polished = cleanModelOutput(
      await generate({
        system: buildPolishSystemPrompt(ctx),
        input: buildPolishUserMessage(chunk, best.text),
        temperature: POLISH_TEMPERATURE,
        stage: "polish",
      }),
    );
    const polishedEval = evaluateDraft(chunk, polished, req);
    // Accept the polish unless it made the gate result worse.
    if (polishedEval.penalty <= best.evaluation.penalty) best = { text: polished, evaluation: polishedEval };
  }

  return { text: best.text, attempts, passCount, evaluation: best.evaluation };
}

/** Run the full pipeline. */
export async function humanize(input: HumanizeRequest, generate: GenerateFn): Promise<HumanizeResponse> {
  const req: HumanizeRequest = {
    ...input,
    text: normalizeText(input.text).trim(),
    freezeKeywords: dedupeTerms(input.freezeKeywords),
    customBannedWords: dedupeTerms(input.customBannedWords),
  };

  // Stage 1 — pre-analysis
  const metricsBefore = computeMetrics(req.text, req.customBannedWords, req.freezeKeywords);
  const clichesFound = findCliches(req.text, req.customBannedWords, req.freezeKeywords).map((c) => c.term);

  // Stage 2 — chunking (sequential to respect rate limits)
  const chunks: TextChunk[] = chunkText(req.text);
  const results: ChunkResult[] = [];
  for (const chunk of chunks) results.push(await humanizeChunk(chunk.text, req, generate));

  const humanizedText = reassembleChunks(chunks.map((c, i) => ({ text: results[i].text.trim(), joiner: c.joiner })));

  const metricsAfter = computeMetrics(humanizedText, req.customBannedWords, req.freezeKeywords);
  const clichesRemaining = findCliches(humanizedText, req.customBannedWords, req.freezeKeywords).map((c) => c.term);
  const kw = checkFrozenKeywords(req.text, humanizedText, req.freezeKeywords);
  const overall = evaluateDraft(req.text, humanizedText, req);

  return {
    humanizedText,
    metricsBefore,
    metricsAfter,
    clichesFound,
    clichesRemaining,
    frozenKeywordsPreserved: kw.preserved,
    missingKeywords: kw.missing,
    attempts: Math.max(...results.map((r) => r.attempts)),
    passCount: Math.max(...results.map((r) => r.passCount)),
    chunkCount: chunks.length,
    qualityGatePassed: overall.pass,
    failures: overall.failures,
  };
}
