# HumanizeLab — AI Text Humanizer

Rewrites machine-sounding text so it reads like a person wrote it: varied sentence rhythm, no stock AI vocabulary, and every fact kept. Built with Next.js (App Router), TypeScript, Tailwind CSS and the Gemini Interactions API (`@google/genai`).

## Setup

```bash
npm install
cp .env.local.example .env.local   # then add your Google AI Studio key
npm run dev                        # http://localhost:3000
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | (required) | Google AI Studio key |
| `GEMINI_MODEL` | `gemini-4-hydrogen` | Model used for every pass |
| `GEMINI_THINKING_LEVEL` | `low` | `low` / `medium` / `high`, or `default` to omit. `low` is about 7× faster than the model default with equivalent rewrites |
| `RATE_LIMIT_PER_MINUTE` | `20` | Per-IP limit on `/api/humanize` |

> **Quota note:** each request makes 1–4 model calls per chunk (rewrite, up to 2 refinements, polish). On Gemini's free tier, `gemini-4-hydrogen` allows 20 requests per day, which is about 5–10 humanizations. When the quota runs out, the API returns `429` with `code: "QUOTA_EXCEEDED"` and the wait time.

## Docker

```bash
docker run -d -p 3000:3000 -e GEMINI_API_KEY=your_key talhary1/humanizelab:latest
```

The image (`linux/amd64` + `linux/arm64`) is built and pushed by GitHub Actions on every push to `main`. Tags: `latest`, `sha-<short>`, and semver tags for `v*.*.*` git tags. The container listens on `PORT` (default `3000`) and accepts the same environment variables as above.

CI needs two repository secrets: `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` (a Docker Hub access token with read/write scope).

## How the pipeline works (`POST /api/humanize`)

1. **Pre-analysis.** Word, sentence and paragraph counts; burstiness; Flesch–Kincaid grade; a scan against 70 built-in AI clichés plus your custom banned words.
2. **Chunking.** Input over 1,200 words is split along paragraph boundaries into chunks under 1,000 words, processed one after another and reassembled.
3. **Pass 1 rewrite.** Tone and strength-specific prompt. Sampling settings: light 0.7/0.9, balanced 0.9/0.95, aggressive 1.0/0.98.
4. **Quality gate.** Checks for banned terms, frozen keywords, burstiness gain (+15, or ≥ 60), word-count drift (±20%), paragraph count and preambles. On failure, up to 2 refinement calls name each failure, and the best draft is kept.
5. **Pass 2 polish.** Balanced and aggressive only. A temperature-0.3 fidelity pass against the original. It's discarded if it makes any gate result worse.

**Burstiness** is the coefficient of variation of sentence lengths × 100, capped at 100. Uniform machine prose scores 10–30; varied human prose scores 40–80.

### Request

```json
{
  "text": "…10–15,000 chars…",
  "tone": "academic | professional | casual | conversational | creative",
  "strength": "light | balanced | aggressive",
  "freezeKeywords": ["carbon quantum dots"],
  "customBannedWords": ["synergy"],
  "preserveParagraphs": true
}
```

### Response

`humanizedText`, `metricsBefore`, `metricsAfter`, `clichesFound`, `clichesRemaining`, `frozenKeywordsPreserved`, `missingKeywords`, `attempts`, `passCount`, `chunkCount`, `qualityGatePassed`, `failures`.

Errors are always JSON `{ error, code }`:

| Status | Code |
| --- | --- |
| 400 | `VALIDATION_ERROR`, `INVALID_JSON` |
| 429 | `RATE_LIMITED`, `QUOTA_EXCEEDED` |
| 500 | `MISSING_API_KEY`, `INTERNAL_ERROR` |
| 502 | `UPSTREAM_ERROR` |
| 503 | `UPSTREAM_BUSY` |

## Scripts

| Command | What it does |
| --- | --- |
| `npm test` | Vitest unit tests: metrics, cliché detection, keywords, chunking, the gate and orchestration (with a mocked model), the rate limiter, validation and retry parsing |
| `npm run typecheck` / `npm run lint` / `npm run build` | Static checks |
| `npm run verify` | End-to-end benchmark against a running server (3 samples). Set `VERIFY_ONLY=academic,long` to run a subset, or `VERIFY_EXPECT_NO_KEY=1` to assert the missing-key `500` path. Full responses go to `.verify/` |

## Layout

```
src/app/page.tsx                  workspace UI
src/app/api/humanize/route.ts     validation, rate limit, error mapping
src/lib/humanize-pipeline.ts      5-stage pipeline + quality gate (model injected → testable)
src/lib/gemini.ts                 ai.interactions.create wrapper, backoff, quota detection
src/lib/prompts.ts                prompts, tone profiles, cliché dictionary
src/lib/text-metrics.ts           pure metrics/segmentation/chunking (shared client + server)
src/lib/{schema,rate-limit,retry,history}.ts
src/components/                   ControlBar, EditorPane, MetricsBar, HistoryDrawer
scripts/verify-pipeline.ts        live benchmark
```

The pattern taxonomy in the rewrite prompt is adapted from [blader/humanizer](https://github.com/blader/humanizer) (MIT), which draws on Wikipedia's "Signs of AI writing".
