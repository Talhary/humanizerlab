/**
 * End-to-end quality benchmark for POST /api/humanize.
 *
 *   npm run dev            # in another terminal
 *   npm run verify         # or: npx tsx scripts/verify-pipeline.ts [url]
 *
 * Env:
 *   VERIFY_URL            endpoint (default http://localhost:3000/api/humanize)
 *   VERIFY_ONLY           comma-separated sample ids to run (e.g. "academic,long")
 *   VERIFY_EXPECT_NO_KEY  "1" to assert the clean missing-key 500 response instead of running samples
 *
 * Exits non-zero if any check fails. Full responses are written to .verify/.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findCliches } from "../src/lib/text-metrics";

const URL_ = process.argv[2] ?? process.env.VERIFY_URL ?? "http://localhost:3000/api/humanize";
const OUT_DIR = join(process.cwd(), ".verify");
const REQUEST_TIMEOUT_MS = 600_000;

interface Sample {
  id: string;
  name: string;
  body: {
    text: string;
    tone: string;
    strength: string;
    freezeKeywords?: string[];
    customBannedWords?: string[];
    preserveParagraphs?: boolean;
  };
}

const ACADEMIC = `In the realm of nanomaterials research, carbon quantum dots have emerged as a pivotal class of fluorescent nanoparticles with a myriad of applications. It is important to note that hydrothermal synthesis serves as a cornerstone method for producing these materials in a cost-effective and environmentally benign manner. Furthermore, the intricate interplay between precursor composition, reaction temperature, and reaction duration plays a crucial role in determining the optical properties of the resulting particles. Moreover, researchers have leveraged citric acid and urea as precursors to achieve quantum yields exceeding 40 percent. This remarkable achievement underscores the transformative potential of carbon quantum dots in bioimaging, sensing, and optoelectronic devices. Additionally, the surface functional groups introduced during hydrothermal synthesis foster excellent water solubility and biocompatibility. These multifaceted properties make the particles a beacon of hope for next-generation diagnostic tools. However, it is worth noting that batch-to-batch reproducibility remains a paramount challenge that must be addressed. In conclusion, a deeper understanding of the formation mechanism will unlock the full potential of this cutting-edge technology and pave the way for its seamless integration into commercial applications.`;

const PROFESSIONAL = `Remote work has changed how modern companies think about their office space needs. Many teams now spend only two or three days each week in the office. This shift has created new challenges for managers who want to keep teams connected. Communication tools help, but they cannot fully replace casual conversations in the hallway. Some companies have responded by redesigning offices around collaboration instead of desks. Others have reduced their real estate footprint to save money on monthly rent costs. Employees generally report higher satisfaction when they have flexibility in their weekly schedules. However, newer employees often say they miss the mentoring that happens in person. Leaders should think carefully about which activities truly benefit from being together. A clear policy that explains the purpose of office days tends to work best. Teams that plan their in-person time around specific goals see better results overall. The future of work will likely continue to be a mix of remote and office time.`;

const LONG = `In today's fast-paced world, personal finance has become more important than ever before. Many young adults finish school without a clear understanding of how money really works. They often take on debt before they know how interest rates affect their long-term financial health. This lack of knowledge can lead to stress, poor decisions, and missed opportunities for building wealth. Fortunately, the basic principles of managing money are simple enough for anyone to learn. With a little time and effort, most people can build habits that will serve them well for decades. The key is to start early and stay consistent with a few proven strategies. In this guide, we will walk through the essential steps that every beginner should know. We will cover budgeting, emergency savings, debt repayment, investing, and retirement planning in detail. Each section builds on the last, so it is helpful to read them in order from start to finish.

The first step in managing money is creating a realistic budget that reflects your actual spending. A budget is simply a plan that tells your money where to go each month. Start by listing your monthly income after taxes, including any side jobs or freelance work you do. Next, write down your fixed expenses such as rent, utilities, insurance, and loan payments. Then track your variable spending on things like groceries, dining out, and entertainment for one month. Many people are surprised to discover how much they spend on small purchases that add up quickly. A popular approach is the 50/30/20 rule, which divides income into needs, wants, and savings. Under this rule, 50 percent goes to needs, 30 percent to wants, and 20 percent to savings. You do not have to follow the rule exactly, but it provides a useful starting point for planning. The most important thing is to review your budget regularly and adjust it when your situation changes.

Once you have a budget, the next priority is building an emergency fund for unexpected expenses. Life is full of surprises, such as car repairs, medical bills, or a sudden loss of income from work. Without savings, these events often force people to rely on credit cards with very high interest rates. Most financial experts recommend saving three to six months of essential living expenses in a separate account. This may sound like a lot, but you can build the fund gradually over time with small deposits. Even setting aside 25 dollars per week adds up to 1,300 dollars over the course of a single year. Keep the money in a high-yield savings account so that it earns some interest while remaining easy to access. Avoid investing your emergency fund in stocks, because the market can drop right when you need the money most. Treat this fund as insurance rather than as an investment that needs to grow quickly. Having this cushion will give you peace of mind and protect the rest of your financial plan from disruption.

With an emergency fund in place, you can focus on paying down any high-interest debt that you carry. Credit card debt is especially harmful because interest rates often exceed 20 percent per year on unpaid balances. There are two common strategies for repaying debt, known as the avalanche method and the snowball method. The avalanche method focuses on paying off the debt with the highest interest rate first to save the most money. The snowball method focuses on paying off the smallest balance first to build motivation through quick wins. Both methods work well as long as you continue making at least the minimum payment on every other debt. Choose the approach that best fits your personality and makes it easier for you to stay consistent. You should also avoid taking on new debt while you are working hard to pay off your existing balances. If possible, contact your lenders to ask about lower interest rates or hardship programs that might be available. Every dollar of debt you eliminate frees up more money for saving and investing in the future.

After your high-interest debt is under control, you can begin investing to grow your wealth over the long term. Investing allows your money to benefit from compound growth, where earnings generate additional earnings over time. For most beginners, low-cost index funds are a simple and effective way to start building a diversified portfolio. An index fund holds a broad collection of stocks, which reduces the risk of relying on any single company. Historically, the stock market has returned an average of about 7 percent per year after adjusting for inflation. However, prices can rise and fall sharply in the short term, so investing requires patience and a long time horizon. Avoid trying to time the market by buying and selling based on news headlines or short-term predictions. Instead, consider investing a fixed amount every month, which is a strategy known as dollar-cost averaging. This approach reduces the impact of volatility and helps you build the habit of investing consistently over the years. Remember to keep your fees low, because high fees can quietly reduce your returns over several decades.

Another important part of a strong financial plan is protecting yourself with the right insurance coverage. Insurance transfers the risk of a large financial loss from you to an insurance company in exchange for regular payments. Health insurance is the most important policy for most people, because a single hospital stay can cost tens of thousands of dollars. If other people depend on your income, term life insurance can provide for them if something happens to you unexpectedly. Term policies are usually much cheaper than whole life policies and are sufficient for the needs of most young families. Disability insurance is often overlooked, but it replaces part of your income if an illness or injury prevents you from working. Renters and homeowners should also carry property insurance to cover theft, fire, and other damage to their belongings. When choosing a policy, compare deductibles, coverage limits, and monthly premiums rather than focusing only on the lowest price. Review your coverage every year or after major life events such as marriage, the birth of a child, or buying a home. The right insurance will not make you rich, but it can prevent a single bad event from erasing years of careful saving.

Finally, it is essential to plan for retirement as early as possible in your working life. Many employers offer retirement accounts with matching contributions, which are essentially free money for your future. If your employer offers a match, try to contribute at least enough to receive the full matching amount each year. Retirement accounts also offer valuable tax advantages that can significantly increase your savings over time. Starting at age 25 instead of age 35 can result in a dramatically larger balance by the time you retire. This difference is driven by the power of compound growth over the additional ten years of investing. As your income grows, try to increase your contribution rate by one or two percent each year. Review your investment choices periodically to make sure they still match your goals and your tolerance for risk. Building wealth is not about getting rich quickly but about making steady progress over many years of effort. By following these steps, you can take control of your finances and build a secure future for yourself and your family.`;

const SAMPLES: Sample[] = [
  {
    id: "academic",
    name: "Academic (heavy clichés + 2 frozen keywords)",
    body: {
      text: ACADEMIC,
      tone: "academic",
      strength: "balanced",
      freezeKeywords: ["hydrothermal synthesis", "carbon quantum dots"],
      preserveParagraphs: true,
    },
  },
  {
    id: "professional",
    name: "Professional/Blog (uniform sentence lengths)",
    body: { text: PROFESSIONAL, tone: "professional", strength: "aggressive", preserveParagraphs: true },
  },
  {
    id: "long",
    name: "Multi-paragraph long (paragraph preservation + chunking)",
    body: {
      text: LONG,
      tone: "conversational",
      strength: "balanced",
      freezeKeywords: ["50/30/20 rule", "dollar-cost averaging"],
      preserveParagraphs: true,
    },
  },
];

// Independent checks (deliberately not reusing the app's preamble detector)
const PREAMBLE_PATTERNS = [
  /^\s*here(?:'s| is| are)\b/i,
  /^\s*(?:sure|certainly|of course|absolutely)\b/i,
  /^\s*below is\b/i,
  /^\s*(?:rewritten|revised|humani[sz]ed) (?:text|version)\s*:/i,
  /^\s*i(?:'ve| have) (?:rewritten|revised)/i,
  /```/,
];
const wordCount = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const paragraphCount = (s: string) => s.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n+/).filter((p) => p.trim()).length;

interface Check {
  name: string;
  pass: boolean;
  detail: string;
}

async function post(body: unknown): Promise<{ status: number; json: unknown; ms: number; raw: string }> {
  const t = Date.now();
  const res = await fetch(URL_, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const raw = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(raw);
  } catch {
    /* leave null */
  }
  return { status: res.status, json, ms: Date.now() - t, raw };
}

function print(title: string, checks: Check[]) {
  console.log(`\n${title}`);
  for (const c of checks) console.log(`  ${c.pass ? "✅" : "❌"} ${c.name.padEnd(34)} ${c.detail}`);
}

async function verifyErrorHandling(): Promise<boolean> {
  const checks: Check[] = [];
  const bad = await post({ text: "short", tone: "pirate", strength: "light" });
  const badJson = bad.json as { code?: string; error?: string } | null;
  checks.push({
    name: "Invalid body → 400 JSON",
    pass: bad.status === 400 && badJson?.code === "VALIDATION_ERROR" && typeof badJson.error === "string",
    detail: `status ${bad.status}, code ${badJson?.code}, "${badJson?.error}"`,
  });
  const res = await fetch(URL_, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{not json" });
  const j = (await res.json().catch(() => null)) as { code?: string } | null;
  checks.push({ name: "Malformed JSON → 400 JSON", pass: res.status === 400 && j?.code === "INVALID_JSON", detail: `status ${res.status}` });
  print("Error handling", checks);
  return checks.every((c) => c.pass);
}

async function verifyMissingKey(): Promise<boolean> {
  const r = await post({ text: "This is a perfectly valid input text.", tone: "casual", strength: "light" });
  const j = r.json as { code?: string; error?: string } | null;
  const checks: Check[] = [
    {
      name: "Missing key → clean 500 JSON",
      pass: r.status === 500 && j?.code === "MISSING_API_KEY" && typeof j.error === "string",
      detail: `status ${r.status}, ${r.raw.slice(0, 160)}`,
    },
  ];
  print("Missing API key", checks);
  return checks.every((c) => c.pass);
}

async function verifySample(sample: Sample): Promise<boolean> {
  process.stdout.write(`\n▶ ${sample.name} — ${wordCount(sample.body.text)} words, tone=${sample.body.tone}, strength=${sample.body.strength} … `);
  const r = await post(sample.body);
  console.log(`${(r.ms / 1000).toFixed(1)}s`);
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, `${sample.id}.json`), JSON.stringify({ request: sample.body, status: r.status, response: r.json ?? r.raw }, null, 2));

  const checks: Check[] = [];
  const ok = r.status === 200 && r.json !== null && typeof (r.json as { humanizedText?: unknown }).humanizedText === "string";
  checks.push({ name: "HTTP 200 + valid JSON", pass: ok, detail: ok ? "" : `status ${r.status}: ${r.raw.slice(0, 200)}` });
  if (!ok) {
    print(`  Results`, checks);
    return false;
  }
  const d = r.json as {
    humanizedText: string;
    metricsBefore: { burstinessScore: number; wordCount: number };
    metricsAfter: { burstinessScore: number; wordCount: number };
    clichesFound: string[];
    clichesRemaining: string[];
    frozenKeywordsPreserved: boolean;
    attempts: number;
    passCount: number;
    chunkCount?: number;
  };
  const out = d.humanizedText;

  const recount = findCliches(out, sample.body.customBannedWords, sample.body.freezeKeywords).map((c) => c.term);
  checks.push({
    name: "clichesRemaining.length === 0",
    pass: d.clichesRemaining.length === 0 && recount.length === 0,
    detail: `found ${d.clichesFound.length} → remaining ${d.clichesRemaining.length}${
      d.clichesRemaining.length || recount.length ? ` [${[...new Set([...d.clichesRemaining, ...recount])].join(", ")}]` : ""
    }`,
  });

  // Independent frozen-keyword check: exact phrase, case-insensitive
  const missing = (sample.body.freezeKeywords ?? []).filter((k) => !out.toLowerCase().includes(k.toLowerCase()));
  checks.push({
    name: "frozenKeywordsPreserved === true",
    pass: d.frozenKeywordsPreserved === true && missing.length === 0,
    detail: missing.length ? `missing: ${missing.join(", ")}` : `${(sample.body.freezeKeywords ?? []).length} keyword(s) intact`,
  });

  const b0 = d.metricsBefore.burstinessScore;
  const b1 = d.metricsAfter.burstinessScore;
  checks.push({
    name: "Burstiness +15 (or ≥ 60)",
    pass: b1 - b0 >= 15 || b1 >= 60,
    detail: `${b0} → ${b1} (${b1 - b0 >= 0 ? "+" : ""}${b1 - b0})`,
  });

  const w0 = wordCount(sample.body.text);
  const w1 = wordCount(out);
  const drift = (w1 - w0) / w0;
  checks.push({
    name: "Word count within ±20%",
    pass: Math.abs(drift) <= 0.2,
    detail: `${w0} → ${w1} (${drift >= 0 ? "+" : ""}${(drift * 100).toFixed(1)}%)`,
  });

  const preamble = PREAMBLE_PATTERNS.find((p) => p.test(out));
  checks.push({ name: "No robotic preamble", pass: !preamble, detail: preamble ? `matched ${preamble} → "${out.slice(0, 60)}"` : `starts "${out.slice(0, 50)}…"` });

  if (sample.body.preserveParagraphs) {
    const p0 = paragraphCount(sample.body.text);
    const p1 = paragraphCount(out);
    checks.push({ name: "Paragraph count preserved", pass: p0 === p1, detail: `${p0} → ${p1}` });
  }

  console.log(`  attempts=${d.attempts} passCount=${d.passCount} chunks=${d.chunkCount ?? 1}`);
  print("  Results", checks);
  return checks.every((c) => c.pass);
}

async function main() {
  console.log(`HumanizeLab pipeline verification → ${URL_}`);
  try {
    await fetch(URL_, { method: "OPTIONS", signal: AbortSignal.timeout(10_000) });
  } catch {
    console.error(`\nCannot reach ${URL_}. Start the server first (npm run dev).`);
    process.exitCode = 2;
    return;
  }

  if (process.env.VERIFY_EXPECT_NO_KEY === "1") {
    const ok = (await verifyErrorHandling()) && (await verifyMissingKey());
    console.log(ok ? "\nALL CHECKS PASSED" : "\nSOME CHECKS FAILED");
    process.exitCode = ok ? 0 : 1;
    return;
  }

  const only = process.env.VERIFY_ONLY?.split(",").map((s) => s.trim());
  const samples = only ? SAMPLES.filter((s) => only.includes(s.id)) : SAMPLES;

  const results: Array<[string, boolean]> = [["error-handling", await verifyErrorHandling()]];
  for (const s of samples) {
    try {
      results.push([s.id, await verifySample(s)]);
    } catch (e) {
      console.log(`  ❌ request failed: ${(e as Error).message}`);
      results.push([s.id, false]);
    }
  }

  console.log("\nSummary");
  for (const [id, pass] of results) console.log(`  ${pass ? "PASS" : "FAIL"}  ${id}`);
  const allPass = results.every(([, p]) => p);
  console.log(allPass ? "\nALL CHECKS PASSED" : "\nSOME CHECKS FAILED");
  // Set exitCode instead of calling process.exit(): exiting with open sockets trips a libuv assertion on Windows.
  process.exitCode = allPass ? 0 : 1;
}

void main();
