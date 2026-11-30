import { base64FromArrayBuffer, encodeWav, LIVE_SAMPLE_RATE } from "@/lib/live-class/wav";
import { extractAudioOnly } from "@/lib/strip-audio";
import { planTranscriptChunks, sliceMonoSamples, TRANSCRIBE_CHUNK_SECONDS } from "@/lib/take-transcript";
import { checkWireBudget } from "@/lib/upload-budget";
import { decodeBlobToMono } from "../recording/takeAnnouncementTranscription";
import { transcribeWalkthroughChunk } from "../walkthrough-announcement/walkthrough-transcription-transport";
import { VIDEO_LOCAL_WAIT_MS, VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS, VIDEO_NARRATION_CHARS, VIDEO_PROVIDER_WAIT_MS, videoWait } from "../walkthrough-announcement/walkthrough-video-limits";
import type { LecturePart } from "./lectureProject";
import { MAX_CAPTION_CUES, MAX_CAPTION_TEXT, type LectureCaptionDraft } from "./lecture-captions";

type CaptionAudioSource = { blob: Blob; duration: number; kind: "video" | "audio" };

export function lectureCaptionAudioSource(part: LecturePart): CaptionAudioSource | undefined {
  if (part.audioMode === "source") return { blob: part.source, duration: part.duration, kind: "video" };
  if (part.output) return { blob: part.output, duration: part.duration, kind: "video" };
  if (part.audioMode === "take" && !part.mixSourceAudio && part.take) {
    return { blob: part.take.blob, duration: Math.min(part.take.duration, part.duration), kind: "audio" };
  }
}

function alignMilliseconds(seconds: number): string {
  return String(Math.floor(seconds * 1000 + 1e-8) / 1000);
}

/** Existing transcription returns words only; estimate reviewable timing within the audio chunk. */
export function captionDraftsFromTranscript(transcript: string, start: number, end: number, maxCharacters = 84): LectureCaptionDraft[] {
  const groups: string[] = [];
  let line = "";
  for (const word of transcript.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > maxCharacters) { groups.push(line); line = ""; }
    line += `${line ? " " : ""}${word}`;
  }
  if (line) groups.push(line);
  const total = groups.reduce((size, group) => size + group.length, 0);
  let sent = 0;
  return groups.map((text) => {
    const from = alignMilliseconds(start + (end - start) * sent / total);
    sent += text.length;
    return { id: crypto.randomUUID(), start: from, end: alignMilliseconds(start + (end - start) * sent / total), text };
  });
}

const browserAudio = {
  context: () => new AudioContext(),
  decode: decodeBlobToMono,
  extract: extractAudioOnly,
  transcribe: transcribeWalkthroughChunk,
};

const recordingDeckAudio = {
  ...browserAudio,
  // The fallback plays the video in real time. Bound it so a silent video
  // can continue to the visual evidence instead of waiting its full runtime.
  extract: (blob: Blob, progress?: (percent: number) => void, signal?: AbortSignal) =>
    extractAudioOnly(blob, progress, AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(30_000)])),
};

async function readLectureSpeech(
  source: CaptionAudioSource, signal: AbortSignal, progress: (value: string) => void, audio: typeof browserAudio,
  chunkSeconds: number, onSpeech: (text: string, start: number, end: number) => void,
  skipEncodedSilence = false,
): Promise<void> {
  if (!source.blob.size || source.blob.size > VIDEO_MAX_BYTES || !Number.isFinite(source.duration) || source.duration <= 0 || source.duration > VIDEO_MAX_SECONDS) {
    throw new Error("Automatic captions support up to 20 minutes and 250 MB. Import captions for longer or larger videos.");
  }
  signal.throwIfAborted();
  const ctx = audio.context();
  try {
    const decode = (blob: Blob) => videoWait(() => audio.decode(ctx, blob), signal, VIDEO_LOCAL_WAIT_MS, "audio-decode-timeout");
    const complete = (samples: Float32Array) => samples.length > 0 && samples.length / LIVE_SAMPLE_RATE >= source.duration - Math.min(2, source.duration * 0.02);
    progress("Reading the audible audio…");
    let mono: Float32Array | undefined;
    try { mono = await decode(source.blob); } catch (error) {
      signal.throwIfAborted();
      if (source.kind !== "video" || error instanceof Error && error.message === "audio-decode-timeout") {
        throw new Error("The browser could not read this audio. Try importing a caption file.");
      }
    }
    if ((!mono || !complete(mono)) && source.kind === "video") {
      try {
        mono = await decode(await audio.extract(source.blob, (percent) => progress(`Reading video audio (${percent}%)…`), signal));
      } catch {
        signal.throwIfAborted();
        throw new Error("The browser could not read the video's complete audio. Try importing a caption file.");
      }
    }
    if (!mono || !complete(mono)) throw new Error("The browser could not read the full audio track.");
    const plans = planTranscriptChunks(Math.min(source.duration, mono.length / LIVE_SAMPLE_RATE), chunkSeconds);
    for (const plan of plans) {
      signal.throwIfAborted();
      progress(`Transcribing audio ${plan.index + 1} of ${plans.length}…`);
      const samples = sliceMonoSamples(mono, LIVE_SAMPLE_RATE, plan);
      if (!samples.some((value) => value !== 0)) continue;
      const wav = encodeWav(samples, LIVE_SAMPLE_RATE);
      // Video-only WebAudio fallbacks may produce tiny nonzero floats. Inspect
      // the actual 16-bit PCM payload after encodeWav's 44-byte header so an
      // all-silent provider input cannot become invented recording evidence.
      if (skipEncodedSilence && !new Uint8Array(wav, 44).some((byte) => byte !== 0)) continue;
      const audioData = base64FromArrayBuffer(wav);
      if (!checkWireBudget(audioData.length, "Caption audio").ok) throw new Error("A caption audio chunk is too large to send.");
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(VIDEO_PROVIDER_WAIT_MS)]);
      let result: Awaited<ReturnType<typeof transcribeWalkthroughChunk>>;
      try { result = await audio.transcribe(audioData, { provider: "gemini" }, requestSignal); } catch {
        signal.throwIfAborted();
        throw new Error(`Could not transcribe audio chunk ${plan.index + 1}. Try again or import captions.`);
      }
      signal.throwIfAborted();
      if ("error" in result) throw new Error(result.error);
      if (result.text.trim()) onSpeech(result.text.trim(), plan.startSec, plan.endSec);
    }
  } finally {
    if (ctx.state !== "closed") void ctx.close().catch(() => undefined);
  }
}

export class NoLectureSpeechError extends Error {
  constructor() { super("Gemini did not detect speech in the selected audio."); this.name = "NoLectureSpeechError"; }
}

export async function transcribeLectureCaptions(source: CaptionAudioSource, signal: AbortSignal, progress: (value: string) => void, audio = browserAudio, skipEncodedSilence = false): Promise<LectureCaptionDraft[]> {
  const drafts: LectureCaptionDraft[] = [];
  await readLectureSpeech(source, signal, progress, audio, 15, (text, start, end) => {
    const newDrafts = captionDraftsFromTranscript(text, start, end);
    if (drafts.length + newDrafts.length > MAX_CAPTION_CUES || newDrafts.some((draft) => draft.text.length > MAX_CAPTION_TEXT)) {
      throw new Error("The transcript is too long for one caption track. Import a caption file or use a shorter video.");
    }
    drafts.push(...newDrafts);
  }, skipEncodedSilence);
  if (!drafts.length) throw new NoLectureSpeechError();
  return drafts;
}

export async function transcribeLectureRecordingSpeech(part: LecturePart, signal: AbortSignal, progress: (value: string) => void, audio = recordingDeckAudio) {
  const lines: string[] = [];
  let used = 0;
  let truncated = false;
  await readLectureSpeech({ blob: part.source, duration: part.duration, kind: "video" }, signal, progress, audio, TRANSCRIBE_CHUNK_SECONDS, (text, start, end) => {
    const line = `[${Math.floor(start)}–${Math.ceil(end)} s] ${text}`;
    const room = VIDEO_NARRATION_CHARS - used;
    if (line.length > room) truncated = true;
    if (room > 0) lines.push(line.slice(0, room));
    used += Math.min(line.length + 1, room);
  }, true);
  return { text: lines.join("\n"), truncated };
}
