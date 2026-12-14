import { GeminiError, MissingApiKeyError, QuotaExceededError, generateText } from "@/lib/gemini";
import { humanize, type GenerateFn } from "@/lib/humanize-pipeline";
import { humanizeSchema } from "@/lib/schema";
import { clientIpFromHeaders, humanizeRateLimiter } from "@/lib/rate-limit";

/** Multi-pass rewrites of long text can take a while. */
export const maxDuration = 300;

function json(body: unknown, status: number, headers?: HeadersInit) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export async function POST(request: Request) {
  const limit = humanizeRateLimiter.check(clientIpFromHeaders(request.headers));
  const rateHeaders = {
    "X-RateLimit-Limit": String(limit.limit),
    "X-RateLimit-Remaining": String(limit.remaining),
  };
  if (!limit.allowed) {
    return json(
      { error: "Too many requests. Please wait a moment and try again.", code: "RATE_LIMITED" },
      429,
      { ...rateHeaders, "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Request body must be valid JSON.", code: "INVALID_JSON" }, 400, rateHeaders);
  }

  const parsed = humanizeSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid request.",
        code: "VALIDATION_ERROR",
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
      400,
      rateHeaders,
    );
  }

  if (!process.env.GEMINI_API_KEY?.trim()) {
    const err = new MissingApiKeyError();
    return json({ error: err.message, code: err.code }, 500, rateHeaders);
  }

  const generate: GenerateFn = ({ system, input, temperature, topP }) =>
    generateText({ system, input, temperature, topP, signal: request.signal });

  try {
    const result = await humanize(parsed.data, generate);
    return json(result, 200, rateHeaders);
  } catch (err) {
    if (err instanceof MissingApiKeyError) {
      return json({ error: err.message, code: err.code }, 500, rateHeaders);
    }
    if (request.signal.aborted) {
      return json({ error: "Request was cancelled.", code: "CANCELLED" }, 499, rateHeaders);
    }
    if (err instanceof QuotaExceededError) {
      console.error("[humanize] quota exceeded:", err.message);
      return json({ error: err.message, code: err.code }, 429, {
        ...rateHeaders,
        ...(err.retryAfterMs ? { "Retry-After": String(Math.ceil(err.retryAfterMs / 1000)) } : {}),
      });
    }
    if (err instanceof GeminiError) {
      console.error("[humanize] model error:", err.message);
      const upstreamBusy = err.status === 429 || err.status === 503;
      return json(
        {
          error: upstreamBusy
            ? "The AI model is overloaded right now. Please try again in a minute."
            : "The AI model request failed. Please try again.",
          code: upstreamBusy ? "UPSTREAM_BUSY" : "UPSTREAM_ERROR",
        },
        upstreamBusy ? 503 : 502,
        rateHeaders,
      );
    }
    console.error("[humanize] unexpected error:", err);
    return json({ error: "Something went wrong while humanizing the text.", code: "INTERNAL_ERROR" }, 500, rateHeaders);
  }
}
