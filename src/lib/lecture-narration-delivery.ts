export const NARRATION_CUSTOM_GUIDANCE_LIMIT = 1000;
const MAX_PHRASES = 12;
const MAX_SPEECH_CHARS = 4000;

export type NarrationDelivery = { mode: "natural" | "neutral"; guidance?: string } | { mode: "custom"; guidance: string };
export const DEFAULT_NARRATION_DELIVERY: NarrationDelivery = { mode: "natural" };
export const narrationDirections = {
  pause: { label: "Pause", tag: "[short pause]" },
  happy: { label: "Happy", tag: "[happy]" },
  sad: { label: "Sad", tag: "[sad]" },
  hesitation: { label: "Hesitation", tag: "[hesitantly]" },
  restart: { label: "Restart", tag: "[brief false start, then restarts clearly]" },
} as const;

export type NarrationDirection = keyof typeof narrationDirections;
export type NarrationPhrase = { text: string; direction?: NarrationDirection };
export type NarrationVoiceOptions = { phrases: NarrationPhrase[]; expressive?: boolean };
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

export function isNarrationDirection(value: unknown): value is NarrationDirection {
  return typeof value === "string" && Object.hasOwn(narrationDirections, value);
}

export function isNarrationDelivery(value: unknown): value is NarrationDelivery {
  if (!record(value)) return false;
  const guidance = typeof value.guidance === "string" && value.guidance.length <= NARRATION_CUSTOM_GUIDANCE_LIMIT;
  return (value.mode === "natural" || value.mode === "neutral") && (value.guidance === undefined || guidance)
    || value.mode === "custom" && guidance;
}

export function narrationDelivery(value: unknown): NarrationDelivery {
  return isNarrationDelivery(value) ? value : DEFAULT_NARRATION_DELIVERY;
}

const inlineDirection = /\[(?:(?:short |long |brief )?pause|happy|sad|hesitation|hesitant(?:ly)?|restart(?:s|ing)?|brief false start, then restarts clearly|laughs?|laughing|sighs?|clears throat|whispers?|whispering)\]|<break\b[^>\r\n]*\/?>/gi;
export const stripNarrationMarkup = (text: string) => text.replace(inlineDirection, " ");
export const cleanNarrationMarkup = (text: string) => tidy(stripNarrationMarkup(text));

export function narrationPhraseText(phrases: NarrationPhrase[]): string {
  return tidy(phrases.map(({ text }) => text).join(" "));
}

export function readDirectedPhrases(value: unknown): NarrationPhrase[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > MAX_PHRASES) return;
  const phrases: NarrationPhrase[] = [];
  for (const item of value) {
    if (!record(item) || typeof item.text !== "string") return;
    const text = cleanNarrationMarkup(item.text);
    if (!text) return;
    phrases.push({ text, ...(isNarrationDirection(item.direction) && { direction: item.direction }) });
  }
  if (narrationPhraseText(phrases).length <= MAX_SPEECH_CHARS) return phrases;
}

export function plainModelSpeech(value: unknown): string {
  return typeof value === "string" ? cleanNarrationMarkup(value) : "";
}

function isPhrase(value: unknown): value is NarrationPhrase {
  return record(value) && typeof value.text === "string" && value.text.length <= MAX_SPEECH_CHARS
    && (value.direction === undefined || isNarrationDirection(value.direction));
}

export function isNarrationVoiceOptions(text: string, value: unknown): value is NarrationVoiceOptions {
  return record(value) && Array.isArray(value.phrases) && value.phrases.length > 0 && value.phrases.length <= MAX_PHRASES
    && (value.expressive === undefined || typeof value.expressive === "boolean")
    && value.phrases.every((phrase) => isPhrase(phrase) && !!phrase.text.trim()) && narrationPhraseText(value.phrases) === tidy(text);
}

export function narrationPhrases(text: string, saved?: NarrationPhrase[]): NarrationPhrase[] {
  if (saved?.length && saved.length <= MAX_PHRASES && saved.every(isPhrase) && narrationPhraseText(saved) === tidy(text)) return saved;
  const pieces = text.trim().split(/\n+|(?<=[,;:!?])\s+|(?<=\.)\s+(?=[A-Z])/).map((piece) => piece.trim()).filter(Boolean);
  const phrases = pieces.slice(0, MAX_PHRASES);
  if (pieces.length > MAX_PHRASES) phrases[MAX_PHRASES - 1] = pieces.slice(MAX_PHRASES - 1).join(" ");
  return phrases.map((phrase) => ({ text: phrase }));
}

/** Add provider instructions only in the synthesis payload. Escape bracket
 * syntax in spoken text so a script cannot add a provider directive itself. */
export function expressiveSynthesisText(phrases: NarrationPhrase[]): string {
  return phrases.flatMap(({ text, direction }) => {
    const speech = stripNarrationMarkup(text).trim().replaceAll("[", "(").replaceAll("]", ")");
    if (!speech) return [];
    return [direction ? `${narrationDirections[direction].tag} ${speech}` : speech];
  }).join(" ");
}
