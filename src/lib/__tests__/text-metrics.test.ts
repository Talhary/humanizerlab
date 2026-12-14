import { describe, expect, it } from "vitest";
import {
  AI_CLICHES,
  buildRewriteSystemPrompt,
  SAMPLE_AI_TEXT,
} from "../prompts";
import {
  burstinessScore,
  checkFrozenKeywords,
  chunkText,
  cleanModelOutput,
  computeMetrics,
  countSyllables,
  countWords,
  findCliches,
  fleschKincaidGrade,
  hasRoboticPreamble,
  longestUniformRun,
  reassembleChunks,
  rhythmBand,
  segmentSentences,
  splitParagraphs,
  stdDev,
} from "../text-metrics";
import { burstinessImproved, evaluateDraft, humanize, type GenerateFn } from "../humanize-pipeline";
import { createRateLimiter } from "../rate-limit";
import { humanizeSchema } from "../schema";
import { backoffDelayMs, formatDuration, parseRetryDelayMs } from "../retry";

describe("tokenisation", () => {
  it("counts words including contractions, hyphenated words and numbers", () => {
    expect(countWords("It's a well-known fact that 3.5 kg isn't light.")).toBe(9);
    expect(countWords("   ")).toBe(0);
  });

  it("splits paragraphs on blank lines and normalises CRLF", () => {
    expect(splitParagraphs("One.\r\n\r\nTwo.\n\n\n  \nThree.")).toEqual(["One.", "Two.", "Three."]);
  });
});

describe("sentence segmentation", () => {
  it("splits on terminal punctuation and keeps offsets", () => {
    const text = "Short one. This is a second sentence! Is this third?";
    const spans = segmentSentences(text);
    expect(spans.map((s) => s.text)).toEqual(["Short one.", "This is a second sentence!", "Is this third?"]);
    for (const s of spans) expect(text.slice(s.start, s.end)).toBe(s.text);
    expect(spans.map((s) => s.wordCount)).toEqual([2, 5, 3]);
  });

  it("does not split on common abbreviations, initials or decimals", () => {
    const spans = segmentSentences("Dr. Smith met J. Doe at 3.5 p.m. on Friday. They talked, e.g. about data.");
    expect(spans).toHaveLength(2);
  });

  it("treats line breaks as boundaries (headings, list items)", () => {
    expect(segmentSentences("Heading\nBody text here.")).toHaveLength(2);
  });

  it("handles closing quotes after punctuation", () => {
    const spans = segmentSentences('He said "stop." Then he left.');
    expect(spans).toHaveLength(2);
  });
});

describe("statistics", () => {
  it("computes population standard deviation", () => {
    expect(stdDev([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2);
    expect(stdDev([5])).toBe(0);
  });

  it("scores uniform text low and varied text high", () => {
    expect(burstinessScore([15, 15, 15, 15])).toBe(0);
    expect(burstinessScore([4, 25, 6, 22, 5, 28])).toBeGreaterThan(60);
    expect(burstinessScore([10])).toBe(0);
  });

  it("caps burstiness at 100", () => {
    expect(burstinessScore([1, 1, 1, 100])).toBe(100);
  });

  it("burstiness is scale-invariant (normalised by mean)", () => {
    expect(burstinessScore([5, 10, 15])).toBe(burstinessScore([10, 20, 30]));
  });

  it("counts syllables heuristically", () => {
    expect(countSyllables("cat")).toBe(1);
    expect(countSyllables("table")).toBe(2);
    expect(countSyllables("beautiful")).toBe(3);
    expect(countSyllables("synthesis")).toBe(3);
  });

  it("computes a higher Flesch-Kincaid grade for denser text", () => {
    const simple = fleschKincaidGrade("The cat sat. The dog ran. We had fun.");
    const dense = fleschKincaidGrade(
      "Hydrothermal synthesis of carbon quantum dots necessitates meticulous optimization of precursor concentration, reaction temperature, and residence duration.",
    );
    expect(dense).toBeGreaterThan(simple);
    expect(simple).toBeGreaterThanOrEqual(0);
  });

  it("finds the longest run of similar-length sentences", () => {
    expect(longestUniformRun([12, 13, 14, 15, 30, 5])).toBe(4);
    expect(longestUniformRun([5, 20, 6, 22])).toBe(1);
    expect(longestUniformRun([])).toBe(0);
  });

  it("assigns rhythm bands", () => {
    expect(rhythmBand(9)).toBe("short");
    expect(rhythmBand(10)).toBe("medium");
    expect(rhythmBand(20)).toBe("medium");
    expect(rhythmBand(21)).toBe("long");
  });

  it("aggregates metrics", () => {
    const m = computeMetrics("First sentence here. Second one.\n\nNew paragraph now.");
    expect(m.wordCount).toBe(8);
    expect(m.sentenceCount).toBe(3);
    expect(m.paragraphCount).toBe(2);
    expect(m.sentenceLengths).toEqual([3, 2, 3]);
    expect(m.avgSentenceLength).toBeCloseTo(2.7, 1);
  });
});

describe("cliché detection", () => {
  it("has a dictionary of 50+ entries", () => {
    expect(AI_CLICHES.length).toBeGreaterThanOrEqual(50);
  });

  it("detects single words with inflections, case-insensitively", () => {
    const terms = findCliches("We Delved into it, leveraging data that underscores the point.").map((c) => c.term);
    expect(terms).toEqual(expect.arrayContaining(["delve", "leverage", "underscore"]));
  });

  it("detects multi-word phrases with curly apostrophes", () => {
    const terms = findCliches("In today’s fast-paced world, it is important to note the change.").map((c) => c.term);
    expect(terms).toEqual(expect.arrayContaining(["in today's fast-paced world", "it is important to note"]));
  });

  it("counts repeated occurrences", () => {
    const m = findCliches("Crucial. Crucially, this is crucial.").find((c) => c.term === "crucial");
    expect(m?.count).toBe(3);
  });

  it("does not flag substrings of unrelated words", () => {
    expect(findCliches("The realmente word and the fosterling idea.")).toEqual([]);
  });

  it("detects custom banned words", () => {
    expect(findCliches("This is very synergistic and very nice.", ["very"]).map((c) => c.term)).toContain("very");
  });

  it("exempts clichés inside frozen keywords", () => {
    const text = "The Leverage Ratio rose. We leverage tools.";
    const m = findCliches(text, [], ["Leverage Ratio"]).find((c) => c.term === "leverage");
    expect(m?.count).toBe(1);
  });

  it("detects many clichés in the sample AI text", () => {
    expect(findCliches(SAMPLE_AI_TEXT).length).toBeGreaterThanOrEqual(10);
  });

  it("finds nothing in plain human prose", () => {
    expect(findCliches("I fixed the bike chain this morning. It took ten minutes and a lot of grease.")).toEqual([]);
  });
});

describe("frozen keyword verification", () => {
  const original = "We used hydrothermal synthesis to make carbon quantum dots.";

  it("passes when every keyword survives (case-insensitive)", () => {
    const out = "Carbon quantum dots came from hydrothermal synthesis.";
    expect(checkFrozenKeywords(original, out, ["hydrothermal synthesis", "carbon quantum dots"])).toEqual({
      preserved: true,
      missing: [],
    });
  });

  it("reports dropped or altered keywords", () => {
    const out = "We used a hydrothermal method to make carbon quantum-dots.";
    expect(checkFrozenKeywords(original, out, ["hydrothermal synthesis", "carbon quantum dots"]).missing).toEqual([
      "hydrothermal synthesis",
      "carbon quantum dots",
    ]);
  });

  it("requires whole-word matches", () => {
    expect(checkFrozenKeywords("LC3 is a marker.", "LC3B is a marker.", ["LC3"]).preserved).toBe(false);
  });

  it("ignores keywords absent from the original", () => {
    expect(checkFrozenKeywords(original, "Anything.", ["graphene"]).preserved).toBe(true);
  });
});

describe("chunking", () => {
  const para = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `${tag}${i}`).join(" ") + ".";

  it("returns a single chunk at or below the threshold", () => {
    const text = [para(400, "a"), para(400, "b"), para(400, "c")].join("\n\n");
    expect(countWords(text)).toBe(1200);
    expect(chunkText(text)).toHaveLength(1);
  });

  it("splits long text along paragraph boundaries into chunks under 1,000 words", () => {
    const paras = Array.from({ length: 8 }, (_, i) => para(300, `p${i}x`));
    const text = paras.join("\n\n");
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(countWords(c.text)).toBeLessThan(1000);
    // No paragraph is split across chunks
    for (const p of paras) expect(chunks.some((c) => c.text.includes(p))).toBe(true);
    expect(reassembleChunks(chunks)).toBe(text);
  });

  it("splits an oversized single paragraph on sentence boundaries and reassembles losslessly", () => {
    const sentences = Array.from({ length: 150 }, (_, i) => `Sentence number ${i} has exactly seven words here.`);
    const big = sentences.join(" ");
    const text = `${big}\n\nA short closing paragraph.`;
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(countWords(c.text)).toBeLessThan(1000);
    expect(reassembleChunks(chunks)).toBe(text);
  });
});

describe("output hygiene", () => {
  it("detects and strips robotic preambles, fences and sign-offs", () => {
    const raw = "Here is the rewritten text:\n\n```\nThe actual text.\n```";
    expect(hasRoboticPreamble(raw)).toBe(true);
    expect(cleanModelOutput("Sure! Here's the rewritten version:\n\nThe actual text.\n\nLet me know if you need changes.")).toBe(
      "The actual text.",
    );
    expect(cleanModelOutput("```text\nBody.\n```")).toBe("Body.");
  });

  it("leaves normal text untouched", () => {
    const t = "Here in Lisbon, the trams are old. They still run.";
    expect(hasRoboticPreamble(t)).toBe(false);
    expect(cleanModelOutput(t)).toBe(t);
  });
});

describe("prompts", () => {
  it("includes banned terms, frozen terms and the length guard", () => {
    const p = buildRewriteSystemPrompt({
      tone: "academic",
      strength: "balanced",
      freezeKeywords: ["LC3"],
      bannedTerms: ["delve", "crucial"],
      preserveParagraphs: true,
      paragraphCount: 2,
      wordCount: 100,
    });
    expect(p).toContain("delve, crucial");
    expect(p).toContain('"LC3"');
    expect(p).toContain("between 88 and 112 words");
    expect(p).toContain("Keep exactly 2 paragraphs");
  });
});

describe("quality gate", () => {
  const original =
    "The system processes requests in a consistent manner every day. The team monitors the results with careful attention always. The data shows a steady improvement across all regions. The approach remains effective for the foreseeable future now.";
  const req = { freezeKeywords: [], customBannedWords: [], preserveParagraphs: true };

  it("fails uniform, cliché-laden drafts with specific messages", () => {
    const draft =
      "The system handles requests in a crucial manner every single day. The team checks the results with great care and attention. The data shows steady gains across every single region now. The method stays effective for the foreseeable future too.";
    const e = evaluateDraft(original, draft, req);
    expect(e.pass).toBe(false);
    expect(e.clichesRemaining).toContain("crucial");
    expect(e.burstinessOk).toBe(false);
    expect(e.failures.join(" ")).toMatch(/crucial/);
  });

  it("passes a varied, clean draft", () => {
    const draft =
      "Requests get processed daily. The team watches the results closely, comparing each region against the last cycle so that any slip shows up before it spreads. Gains are steady everywhere. And for the foreseeable future, the approach still works.";
    const e = evaluateDraft(original, draft, req);
    expect(e.failures).toEqual([]);
    expect(e.pass).toBe(true);
  });

  it("burstiness rule accepts +15 gain or reaching 60", () => {
    expect(burstinessImproved(20, 35)).toBe(true);
    expect(burstinessImproved(20, 34)).toBe(false);
    expect(burstinessImproved(55, 62)).toBe(true);
    expect(burstinessImproved(70, 65)).toBe(false);
  });
});

describe("pipeline orchestration (mocked model)", () => {
  const input = {
    text: "It is crucial to note the results. The team will leverage new tools in the lab. The data shows a clear upward trend overall. The plan continues next year as scheduled.",
    tone: "professional" as const,
    strength: "balanced" as const,
    freezeKeywords: ["the lab"],
    customBannedWords: [],
    preserveParagraphs: true,
  };
  const good =
    "Note the results. The team will bring new tools into the lab, which should speed up every test cycle we run from here on out. The data trends upward. The plan continues next year, on schedule.";

  it("retries with targeted feedback, then polishes", async () => {
    const calls: Array<{ stage: string; input: string }> = [];
    const generate: GenerateFn = async ({ stage, input: msg }) => {
      calls.push({ stage, input: msg });
      if (stage === "rewrite") return "Here is the rewritten text:\n\nIt is crucial to note results. The team will leverage tools in a lab.";
      return good;
    };
    const res = await humanize(input, generate);
    expect(calls.map((c) => c.stage)).toEqual(["rewrite", "refine", "polish"]);
    expect(calls[1].input).toMatch(/crucial/);
    expect(calls[1].input).toMatch(/the lab/);
    expect(res.attempts).toBe(2);
    expect(res.passCount).toBe(2);
    expect(res.clichesRemaining).toEqual([]);
    expect(res.frozenKeywordsPreserved).toBe(true);
    expect(res.clichesFound).toEqual(expect.arrayContaining(["crucial", "leverage", "it is important to note"]));
    expect(res.humanizedText).toBe(good);
    expect(res.qualityGatePassed).toBe(true);
  });

  it("skips the polish pass for light strength and keeps the best draft", async () => {
    const stages: string[] = [];
    const res = await humanize({ ...input, strength: "light" }, async ({ stage }) => {
      stages.push(stage);
      return good;
    });
    expect(stages).toEqual(["rewrite"]);
    expect(res.passCount).toBe(1);
    expect(res.attempts).toBe(1);
  });

  it("stops after MAX_REFINEMENTS retries and returns the least-bad draft", async () => {
    let n = 0;
    const res = await humanize({ ...input, strength: "light" }, async () => {
      n++;
      return n === 2 ? good.replace("Note", "Crucially, note") : "It is crucial to leverage. Crucial crucial crucial.";
    });
    expect(n).toBe(3);
    expect(res.attempts).toBe(3);
    expect(res.humanizedText).toContain("Crucially, note");
  });

  it("rejects a polish pass that reintroduces problems", async () => {
    const res = await humanize(input, async ({ stage }) => (stage === "polish" ? "Moreover, it is crucial." : good));
    expect(res.humanizedText).toBe(good);
  });
});

describe("rate limiter", () => {
  it("allows up to the limit per window, then blocks", () => {
    const rl = createRateLimiter({ limit: 3, windowMs: 1000 });
    expect([0, 1, 2].map((t) => rl.check("ip", t).allowed)).toEqual([true, true, true]);
    const blocked = rl.check("ip", 500);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(500);
    expect(rl.check("other", 500).allowed).toBe(true);
    expect(rl.check("ip", 1001).allowed).toBe(true);
  });
});

describe("request validation", () => {
  it("applies defaults and accepts valid input", () => {
    const r = humanizeSchema.parse({ text: "Long enough text.", tone: "casual", strength: "light" });
    expect(r).toMatchObject({ freezeKeywords: [], customBannedWords: [], preserveParagraphs: true });
  });

  it("rejects short text, bad enums and oversized input", () => {
    expect(humanizeSchema.safeParse({ text: "short", tone: "casual", strength: "light" }).success).toBe(false);
    expect(humanizeSchema.safeParse({ text: "Long enough text.", tone: "pirate", strength: "light" }).success).toBe(false);
    expect(
      humanizeSchema.safeParse({ text: "x".repeat(15_001), tone: "casual", strength: "light" }).success,
    ).toBe(false);
  });
});

describe("retry hints", () => {
  it("parses Gemini quota messages and RetryInfo", () => {
    expect(parseRetryDelayMs("Rate limit exceeded. Please retry in 43m21s or upgrade")).toBe(2_601_000);
    expect(parseRetryDelayMs("Please retry in 12.5s.")).toBe(12_500);
    expect(parseRetryDelayMs('{"@type":"RetryInfo","retryDelay":"7s"}')).toBe(7000);
    expect(parseRetryDelayMs("Service unavailable")).toBeUndefined();
  });

  it("backs off exponentially with bounded jitter", () => {
    expect(backoffDelayMs(0, () => 0)).toBe(1000);
    expect(backoffDelayMs(2, () => 1)).toBe(6000);
    expect(backoffDelayMs(10, () => 1)).toBe(20_000);
  });

  it("formats durations", () => {
    expect(formatDuration(2_601_000)).toBe("44 min");
    expect(formatDuration(5_000)).toBe("5 s");
    expect(formatDuration(3_900_000)).toBe("1 h 5 min");
  });
});
