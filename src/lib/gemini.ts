import "server-only";
import { GoogleGenAI } from "@google/genai";
import { MAX_HONORED_RETRY_MS, backoffDelayMs, formatDuration, parseRetryDelayMs } from "./retry";

export const DEFAULT_MODEL = "gemini-4-hydrogen";

/** Thrown when GEMINI_API_KEY is not configured. */
export class MissingApiKeyError extends Error {
  readonly code = "MISSING_API_KEY";
  constructor() {
    super("GEMINI_API_KEY is not set. Add it to .env.local and restart the server.");
    this.name = "MissingApiKeyError";
  }
}

/** Thrown when the model call fails after all retries, or returns no text. */
export class GeminiError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "GeminiError";
    this.status = status;
  }
}

/** Thrown when the API key's quota is exhausted for longer than we can wait in one request. */
export class QuotaExceededError extends GeminiError {
  readonly code = "QUOTA_EXCEEDED";
  readonly retryAfterMs?: number;
  constructor(model: string, retryAfterMs?: number) {
    super(
      `Gemini API quota exhausted for model "${model}".` +
        (retryAfterMs ? ` Try again in about ${formatDuration(retryAfterMs)},` : " Try again later,") +
        " or switch GEMINI_MODEL / upgrade your Google AI Studio tier.",
      429,
    );
    this.name = "QuotaExceededError";
    this.retryAfterMs = retryAfterMs;
  }
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | null = null;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new MissingApiKeyError();
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({ apiKey });
    cachedKey = apiKey;
  }
  return cachedClient;
}

export function getModelName(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
}

export interface GenerateOptions {
  system: string;
  input: string;
  temperature: number;
  topP?: number;
  /** Per-attempt timeout. */
  timeoutMs?: number;
  /** Number of retries after the first attempt for retryable failures. */
  maxRetries?: number;
  signal?: AbortSignal;
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

function statusOf(err: unknown): number | undefined {
  if (err && typeof err === "object") {
    const e = err as { status?: unknown; statusCode?: unknown };
    if (typeof e.status === "number") return e.status;
    if (typeof e.statusCode === "number") return e.statusCode;
  }
  return undefined;
}

function errorText(err: unknown): string {
  if (!err || typeof err !== "object") return String(err);
  const e = err as { message?: unknown; body?: unknown };
  return [e.message, e.body].filter((x) => typeof x === "string").join("\n");
}

function isRetryable(err: unknown): boolean {
  if (err instanceof MissingApiKeyError) return false;
  const status = statusOf(err);
  if (status !== undefined) return RETRYABLE_STATUS.has(status);
  // Network errors, timeouts and empty responses carry no status: retry them.
  return true;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(signal.reason ?? new Error("Aborted"));
      },
      { once: true },
    );
  });

/**
 * Single text generation through the Interactions API (`ai.interactions.create`),
 * with exponential backoff + jitter on 429/5xx/network errors.
 */
export async function generateText(opts: GenerateOptions): Promise<string> {
  const ai = getClient();
  const model = getModelName();
  const maxRetries = opts.maxRetries ?? 4;
  const thinkingLevel = process.env.GEMINI_THINKING_LEVEL?.trim() || "low";
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          system_instruction: opts.system,
          input: opts.input,
          store: false,
          generation_config: {
            temperature: opts.temperature,
            ...(opts.topP !== undefined ? { top_p: opts.topP } : {}),
            ...(thinkingLevel !== "default" ? { thinking_level: thinkingLevel } : {}),
          },
        },
        { timeout_ms: opts.timeoutMs ?? 180_000, retries: { strategy: "none" }, signal: opts.signal },
      );
      const text = interaction.output_text?.trim();
      if (!text) throw new GeminiError("The model returned an empty response.");
      return text;
    } catch (err) {
      lastError = err;
      if (opts.signal?.aborted || !isRetryable(err)) break;
      // Honour the server's retry hint; a long one (e.g. a daily quota) means fail fast.
      const hinted = statusOf(err) === 429 ? parseRetryDelayMs(errorText(err)) : undefined;
      if (hinted !== undefined && hinted > MAX_HONORED_RETRY_MS) throw new QuotaExceededError(model, hinted);
      if (attempt === maxRetries) break;
      await sleep(Math.max(hinted ?? 0, backoffDelayMs(attempt)), opts.signal);
    }
  }

  if (lastError instanceof MissingApiKeyError) throw lastError;
  if (statusOf(lastError) === 429) throw new QuotaExceededError(model, parseRetryDelayMs(errorText(lastError)));
  const status = statusOf(lastError);
  const message = lastError instanceof Error ? lastError.message : String(lastError);
  throw new GeminiError(`Gemini request failed${status ? ` (${status})` : ""}: ${message}`, status);
}
