import { createGithubBoundedReadContext, readBoundedResponse, checkGithubReadDeadline } from "./github-bounded-read";
import {
  getGeminiApiKey,
  getGeminiModel,
  getGeminiSearchModel,
  getGeminiImageModel,
  getGeminiAllowLowTemperature,
  getGeminiThinkingLevel,
  getGeminiMinOutputTokens,
} from "./gemini";
import {
  collectInteractionsText,
  findInteractionsFinishReason,
  findInteractionsImage,
  GEMINI_IMAGE_OUTPUT_MIME,
  type InteractionsResponseBody,
} from "./llm-interactions-response";
import { redactSensitiveText } from "./lms-generation/generation-diag";

/**
 * Provider dispatch for all LLM calls.
 *
 * Every place in the codebase that talks to a language model routes through
 * callLlm() so the active provider can be switched in one place. The provider
 * is selected by the caller (the UI exposes a toggle and threads the choice
 * through as an argument). "gemini" is the current implementation; "other" is
 * a placeholder for the API we will wire in shortly.
 */

export type LlmProvider = "gemini" | "other" | "embedded";

export const DEFAULT_PROVIDER: LlmProvider = "gemini";

/** Coerce an arbitrary value (e.g. from the client/localStorage) to a provider. */
export function normalizeProvider(value: string | undefined | null): LlmProvider {
  if (value === "other") return "other";
  if (value === "embedded") return "embedded";
  return "gemini";
}

/** The parts every feature builds: text and inline bytes. */
export type LlmInlinePart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

export type LlmPart =
  | LlmInlinePart
  // VIDEO-GRADING W3: a reference to a file already uploaded to the Gemini
  // Files API (a video is far too large to ride inline). camelCase: REST JSON.
  | { fileData: { fileUri: string; mimeType: string } };

export interface LlmContent {
  role: "user" | "model";
  parts: LlmPart[];
}

export interface LlmGenerationConfig {
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
  /** Gemini JSON Schema for structured output with application/json. */
  responseJsonSchema?: Record<string, unknown>;
}

export interface LlmRequest {
  contents: LlmContent[];
  generationConfig?: LlmGenerationConfig;
  /** Optional system instruction prepended to steer the model (e.g. tone, format). */
  systemInstruction?: string;
  /** Enable web search tool for the model (Gemini only). */
  webSearch?: boolean;
}

/** Server-owned budget for model work that cannot safely replay a dispatch. */
export interface LlmExecutionPolicy {
  readonly deadlineMs: number;
  readonly signal?: AbortSignal;
  readonly beforeDispatch?: (signal: AbortSignal) => Promise<void>;
  readonly pinnedGemini?: Readonly<{
    model: string;
    onDispatch: () => void;
    /** Config already normalized when the caller captured the request identity. */
    generationConfig?: Readonly<Record<string, unknown>>;
  }>;
  /** Require a single text candidate or an explicit prompt block. */
  readonly strictTextResponseMaxBytes?: number;
  /** Require a single text candidate with a known finish reason or a confirmed prompt block. */
  readonly requireTerminalTextResponse?: boolean;
}

export class LlmOutcomeUnknownError extends Error {
  constructor() {
    super("The model request may have completed, but its outcome is unknown.");
    this.name = "LlmOutcomeUnknownError";
  }
}

/**
 * True for Gemini 3.x model names (gemini-3, gemini-3-flash,
 * gemini-3.1-flash-lite, gemini-3.1-pro-preview, ...), false for gemini-2.5.x,
 * a stray "gemini-30-something", or an unset model string. The generation
 * tuning below only applies to this family.
 */
export function isGemini3Model(model: string): boolean {
  return /^gemini-3(?:[.-]|$)/i.test(model);
}

/** Tuning knobs for normalizeGenerationConfig, read from gemini.ts getters. */
export interface GeminiTuning {
  allowLowTemperature: boolean;
  thinkingLevel?: string;
  minOutputTokens: number;
}

export function getGeminiGenerationTuning(): GeminiTuning {
  return {
    allowLowTemperature: getGeminiAllowLowTemperature(),
    thinkingLevel: getGeminiThinkingLevel(),
    minOutputTokens: getGeminiMinOutputTokens(),
  };
}

/**
 * Adjust a caller's generationConfig for Gemini 3.x quirks without touching
 * the ~78 call sites that set it. See the comment above the call site in
 * callGemini for the two vendor facts this exists to work around. Returns a
 * new object (or undefined) — the caller's config is never mutated, since
 * some call sites pass shared constants.
 */
export function normalizeGenerationConfig(
  config: LlmGenerationConfig | undefined,
  model: string,
  tuning: GeminiTuning
): Record<string, unknown> | undefined {
  if (!isGemini3Model(model)) {
    return config as Record<string, unknown> | undefined;
  }

  const normalized: Record<string, unknown> = { ...config };

  if (
    typeof normalized.temperature === "number" &&
    normalized.temperature < 1 &&
    !tuning.allowLowTemperature
  ) {
    delete normalized.temperature;
  }

  if (
    typeof normalized.maxOutputTokens === "number" &&
    normalized.maxOutputTokens < tuning.minOutputTokens
  ) {
    normalized.maxOutputTokens = tuning.minOutputTokens;
  }

  if (tuning.thinkingLevel) {
    normalized.thinkingConfig = { thinkingLevel: tuning.thinkingLevel };
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

export interface Source {
  title: string;
  uri: string;
  /** Y1a (docs/reply-resource-search-yield-acceptance-criteria.md): the bare
   *  domain Gemini's grounding metadata also returns alongside `title`/`uri`
   *  (`chunk.web.domain`), copied verbatim when present so verifyItemUrls
   *  (src/lib/workflows/current-events-report.ts) can corroborate a
   *  candidate on that host without relying on `title` happening to look
   *  domain-shaped. Optional and additive - every existing consumer that
   *  destructures `{ title, uri }` or spreads a Source is unaffected. */
  domain?: string;
}

/**
 * Parse grounding metadata from an LLM response into an array of sources.
 * Extracts web.uri, web.title and web.domain (Y1a) from groundingChunks,
 * skipping chunks without a uri. Returns undefined if metadata is missing or
 * malformed.
 */
export function parseGroundingSources(
  data: unknown
): Source[] | undefined {
  try {
    if (!data || typeof data !== "object") {
      return undefined;
    }

    const obj = data as {
      candidates?: Array<{
        groundingMetadata?: {
          groundingChunks?: Array<{ web?: { uri?: string; title?: string; domain?: string } }>;
        };
      }>;
    };

    const chunks = obj.candidates?.[0]?.groundingMetadata?.groundingChunks;
    if (!Array.isArray(chunks)) {
      return undefined;
    }

    const sources: Source[] = [];
    for (const chunk of chunks) {
      const uri = chunk.web?.uri;
      if (uri) {
        const title = chunk.web?.title || uri;
        const domain = chunk.web?.domain;
        sources.push({ uri, title, ...(domain ? { domain } : {}) });
      }
    }

    return sources.length > 0 ? sources : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Token counts Gemini already returns on every 200 response
 * (`usageMetadata`), surfaced here so a caller can show real per-call cost
 * instead of guessing. Added for module-walkthrough-deck AC5/DE6
 * (docs/module-walkthrough-deck-acceptance-criteria.md section 7): AC5
 * requires cost shown to the user BEFORE a run, which cannot be done
 * honestly without reading what Gemini already sends. All fields optional
 * and defensively parsed (see parseUsageMetadata) — a malformed or absent
 * `usageMetadata` degrades to `undefined`, never a thrown error.
 */
export interface LlmUsage {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
}

/**
 * Result of an LLM call. On a transport/HTTP failure, `ok` is false and the
 * caller can build its own error message from `status` and `body` (call sites
 * have differing, user-facing error copy, so we surface the raw details rather
 * than formatting here).
 *
 * `usage` and `elapsedMs` (DE6) are additive optional fields on the success
 * branch only — every existing caller that destructures `{ ok, text }` or
 * spreads this type keeps compiling untouched. `elapsedMs` wraps ONLY the
 * network round trip inside callGemini (postGenerateContent), not any
 * retry backoff sleep before it, so it reads as "how long the call that
 * actually succeeded took," not "how long this invocation took including
 * throttling."
 */
type LlmFailure = { ok: false; status: number; body: string; outcome?: "unknown" };

export type LlmResult =
  | { ok: true; text: string; sources?: Source[]; finishReason?: string; usage?: LlmUsage; elapsedMs?: number }
  | LlmFailure;

/**
 * Result of an image-generation call (generateGeminiImage). Three shapes,
 * matching LlmResult's own discipline of never throwing to the caller:
 *  - a real image (`base64` + `mimeType`);
 *  - a transport/HTTP failure (`ok: false` - same {status, body} shape as
 *    LlmResult's failure branch, so describeLlmFailure works on both without
 *    a second formatter);
 *  - a 200 response that contains no image part at all (`ok: true` with
 *    `base64: null`) - an image model can refuse a request (safety, a prompt
 *    it will not illustrate), return text explaining why instead of a
 *    picture, or simply omit the image part on a MAX_TOKENS/SAFETY
 *    finishReason. This is not a transport failure (the HTTP call itself
 *    succeeded), so it is kept out of the `ok: false` branch, mirroring why
 *    callGemini's own "empty text" case stays inside `ok: true` above -
 *    see describeEmptyLlmImage for turning it into a caller-facing message
 *    that surfaces the model's own refusal text when it gave one.
 */
export type LlmImageResult =
  | { ok: true; base64: string; mimeType: string }
  | { ok: true; base64: null; text: string; finishReason?: string }
  | { ok: false; status: number; body: string };

/**
 * Format a failed LlmResult into a single user-facing error string, matching
 * the `Xxx failed: HTTP <status> — <body>` convention already used throughout
 * the codebase. status === 0 means a network/transport error (see the catch
 * block in callGemini), where "HTTP 0" would read as nonsense, so that case
 * gets its own wording. An empty/whitespace body omits the trailing dash
 * segment rather than emitting a dangling " — ".
 *
 * THE BODY IS REDACTED BEFORE IT IS TRUNCATED, and both halves of that
 * sentence matter.
 *
 * Redacted, because `result.body` is the RAW upstream response and this
 * app authenticates its model calls with the API key as a plain `?key=`
 * query parameter - so a provider validation error that echoes the request
 * it rejected carries the credential, and this string is returned straight
 * to the caller as a user-facing error. That was already understood one
 * field over: generateModuleIntroScriptAction redacts the same body into
 * its `failureBodyRedacted` diag field, and has a test asserting it. The
 * error string built HERE, from the same bytes, did not - and it is the one
 * a person actually sees. Fixing it here rather than at each call site
 * covers all 64 of them at once.
 *
 * Before it is truncated, because slicing first can cut a secret in half and
 * leave the front of it in the message - the same ordering the workflow
 * run-log scrubber documents for the same reason.
 *
 * redactSensitiveText lives in a genuinely dependency-free leaf (it imports
 * nothing at all), so importing it here creates no cycle despite pointing
 * from this core module into a feature directory. If that leaf ever grows
 * an import, this is the edge that has to move, not the redaction.
 */
export function describeLlmFailure(
  result: Extract<LlmResult, { ok: false }>,
  label: string
): string {
  const body = redactSensitiveText(result.body).trim();
  const prefix = result.status > 0 ? `${label}: HTTP ${result.status}` : `${label}: network error`;
  return body ? `${prefix} — ${body}` : prefix;
}

/**
 * Format a successful-but-empty LlmResult into a single user-facing error
 * string. callGemini returns { ok: true, text: "" } when Gemini responds 200
 * with no text parts (e.g. finishReason MAX_TOKENS or a safety block), which
 * otherwise reads as a dead end downstream.
 */
export function describeEmptyLlmText(
  result: Extract<LlmResult, { ok: true }>,
  label: string
): string {
  const reasonSuffix = result.finishReason ? ` (finishReason: ${result.finishReason})` : "";
  return `${label}: the model returned an empty response${reasonSuffix}.`;
}

/**
 * Format a "the model responded but returned no image" LlmImageResult into a
 * single user-facing error string, mirroring describeEmptyLlmText above. When
 * the model returned text instead of an image (the common refusal shape - it
 * explains in prose why it will not illustrate the prompt), that text IS the
 * most specific, real explanation available and is surfaced verbatim
 * (truncated to the same 200-character budget describeLlmFailure uses,
 * rather than inventing a fresh limit). Only when the model returned neither
 * an image nor any text does this fall back to finishReason, or to a bare
 * "no image" statement when even that is absent.
 */
export function describeEmptyLlmImage(
  result: Extract<LlmImageResult, { ok: true; base64: null }>,
  label: string
): string {
  const text = result.text.slice(0, 200).trim();
  if (text) {
    return `${label}: the model did not return an image - it said: "${text}"`;
  }
  const reasonSuffix = result.finishReason ? ` (finishReason: ${result.finishReason})` : "";
  return `${label}: the model did not return an image${reasonSuffix}.`;
}

/**
 * Parse the reason a Gemini response contains no usable text: the candidate's
 * own finishReason takes precedence (e.g. MAX_TOKENS, SAFETY), falling back to
 * a prompt-level block reason (e.g. BLOCKED_SAFETY) when no candidate reason
 * is present. Returns undefined when neither is available. Defensive against
 * malformed input, mirroring parseGroundingSources.
 */
export function parseFinishReason(data: unknown): string | undefined {
  try {
    if (!data || typeof data !== "object") {
      return undefined;
    }

    const obj = data as {
      candidates?: Array<{ finishReason?: string }>;
      promptFeedback?: { blockReason?: string };
    };

    const candidateReason = obj.candidates?.[0]?.finishReason;
    if (typeof candidateReason === "string" && candidateReason) {
      return candidateReason;
    }

    const blockReason = obj.promptFeedback?.blockReason;
    if (typeof blockReason === "string" && blockReason) {
      return `BLOCKED_${blockReason}`;
    }

    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Parse Gemini's `usageMetadata` block into LlmUsage. Defensive against
 * malformed/absent input, mirroring parseGroundingSources/parseFinishReason
 * above: a non-object, a missing `usageMetadata`, or non-numeric fields all
 * degrade to `undefined` rather than throwing. Returns undefined (not an
 * object of undefined fields) when nothing usable is present, so callers can
 * `...(usage ? { usage } : {})` exactly like the sources/finishReason fields.
 */
export function parseUsageMetadata(data: unknown): LlmUsage | undefined {
  try {
    if (!data || typeof data !== "object") {
      return undefined;
    }

    const obj = data as {
      usageMetadata?: {
        promptTokenCount?: unknown;
        candidatesTokenCount?: unknown;
        totalTokenCount?: unknown;
      };
    };

    const raw = obj.usageMetadata;
    if (!raw || typeof raw !== "object") {
      return undefined;
    }

    const usage: LlmUsage = {};
    if (typeof raw.promptTokenCount === "number") usage.promptTokenCount = raw.promptTokenCount;
    if (typeof raw.candidatesTokenCount === "number") usage.candidatesTokenCount = raw.candidatesTokenCount;
    if (typeof raw.totalTokenCount === "number") usage.totalTokenCount = raw.totalTokenCount;

    return Object.keys(usage).length > 0 ? usage : undefined;
  } catch {
    return undefined;
  }
}

export type BoundedLlmCallOptions = { deadlineMs: number; signal?: AbortSignal; maxAttempts: 1; responseByteLimit: number; hardOutputTokenCap: number };
export async function callLlm(
  req: LlmRequest,
  provider: LlmProvider = DEFAULT_PROVIDER,
  policy?: BoundedLlmCallOptions | LlmExecutionPolicy
): Promise<LlmResult> {
  const bounded = policy && "responseByteLimit" in policy ? policy : undefined;
  const execution = policy && !("responseByteLimit" in policy) ? policy : undefined;
  if (execution?.pinnedGemini && provider !== "gemini") {
    return { ok: false, status: 0, body: "Configured model provider changed before dispatch." };
  }
  // Generic text generation always uses Gemini. The Course Engine ("other")
  // provider does not implement this generic interface — it is wired per-feature
  // at the action level (schedule / lecture / materials). Any call that reaches
  // here with "other" is an unmatched feature, which transparently falls back to
  // Gemini rather than failing.
  void provider;
  if (bounded && (provider !== "gemini" || req.webSearch)) return { ok: false, status: 0, body: "Unsupported evidence provider or tool selection." };
  return callGemini(req, bounded, execution);
}

// Transport hardening. Features such as lecture-plan generation fan out many
// calls at once, so a single transient failure (a rate-limit or a brief server
// blip) must not be fatal — without retries one failed call silently drops a
// whole assignment from the output. We retry rate-limit/5xx responses and
// network errors with exponential backoff + jitter, honoring Retry-After.
// Worst case (no Retry-After header) backs off ~0.6 + 1.2 + 2.4 + 4.8 ≈ 9s
// across the 4 retries, still far under the 60s Vercel function cap.
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 5;
const BASE_DELAY_MS = 600;
const MAX_DELAY_MS = 10000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * True when `err` is the rejection a `fetch` promise carries when its own
 * `AbortSignal` fires — a caller-supplied signal, or (once a future wave adds
 * one) a deadline wrapper's `AbortSignal.timeout`. Checked by `name`, which
 * the WHATWG fetch/DOM spec guarantees is exactly `"AbortError"` for this
 * case regardless of whether the runtime throws a `DOMException` or a plain
 * `Error` — the standard discriminator for this one case, not a fragile
 * message-text match (verified against this repo's Node runtime: an aborted
 * `AbortSignal`'s error is `instanceof Error` here, so this check does not
 * need a separate `DOMException` branch).
 *
 * G4 Wave B: an abort on this path is OUR OWN deadline firing, never a
 * transient server/network condition — the one failure that must not be
 * retried, because retrying it lets the call run past the very budget that
 * aborted it.
 */
function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

/** Parse a Retry-After header (delta-seconds or HTTP date) into milliseconds. */
function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const when = Date.parse(value);
  if (!Number.isNaN(when)) return Math.max(0, when - Date.now());
  return null;
}

/** Backoff before retry `attempt` (0-based): honor Retry-After, else exp + jitter. */
function backoffDelay(attempt: number, retryAfter: string | null): number {
  const headerMs = parseRetryAfter(retryAfter);
  if (headerMs !== null) return Math.min(headerMs, 20_000);
  const exp = Math.min(BASE_DELAY_MS * 2 ** attempt, MAX_DELAY_MS);
  return exp + Math.floor(Math.random() * 400);
}

type GenerateContentResult = { ok: true; data: unknown } | LlmFailure;

// These response codes explicitly reject the request. A gateway timeout or
// server error can arrive after the model accepted it.
const REFUSED_MODEL_STATUS = new Set([400, 401, 403, 404, 413, 415, 422, 429]);
const MAX_ABORT_DELAY_MS = 2_147_483_647;

function modelOutcomeUnknown(status: number): LlmFailure {
  return { ok: false, status, body: "Model outcome unknown.", outcome: "unknown" };
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasGeminiResponseEnvelope(data: unknown): boolean {
  if (!isJsonObject(data)) return false;
  const { candidates, promptFeedback } = data;
  if (candidates === undefined || (Array.isArray(candidates) && candidates.length === 0)) {
    return isJsonObject(promptFeedback) && typeof promptFeedback.blockReason === "string";
  }
  if (!Array.isArray(candidates) || !isJsonObject(candidates[0])) return false;

  const { content, finishReason } = candidates[0];
  if (content === undefined) return typeof finishReason === "string";
  if (!isJsonObject(content)) return false;
  const { parts } = content;
  if (parts === undefined) return typeof finishReason === "string";
  return Array.isArray(parts) && parts.every((part: unknown) =>
    isJsonObject(part) && (part.text === undefined || typeof part.text === "string")
  );
}

function hasStrictGeminiTextEnvelope(data: unknown): boolean {
  if (!hasGeminiResponseEnvelope(data) || !isJsonObject(data) || Object.hasOwn(data, "error")) return false;
  const { candidates, promptFeedback } = data;
  if (promptFeedback !== undefined && !isJsonObject(promptFeedback)) return false;
  if (!Array.isArray(candidates) || candidates.length === 0) return true;
  if (candidates.length !== 1 || (isJsonObject(promptFeedback) && Object.hasOwn(promptFeedback, "blockReason"))) return false;
  const { content } = candidates[0];
  return content?.parts === undefined || content.parts.every((part: Record<string, unknown>) =>
    typeof part.text === "string" && (part.thought === undefined || part.thought === false)
    && (part.thoughtSignature === undefined || typeof part.thoughtSignature === "string")
    && Object.keys(part).every((key) => key === "text" || key === "thought" || key === "thoughtSignature")
  );
}

const GEMINI_PROMPT_BLOCK_REASONS = new Set(["SAFETY", "OTHER", "BLOCKLIST", "PROHIBITED_CONTENT", "IMAGE_SAFETY"]);
const GEMINI_TEXT_FINISH_REASONS = new Set([
  "STOP", "MAX_TOKENS", "SAFETY", "RECITATION", "LANGUAGE", "OTHER", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII",
  "MALFORMED_FUNCTION_CALL", "IMAGE_SAFETY",
]);

function hasTerminalGeminiTextEnvelope(data: unknown): boolean {
  if (!hasStrictGeminiTextEnvelope(data) || !isJsonObject(data)) return false;
  const { candidates, promptFeedback } = data;
  if (Array.isArray(candidates) && candidates.length === 1) {
    return GEMINI_TEXT_FINISH_REASONS.has(candidates[0].finishReason);
  }
  return isJsonObject(promptFeedback) && typeof promptFeedback.blockReason === "string"
    && GEMINI_PROMPT_BLOCK_REASONS.has(promptFeedback.blockReason);
}

async function readBoundedGeminiJson(response: Response, limit: number, signal: AbortSignal): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(limit);
  let length = 0;
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)));
      if (value.byteLength > limit - length) throw new Error("Gemini response exceeds its byte limit.");
      bytes.set(value, length);
      length += value.byteLength;
    }
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

async function postGenerateContentOnce(
  url: string,
  request: RequestInit,
  execution: LlmExecutionPolicy,
): Promise<GenerateContentResult> {
  const remaining = execution.deadlineMs - Date.now();
  if (
    !Number.isSafeInteger(remaining) ||
    remaining <= 0 ||
    remaining > MAX_ABORT_DELAY_MS ||
    execution.signal?.aborted
  ) {
    return { ok: false, status: 0, body: "Model request stopped before dispatch." };
  }

  const deadline = AbortSignal.timeout(remaining);
  const signal = execution.signal ? AbortSignal.any([deadline, execution.signal]) : deadline;
  if (execution.beforeDispatch) {
    await execution.beforeDispatch(signal);
    if (signal.aborted) return { ok: false, status: 0, body: "Model request stopped before dispatch." };
  }
  execution.pinnedGemini?.onDispatch();
  try {
    const response = await fetch(url, { ...request, signal, redirect: "error" });
    if (REFUSED_MODEL_STATUS.has(response.status)) {
      // The status is sufficient. Discard the provider body and its contents.
      void response.body?.cancel().catch(() => undefined);
      return { ok: false, status: response.status, body: "Model request refused." };
    }
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      return modelOutcomeUnknown(response.status);
    }
    const limit = execution.strictTextResponseMaxBytes;
    const data: unknown = limit === undefined ? await response.json() : await readBoundedGeminiJson(response, limit, signal);
    const validEnvelope = execution.requireTerminalTextResponse
      ? hasTerminalGeminiTextEnvelope(data)
      : limit === undefined ? hasGeminiResponseEnvelope(data) : hasStrictGeminiTextEnvelope(data);
    return validEnvelope
      ? { ok: true, data }
      : modelOutcomeUnknown(response.status);
  } catch {
    // A local abort or lost response cannot establish provider termination.
    return modelOutcomeUnknown(0);
  }
}

/**
 * Shared low-level transport for a Gemini `:generateContent` call: builds the
 * URL, retries rate-limit/5xx/network failures with backoff (see the block
 * comment above), and returns either the parsed JSON body or a
 * {status, body} failure. callGemini (text) and generateGeminiImage
 * (image-out) both build their own request body and parse their own
 * response shape out of `data` — this function knows nothing about text vs.
 * image, only about getting a request to Gemini and back reliably. Splitting
 * it out (rather than duplicating the retry loop in generateGeminiImage) is
 * what keeps the image path's auth, retry/backoff, and error shape identical
 * to the text path's, per this feature's own requirement.
 */
async function postGenerateContent(
  model: string,
  body: string,
  bounded?: BoundedLlmCallOptions,
  execution?: LlmExecutionPolicy,
): Promise<GenerateContentResult> {
  const apiKey = getGeminiApiKey();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const request = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  };
  if (execution) return postGenerateContentOnce(url, request, execution);

  if (bounded) {
    const context = createGithubBoundedReadContext(bounded.deadlineMs, bounded.responseByteLimit);
    const abort = () => context.controller.abort();
    bounded.signal?.addEventListener("abort", abort, { once: true });
    if (bounded.signal?.aborted) abort();
    try {
      checkGithubReadDeadline(context);
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, redirect: "manual", signal: context.controller.signal });
      if (response.status >= 300 && response.status < 400) { await response.body?.cancel(); throw new Error("redirect"); }
      const text = await readBoundedResponse(response, context, bounded.responseByteLimit);
      if (!response.ok) return { ok: false, status: response.status, body: "Evidence model request failed." };
      return { ok: true, data: JSON.parse(text) as unknown };
    } catch { return { ok: false, status: 0, body: "Evidence model request was incomplete or exceeded its budget." }; }
    finally { context.dispose(); bounded.signal?.removeEventListener("abort", abort); }
  }
  let lastResult: { ok: false; status: number; body: string } = {
    ok: false,
    status: 0,
    body: "Request was never attempted.",
  };

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const isLastAttempt = attempt === MAX_ATTEMPTS - 1;

    let response: Response;
    try {
      response = await fetch(url, request);
    } catch (err) {
      if (isAbortError(err)) {
        // Our own deadline fired (or a caller cancelled this call). This is
        // TERMINAL, never transient — retrying it would let the call run
        // past the very budget that aborted it. Return immediately after
        // this one attempt; do not fall through to the retry branch below.
        return { ok: false, status: 0, body: err instanceof Error ? err.message : "Aborted" };
      }
      // Network/transport error — always transient, retry with backoff.
      lastResult = { ok: false, status: 0, body: err instanceof Error ? err.message : "Network error" };
      if (isLastAttempt) return lastResult;
      await sleep(backoffDelay(attempt, null));
      continue;
    }

    if (!response.ok) {
      const errBody = await response.text();
      lastResult = { ok: false, status: response.status, body: errBody };
      if (!isLastAttempt && RETRYABLE_STATUS.has(response.status)) {
        await sleep(backoffDelay(attempt, response.headers.get("retry-after")));
        continue;
      }
      return lastResult;
    }

    const data: unknown = await response.json();
    return { ok: true, data };
  }

  return lastResult;
}

async function callGemini(req: LlmRequest, bounded?: BoundedLlmCallOptions, execution?: LlmExecutionPolicy): Promise<LlmResult> {
  // Y6 (docs/reply-resource-search-yield-acceptance-criteria.md): a
  // webSearch request may use a different model - the lite default is the
  // most tool-shy tier for actually deciding to run Google Search (see
  // learning-resource-links.ts's own module comment). This is the ONLY line
  // that changes; `model` already flows into both normalizeGenerationConfig
  // and postGenerateContent below, which is what keeps a 2.5 search model
  // from receiving Gemini 3's thinkingConfig. With GEMINI_SEARCH_MODEL unset,
  // getGeminiSearchModel() falls back to getGeminiModel(), so every request
  // is byte-identical to before this existed.
  const model = req.webSearch ? getGeminiSearchModel() : getGeminiModel();
  if (execution?.pinnedGemini && (
    model !== execution.pinnedGemini.model || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model)
  )) {
    return { ok: false, status: 0, body: "Configured model changed or is invalid before dispatch." };
  }

  // Gemini 3 generation config normalization. Two vendor facts drive this:
  // (1) Google's Gemini 3 guide recommends leaving temperature at its 1.0
  // default, warning that lower values "may lead to unexpected behavior,
  // such as looping or degraded performance" — a looping model exhausts its
  // output budget and returns an empty response with finishReason
  // MAX_TOKENS. (2) On Gemini 3.x, thinking tokens are drawn from the same
  // budget as maxOutputTokens, so a cap sized for a non-thinking model (some
  // call sites cap as low as 50-120 tokens) can be entirely consumed by
  // thinking before any answer text is produced. Both are worked around here,
  // once, rather than at each of the ~78 call sites that set generationConfig
  // — see normalizeGenerationConfig in this file and the getGemini* tuning
  // getters in gemini.ts. Non-Gemini-3 models pass through unchanged.
  const generationConfig = execution?.pinnedGemini?.generationConfig
    ?? normalizeGenerationConfig(req.generationConfig, model, getGeminiGenerationTuning())
    ?? (bounded ? {} : undefined);
  if (bounded && generationConfig) {
    generationConfig.maxOutputTokens = Math.min(
      typeof generationConfig.maxOutputTokens === "number" ? generationConfig.maxOutputTokens : bounded.hardOutputTokenCap,
      bounded.hardOutputTokenCap,
      req.generationConfig?.maxOutputTokens ?? bounded.hardOutputTokenCap,
    );
  }

  const body = JSON.stringify({
    contents: req.contents,
    ...(generationConfig ? { generationConfig } : {}),
    ...(req.systemInstruction
      ? { system_instruction: { parts: [{ text: req.systemInstruction }] } }
      : {}),
    ...(req.webSearch
      ? { tools: [{ google_search: {} }] }
      : {}),
  });

  // DE6: timed around the fetch only (postGenerateContent's own retry
  // backoff sleeps are outside this delta) so elapsedMs reads as "how long
  // the call that actually succeeded took." Gemini returns usageMetadata on
  // every 200 response already — nothing extra is requested here, and the
  // measurement costs zero.
  const startedAt = Date.now();
  const result = await postGenerateContent(model, body, bounded, execution);
  const elapsedMs = Date.now() - startedAt;
  if (!result.ok) {
    return result;
  }

  const data = result.data as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      groundingMetadata?: {
        groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
      };
      finishReason?: string;
    }>;
    promptFeedback?: { blockReason?: string };
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      totalTokenCount?: number;
    };
  };

  const text =
    data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";

  const sources = parseGroundingSources(data);
  const finishReason = parseFinishReason(data);
  const usage = parseUsageMetadata(data);

  return {
    ok: true,
    text,
    ...(sources ? { sources } : {}),
    ...(finishReason ? { finishReason } : {}),
    ...(usage ? { usage } : {}),
    elapsedMs,
  };
}

/**
 * Endpoint + header for Gemini's current image-generation schema. This is
 * NOT the `:generateContent` endpoint postGenerateContent/callGemini use for
 * text — that shape's image-out variant (an inline image part requested via
 * generationConfig.responseModalities) was Google's LEGACY image-generation
 * schema and was removed 2026-06-08. Verified against Google's live
 * documentation, image generation now goes through a dedicated `interactions`
 * endpoint that requires an explicit `Api-Revision` header; without it the
 * legacy schema handling is gone entirely, so this header is a single point
 * of failure worth keeping visible as a named constant rather than an inline
 * string.
 */
const GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMINI_API_REVISION = "2026-05-20";

/**
 * Transport for a Gemini `interactions` call (image generation). Deliberately
 * NOT shared with postGenerateContent above — that function is the text
 * path's transport (`:generateContent`, `?key=` query auth, no Api-Revision
 * header) and must stay untouched; this is a separate endpoint with its own
 * auth style (`x-goog-api-key` header, not a query param) and its own
 * required header. The retry/backoff policy (RETRYABLE_STATUS, MAX_ATTEMPTS,
 * backoffDelay, sleep) is still shared, so both transports retry rate-limit/
 * 5xx/network failures identically.
 */
async function postInteraction(
  apiKey: string,
  body: string
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; body: string }> {
  let lastResult: { ok: false; status: number; body: string } = {
    ok: false,
    status: 0,
    body: "Request was never attempted.",
  };

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const isLastAttempt = attempt === MAX_ATTEMPTS - 1;

    let response: Response;
    try {
      response = await fetch(GEMINI_INTERACTIONS_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
          "Api-Revision": GEMINI_API_REVISION,
        },
        body,
      });
    } catch (err) {
      if (isAbortError(err)) {
        // Same terminal-abort rule as postGenerateContent's catch above —
        // shared here because generateGeminiImage routes through this same
        // transport, so the image path gets the fix without a second copy.
        return { ok: false, status: 0, body: err instanceof Error ? err.message : "Aborted" };
      }
      // Network/transport error — always transient, retry with backoff.
      lastResult = { ok: false, status: 0, body: err instanceof Error ? err.message : "Network error" };
      if (isLastAttempt) return lastResult;
      await sleep(backoffDelay(attempt, null));
      continue;
    }

    if (!response.ok) {
      const errBody = await response.text();
      lastResult = { ok: false, status: response.status, body: errBody };
      if (!isLastAttempt && RETRYABLE_STATUS.has(response.status)) {
        await sleep(backoffDelay(attempt, response.headers.get("retry-after")));
        continue;
      }
      return lastResult;
    }

    const data: unknown = await response.json();
    return { ok: true, data };
  }

  return lastResult;
}

/**
 * Generate an image from a text prompt via Gemini's current image-generation
 * schema (`POST /v1beta/interactions`, verified against Google's live
 * documentation — see GEMINI_INTERACTIONS_URL's comment above for why this
 * is NOT the `:generateContent` shape callGemini uses for text). Same
 * never-throw discipline as callGemini: a bad/missing API key surfaces as a
 * rejected promise exactly like callGemini's does today (callers already
 * wrap this in try/catch, matching existing precedent), everything else
 * resolves to an LlmImageResult the caller inspects, never a thrown error
 * from a bad response.
 *
 * Request body: `{ model, input: [{ type: "text", text: prompt }],
 * response_format: { type: "image", mime_type: "image/jpeg" } }`.
 * `response_format` is optional per the docs; `type: "image"` is what makes
 * this an image-generation call rather than a text one.
 *
 * Response shape: read `output_image` first (the documented convenience
 * property), falling back to scanning `steps[].content[]` for the first
 * `type: "image"` block — see findInteractionsImage. Field names in this
 * schema are snake_case (`mime_type`), not the `:generateContent` shape's
 * camelCase.
 */
export async function generateGeminiImage(prompt: string): Promise<LlmImageResult> {
  const model = getGeminiImageModel();
  const apiKey = getGeminiApiKey();

  const body = JSON.stringify({
    model,
    input: [{ type: "text", text: prompt }],
    response_format: { type: "image", mime_type: GEMINI_IMAGE_OUTPUT_MIME },
  });

  const result = await postInteraction(apiKey, body);
  if (!result.ok) {
    return result;
  }

  const data = result.data as InteractionsResponseBody;
  const image = findInteractionsImage(data);

  if (image) {
    return { ok: true, base64: image.data, mimeType: image.mimeType };
  }

  const text = collectInteractionsText(data);
  const finishReason = findInteractionsFinishReason(data);

  return {
    ok: true,
    base64: null,
    text,
    ...(finishReason ? { finishReason } : {}),
  };
}
