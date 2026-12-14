/**
 * Pure text-analysis utilities. No Node or DOM dependencies: used by both
 * the API route (quality gate) and the browser (live counters, Rhythm View).
 */
import { AI_CLICHES, type ClicheEntry } from "./prompts";

// ---------------------------------------------------------------------------
// Normalisation & tokenisation
// ---------------------------------------------------------------------------

/** Normalise line endings and curly apostrophes without changing string length semantics we rely on. */
export function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** Words: letters/digits joined by apostrophes or hyphens; decimals like 3.5 or 1,200 count as one word. */
const WORD_RE = /[\p{L}\p{N}]+(?:(?:['’\-]|(?<=\p{N})[.,](?=\p{N}))[\p{L}\p{N}]+)*/gu;

export function countWords(text: string): number {
  return text.match(WORD_RE)?.length ?? 0;
}

export function splitParagraphs(text: string): string[] {
  return normalizeText(text)
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

// ---------------------------------------------------------------------------
// Sentence segmentation (with character offsets, for Rhythm View)
// ---------------------------------------------------------------------------

export interface SentenceSpan {
  text: string;
  start: number;
  end: number;
  wordCount: number;
}

/** Abbreviations after which a period never ends a sentence. */
const TITLE_ABBREVIATIONS = new Set([
  "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "mt", "vs", "fig", "figs", "eq", "eqs",
  "no", "nos", "vol", "pp", "approx", "dept", "est", "inc", "ltd", "co", "corp", "jan", "feb",
  "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec", "e.g", "i.e", "cf", "al",
  "ref", "refs", "ca",
]);
/** Abbreviations that may end a sentence if followed by an uppercase letter. */
const SOFT_ABBREVIATIONS = new Set(["etc", "u.s", "u.k", "a.m", "p.m"]);

function isBoundary(text: string, punctIndex: number, nextIndex: number): boolean {
  const ch = text[punctIndex];
  if (ch !== ".") return true; // ! and ? always end a sentence
  // Token immediately before the period
  const before = text.slice(0, punctIndex);
  const tokenMatch = before.match(/([\p{L}.]+)$/u);
  const token = tokenMatch ? tokenMatch[1].toLowerCase() : "";
  const nextChar = text[nextIndex] ?? "";
  if (TITLE_ABBREVIATIONS.has(token)) return false;
  // Single-letter initials such as "J. Smith"
  if (/^\p{Lu}$/u.test(tokenMatch?.[1] ?? "") && /\p{Lu}/u.test(nextChar)) return false;
  if (SOFT_ABBREVIATIONS.has(token)) return /\p{Lu}/u.test(nextChar);
  // Lowercase continuation usually means an abbreviation we don't know about
  if (/\p{Ll}/u.test(nextChar) && token.includes(".")) return false;
  return true;
}

export function segmentSentences(input: string): SentenceSpan[] {
  const text = normalizeText(input);
  const spans: SentenceSpan[] = [];
  let start = 0;

  const push = (end: number) => {
    const raw = text.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
      const s = start + lead;
      spans.push({ text: trimmed, start: s, end: s + trimmed.length, wordCount: countWords(trimmed) });
    }
  };

  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\n") {
      push(i);
      start = i + 1;
      i++;
      continue;
    }
    if (ch === "." || ch === "!" || ch === "?" || ch === "…") {
      // Consume runs of terminal punctuation and closing quotes/brackets
      let j = i + 1;
      while (j < text.length && /[.!?…"'”’)\]]/.test(text[j])) j++;
      const atEnd = j >= text.length;
      const followedBySpace = !atEnd && /\s/.test(text[j]);
      if (atEnd || followedBySpace) {
        let k = j;
        while (k < text.length && text[k] === " ") k++;
        if (atEnd || isBoundary(text, i, k)) {
          push(j);
          start = j;
          i = j;
          continue;
        }
      }
      i = j;
      continue;
    }
    i++;
  }
  push(text.length);
  return spans.filter((s) => s.wordCount > 0);
}

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Population standard deviation. */
export function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((acc, v) => acc + (v - m) ** 2, 0) / values.length);
}

/**
 * Burstiness score (0–100): the standard deviation of sentence lengths
 * normalised by the mean (coefficient of variation) × 100, capped at 100.
 * Uniform machine prose typically scores 15–30; varied human prose 45–80.
 */
export function burstinessScore(sentenceLengths: number[]): number {
  if (sentenceLengths.length < 2) return 0;
  const m = mean(sentenceLengths);
  if (m === 0) return 0;
  return Math.min(100, Math.round((stdDev(sentenceLengths) / m) * 100));
}

/** Heuristic English syllable counter. */
export function countSyllables(word: string): number {
  let w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (w.length === 0) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|[^laeiouy]ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const groups = w.match(/[aeiouy]+/g);
  return Math.max(1, groups?.length ?? 1);
}

/** Flesch–Kincaid grade level, rounded to one decimal place and clamped at 0. */
export function fleschKincaidGrade(text: string, sentenceCount?: number): number {
  const words = text.match(WORD_RE) ?? [];
  const sentences = sentenceCount ?? segmentSentences(text).length;
  if (words.length === 0 || sentences === 0) return 0;
  const syllables = words.reduce((acc, w) => acc + countSyllables(w), 0);
  const grade = 0.39 * (words.length / sentences) + 11.8 * (syllables / words.length) - 15.59;
  return Math.max(0, Math.round(grade * 10) / 10);
}

// ---------------------------------------------------------------------------
// Cliché detection
// ---------------------------------------------------------------------------

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Build a case-insensitive pattern source for a term, matching common inflections of single words. */
export function termPatternSource(term: string): string {
  const t = term.trim().toLowerCase();
  if (/^[\p{L}-]+$/u.test(t) && !t.includes(" ")) {
    const flexible = (s: string) => escapeRegex(s).replace(/\\?-/g, "[- ]?");
    if (t.length <= 3) return `\\b${flexible(t)}\\b`;
    if (t.endsWith("e")) return `\\b${flexible(t.slice(0, -1))}(?:e|es|ed|ing|ely)\\b`;
    if (/[^aeiou]y$/.test(t)) return `\\b${flexible(t.slice(0, -1))}(?:y|ies|ied|ying|ily)\\b`;
    return `\\b${flexible(t)}(?:s|es|ed|ing|ly)?\\b`;
  }
  // Phrase: flexible whitespace and apostrophes
  const body = t
    .split(/\s+/)
    .map((part) => escapeRegex(part).replace(/'/g, "['’]?"))
    .join("\\s+");
  const startB = /^[\p{L}\p{N}]/u.test(t) ? "\\b" : "";
  const endB = /[\p{L}\p{N}]$/u.test(t) ? "\\b" : "";
  return `${startB}${body}${endB}`;
}

interface CompiledTerm {
  term: string;
  regex: RegExp;
}

const compiledBuiltins: CompiledTerm[] = AI_CLICHES.map((entry: ClicheEntry) => ({
  term: entry.term,
  regex: new RegExp(entry.pattern ?? termPatternSource(entry.term), "giu"),
}));

function compileCustom(words: string[]): CompiledTerm[] {
  return dedupeTerms(words).map((w) => ({ term: w, regex: new RegExp(termPatternSource(w), "giu") }));
}

export function dedupeTerms(terms: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of terms) {
    const t = raw.trim();
    const key = t.toLowerCase();
    if (t.length === 0 || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** Labels of every built-in cliché plus custom words, for prompts. */
export function allBannedTerms(customBannedWords: string[] = []): string[] {
  return dedupeTerms([...AI_CLICHES.map((c) => c.term), ...customBannedWords]);
}

export interface ClicheMatch {
  term: string;
  count: number;
}

/** Character spans covered by frozen keywords (matches inside them are exempt from the banned list). */
function frozenSpans(text: string, frozen: string[]): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (const kw of dedupeTerms(frozen)) {
    const re = keywordRegex(kw);
    for (const m of text.matchAll(re)) spans.push([m.index, m.index + m[0].length]);
  }
  return spans;
}

/**
 * Scan text for built-in AI clichés and custom banned words.
 * Occurrences that fall inside a frozen keyword are ignored.
 */
export function findCliches(
  text: string,
  customBannedWords: string[] = [],
  freezeKeywords: string[] = [],
): ClicheMatch[] {
  // Straighten curly apostrophes (same length, so offsets stay aligned)
  const normalized = normalizeText(text).replace(/[‘’]/g, "'");
  const exempt = frozenSpans(normalized, freezeKeywords);
  const results: ClicheMatch[] = [];
  for (const { term, regex } of [...compiledBuiltins, ...compileCustom(customBannedWords)]) {
    regex.lastIndex = 0;
    let count = 0;
    for (const m of normalized.matchAll(regex)) {
      const s = m.index;
      const e = s + m[0].length;
      if (exempt.some(([fs, fe]) => s >= fs && e <= fe)) continue;
      count++;
    }
    if (count > 0) results.push({ term, count });
  }
  return results;
}

export function totalClicheCount(matches: ClicheMatch[]): number {
  return matches.reduce((a, m) => a + m.count, 0);
}

// ---------------------------------------------------------------------------
// Keyword verification
// ---------------------------------------------------------------------------

/** Case-insensitive, whitespace-flexible regex for an exact keyword/phrase. */
export function keywordRegex(keyword: string): RegExp {
  const body = keyword
    .trim()
    .split(/\s+/)
    .map(escapeRegex)
    .join("\\s+");
  const startB = /^[\p{L}\p{N}]/u.test(keyword.trim()) ? "(?<![\\p{L}\\p{N}])" : "";
  const endB = /[\p{L}\p{N}]$/u.test(keyword.trim()) ? "(?![\\p{L}\\p{N}])" : "";
  return new RegExp(`${startB}${body}${endB}`, "giu");
}

export function countKeyword(text: string, keyword: string): number {
  return [...normalizeText(text).matchAll(keywordRegex(keyword))].length;
}

export interface KeywordCheck {
  preserved: boolean;
  missing: string[];
}

/**
 * Every frozen keyword that occurs in the original must still occur in the output.
 * Keywords absent from the original are ignored (nothing to preserve).
 */
export function checkFrozenKeywords(original: string, output: string, keywords: string[]): KeywordCheck {
  const missing: string[] = [];
  for (const kw of dedupeTerms(keywords)) {
    if (countKeyword(original, kw) > 0 && countKeyword(output, kw) === 0) missing.push(kw);
  }
  return { preserved: missing.length === 0, missing };
}

// ---------------------------------------------------------------------------
// Aggregate metrics
// ---------------------------------------------------------------------------

export interface TextMetrics {
  wordCount: number;
  characterCount: number;
  sentenceCount: number;
  paragraphCount: number;
  avgSentenceLength: number;
  sentenceLengthStdDev: number;
  burstinessScore: number;
  readingGrade: number;
  clicheCount: number;
  sentenceLengths: number[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function computeMetrics(text: string, customBannedWords: string[] = [], freezeKeywords: string[] = []): TextMetrics {
  const normalized = normalizeText(text);
  const sentences = segmentSentences(normalized);
  const lengths = sentences.map((s) => s.wordCount);
  return {
    wordCount: countWords(normalized),
    characterCount: normalized.length,
    sentenceCount: sentences.length,
    paragraphCount: splitParagraphs(normalized).length,
    avgSentenceLength: round1(mean(lengths)),
    sentenceLengthStdDev: round1(stdDev(lengths)),
    burstinessScore: burstinessScore(lengths),
    readingGrade: fleschKincaidGrade(normalized, sentences.length),
    clicheCount: totalClicheCount(findCliches(normalized, customBannedWords, freezeKeywords)),
    sentenceLengths: lengths,
  };
}

/** Longest run of consecutive sentences whose lengths are all within ±tolerance of each other. */
export function longestUniformRun(lengths: number[], tolerance = 4): number {
  let best = 0;
  for (let i = 0; i < lengths.length; i++) {
    let lo = lengths[i];
    let hi = lengths[i];
    let j = i;
    while (j + 1 < lengths.length) {
      const nlo = Math.min(lo, lengths[j + 1]);
      const nhi = Math.max(hi, lengths[j + 1]);
      if (nhi - nlo > tolerance) break;
      lo = nlo;
      hi = nhi;
      j++;
    }
    best = Math.max(best, j - i + 1);
  }
  return best;
}

export type RhythmBand = "short" | "medium" | "long";

/** Short < 10 words, Medium 10–20, Long > 20. */
export function rhythmBand(wordCount: number): RhythmBand {
  if (wordCount < 10) return "short";
  if (wordCount <= 20) return "medium";
  return "long";
}

// ---------------------------------------------------------------------------
// Chunking
// ---------------------------------------------------------------------------

export interface TextChunk {
  text: string;
  /** Separator to place between this chunk and the next when reassembling. */
  joiner: string;
}

export const CHUNK_THRESHOLD_WORDS = 1200;
export const CHUNK_MAX_WORDS = 1000;

/**
 * Split long text along paragraph boundaries into chunks under `maxWords`.
 * Text at or below `threshold` words is returned as a single chunk.
 * Single paragraphs longer than `maxWords` are split on sentence boundaries.
 */
export function chunkText(
  input: string,
  maxWords = CHUNK_MAX_WORDS,
  threshold = CHUNK_THRESHOLD_WORDS,
): TextChunk[] {
  const text = normalizeText(input).trim();
  if (countWords(text) <= threshold) return [{ text, joiner: "" }];

  // Units: whole paragraphs, or sentence groups of an oversized paragraph.
  const units: TextChunk[] = [];
  for (const para of splitParagraphs(text)) {
    if (countWords(para) < maxWords) {
      units.push({ text: para, joiner: "\n\n" });
      continue;
    }
    let buf: string[] = [];
    let bufWords = 0;
    const sentences = segmentSentences(para);
    sentences.forEach((s) => {
      if (bufWords + s.wordCount >= maxWords && buf.length > 0) {
        units.push({ text: buf.join(" "), joiner: " " });
        buf = [];
        bufWords = 0;
      }
      buf.push(s.text);
      bufWords += s.wordCount;
    });
    if (buf.length > 0) units.push({ text: buf.join(" "), joiner: "\n\n" });
  }

  const chunks: TextChunk[] = [];
  let cur: TextChunk | null = null;
  let curWords = 0;
  for (const unit of units) {
    const w = countWords(unit.text);
    if (cur && curWords + w < maxWords) {
      cur.text += cur.joiner + unit.text;
      cur.joiner = unit.joiner;
      curWords += w;
    } else {
      if (cur) chunks.push(cur);
      cur = { ...unit };
      curWords = w;
    }
  }
  if (cur) chunks.push(cur);
  chunks[chunks.length - 1].joiner = "";
  return chunks;
}

export function reassembleChunks(chunks: TextChunk[]): string {
  return chunks.map((c) => c.text + c.joiner).join("");
}

// ---------------------------------------------------------------------------
// Output hygiene
// ---------------------------------------------------------------------------

const PREAMBLE_RE =
  /^\s*(?:(?:sure|certainly|of course|absolutely|okay|ok)[!,.]?\s*)?(?:here(?:'s| is| are)|below is|i(?:'ve| have) (?:rewritten|revised))\b[^\n]*?(?::|\.)\s*\n+/i;
const LEADING_ACK_RE = /^\s*(?:sure|certainly|of course|absolutely)[!.,][^\n]*\n+/i;
const TRAILING_OFFER_RE =
  /\n+\s*(?:let me know|i hope this helps|feel free to|would you like|want me to)[^\n]*\s*$/i;

/** True if the text opens with a chatbot-style preamble such as "Here is the rewritten text:". */
export function hasRoboticPreamble(text: string): boolean {
  const head = text.trimStart().slice(0, 200);
  return (
    PREAMBLE_RE.test(head + "\n") ||
    LEADING_ACK_RE.test(head) ||
    /^(?:here(?:'s| is)|below is) (?:the|a|your) (?:rewritten|revised|humani[sz]ed|updated|polished)/i.test(head)
  );
}

/** Remove code fences, chatbot preambles, wrapping quotes and trailing offers from model output. */
export function cleanModelOutput(raw: string): string {
  let t = normalizeText(raw).trim();
  const fence = t.match(/^```[\w-]*\n([\s\S]*?)\n```$/);
  if (fence) t = fence[1].trim();
  t = t.replace(/<\/?(?:source_text|rewrite|original|previous_attempt)>/g, "").trim();
  for (let i = 0; i < 2; i++) {
    t = t.replace(PREAMBLE_RE, "").replace(LEADING_ACK_RE, "").trim();
  }
  t = t.replace(TRAILING_OFFER_RE, "").trim();
  if (/^["“][\s\S]*["”]$/.test(t) && !/["“”]/.test(t.slice(1, -1))) t = t.slice(1, -1).trim();
  // Collapse 3+ newlines to a single blank line
  return t.replace(/\n{3,}/g, "\n\n");
}
