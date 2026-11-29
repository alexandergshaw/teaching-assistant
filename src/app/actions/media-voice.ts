"use server";

import { splitNarrationText } from "@/lib/narration-chunks";
import { expressiveSynthesisText, isNarrationVoiceOptions, stripNarrationMarkup, type NarrationVoiceOptions } from "@/lib/lecture-narration-delivery";
import { saveRecordingFile, getRecordingFileUrl } from "@/lib/recording-files";
import { createServiceClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/supabase/auth";
import type { AppUserRole } from "@/lib/supabase/app-users";
import { getUserStyle, saveUserStyle } from "@/lib/user-style";
import { checkWireBudget, sumBase64WireBytes } from "@/lib/upload-budget";

// ── Voice / writing style (ElevenLabs + user_style) ─────────────────────────
// Split out of media.ts (which was pushing the 1000-line cap) with no
// behaviour change - every export below keeps its exact name, signature, and
// semantics from before the split.

/** Whether the ElevenLabs voice API is configured (for the UI to gate buttons). */
export async function voiceConfiguredAction(): Promise<{ configured: boolean }> {
  try {
    await requireUser();
    return { configured: !!process.env.ELEVENLABS_API_KEY?.trim() };
  } catch {
    return { configured: false };
  }
}

/** List available ElevenLabs stock voices. */
export async function listElevenVoicesAction(): Promise<
  { voices: Array<{ voiceId: string; name: string; category: string }> } | { error: string }
> {
  try {
    await requireUser();
    const key = process.env.ELEVENLABS_API_KEY?.trim();
    if (!key) return { error: "Voice generation is not configured. Set ELEVENLABS_API_KEY." };
    const res = await fetch("https://api.elevenlabs.io/v1/voices", {
      headers: { "xi-api-key": key },
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return { error: `Voice service error (HTTP ${res.status})${detail ? `: ${detail.slice(0, 200)}` : ""}` };
    }
    const data = (await res.json().catch(() => null)) as { voices?: Array<{
      voice_id?: string; name?: string; category?: string;
      voice_verification?: { requires_verification?: boolean; is_verified?: boolean } | null;
    }> } | null;
    if (!data?.voices) return { error: "Could not fetch voice list." };
    const voices = data.voices
      .filter((v) => v.voice_id && v.name && !(v.voice_verification?.requires_verification && !v.voice_verification.is_verified))
      .map((v) => ({
        voiceId: v.voice_id!,
        name: v.name!,
        category: v.category ?? "",
      }));
    return { voices };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not list voices." };
  }
}

/** Get the user's voice and writing style settings. */
export async function getUserStyleAction(): Promise<
  { style: { voiceId: string | null; voiceSampleName: string | null; hasVoiceSample: boolean; writingSample: string | null } } | { error: string }
> {
  try {
    const user = await requireUser();
    const supabase = createServiceClient();
    const style = await getUserStyle(supabase, user.id);
    return {
      style: {
        voiceId: style?.voiceId ?? null,
        voiceSampleName: style?.voiceSampleName ?? null,
        hasVoiceSample: !!style?.voiceSamplePath,
        writingSample: style?.writingSample ?? null,
      },
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not load your voice and writing settings." };
  }
}

/** Save or update the writing sample (capped at 20k chars; empty clears it). */
export async function saveWritingSampleAction(text: string): Promise<{ ok: true } | { error: string }> {
  try {
    const user = await requireUser();
    const supabase = createServiceClient();
    const trimmed = text.trim();
    if (trimmed.length > 20_000) {
      return { error: "Keep the writing sample under 20,000 characters." };
    }
    await saveUserStyle(supabase, user.id, {
      writingSample: trimmed || null,
    });
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save your writing sample." };
  }
}

/**
 * Create a cloned voice from audio samples and select it for narration.
 * Uploads the first sample file and stores voice_id and sample metadata.
 * Existing provider voices stay in the ElevenLabs library.
 */
export async function setVoiceCloneAction(
  name: string,
  files: Array<{ base64: string; mimeType: string; fileName: string }>
): Promise<{ voiceId: string } | { error: string }> {
  try {
    const user = await requireUser();
    const supabase = createServiceClient();

    // Use the existing createVoiceCloneAction flow
    const cloneResult = await createVoiceCloneAction(name, files);
    if ("error" in cloneResult) {
      return cloneResult;
    }

    const newVoiceId = cloneResult.voiceId;

    // Upload the first sample file
    if (!files.length) {
      return { error: "No audio samples provided." };
    }

    const firstFile = files[0];
    const bytes = Buffer.from(firstFile.base64, "base64");
    const blob = new Blob([new Uint8Array(bytes)], { type: firstFile.mimeType || "audio/mpeg" });

    const recordingFile = await saveRecordingFile(supabase, user.id, blob, {
      name: `Voice sample - ${name}`,
      kind: "file",
      mimeType: firstFile.mimeType || "audio/mpeg",
      durationSec: null,
      source: "voice-sample",
    });

    // Save the new voice settings
    await saveUserStyle(supabase, user.id, {
      voiceId: newVoiceId,
      voiceSamplePath: recordingFile.storagePath,
      voiceSampleName: recordingFile.name,
    });

    return { voiceId: newVoiceId };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not set up your cloned voice." };
  }
}

/** Clear the saved clone selection and its sample without deleting the provider voice. */
export async function removeVoiceCloneAction(): Promise<{ ok: true } | { error: string }> {
  try {
    const user = await requireUser();
    const supabase = createServiceClient();

    const style = await getUserStyle(supabase, user.id);
    if (!style?.voiceSamplePath) {
      return { ok: true };
    }

    const { data, error } = await supabase.from("user_style")
      .update({ voice_id: null, voice_sample_path: null, voice_sample_name: null, updated_at: new Date().toISOString() })
      .eq("user_id", user.id).eq("voice_sample_path", style.voiceSamplePath).select("user_id").maybeSingle();
    if (error) return { error: "Could not clear the saved clone." };
    if (!data) return { error: "The account voice changed. Refresh before clearing it." };

    try {
      await supabase.storage.from("recordings").remove([style.voiceSamplePath]);
    } catch {
      // The signed account selection has already been cleared.
    }

    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not remove your cloned voice." };
  }
}

/** Get a signed URL for the stored voice sample (3600s expiration). */
export async function getVoiceSampleUrlAction(): Promise<{ url: string } | { error: string }> {
  try {
    const user = await requireUser();
    const supabase = createServiceClient();

    const style = await getUserStyle(supabase, user.id);
    if (!style?.voiceSamplePath) {
      return { error: "No voice sample stored." };
    }

    const url = await getRecordingFileUrl(
      supabase,
      {
        id: "",
        name: "",
        kind: "file",
        mimeType: "",
        sizeBytes: 0,
        durationSec: null,
        storagePath: style.voiceSamplePath,
        source: null,
        origin: null,
        workflowName: null,
        workflowId: null,
        workflowRunId: null,
        createdAt: "",
      },
      3600
    );
    return { url };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not get the voice sample URL." };
  }
}

/**
 * Resolve the narration voice ID for the given user.
 * Resolution order: voiceIdOverride -> user_style.voice_id -> env
 * ELEVENLABS_VOICE_ID (owner only) -> stock.
 *
 * RULING 125: `ELEVENLABS_VOICE_ID` is the owner's own cloned voice
 * (src/lib/supabase/auth.ts:295 names "the cloned voice/avatar" as an
 * owner-private capability alongside Canvas and GITHUB_TOKEN). The env
 * fallback is therefore gated on `role === "owner"`, the same shape
 * `resolveCanvasCredential` uses in src/lib/canvas-credentials.ts:220 -
 * contained at the read site, not by tightening either caller's guard. A
 * non-owner with no stored voice of their own, and any owner with no stored
 * voice, both fall through to the same hard-coded stock voice id
 * ("21m00Tcm4TlvDq8ikWAM", ElevenLabs' public "Rachel" voice - see the doc
 * comment on synthesizeNarrationAction below) that was already the default
 * here before this ruling; nothing about that default changes for anyone.
 * A caller-supplied override still wins for both roles, unchanged.
 */
async function resolveNarrationVoiceId(
  userId: string,
  role: AppUserRole | undefined,
  voiceIdOverride?: string
): Promise<string> {
  if (voiceIdOverride?.trim()) {
    return voiceIdOverride.trim();
  }

  const supabase = createServiceClient();
  const style = await getUserStyle(supabase, userId);
  if (style?.voiceId) {
    return style.voiceId;
  }

  if (role === "owner") {
    const envVoiceId = process.env.ELEVENLABS_VOICE_ID?.trim();
    if (envVoiceId) {
      return envVoiceId;
    }
  }

  return "21m00Tcm4TlvDq8ikWAM";
}

/**
 * Internal helper: make one ElevenLabs text-to-speech call and return the audio buffer.
 * Throws on !res.ok with the formatted error text.
 */
async function synthesizeSegment(
  key: string,
  voiceId: string,
  text: string,
  expressive = false,
  signal?: AbortSignal,
): Promise<Buffer> {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify(expressive ? { text, model_id: "eleven_v4" }
      : { text, model_id: "eleven_multilingual_v2", voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
    ...(signal && { signal }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    if (/quota_exceeded|insufficient_(?:credits|quota)|credit_limit|character_limit_reached/i.test(detail) || res.status === 402) {
      throw new Error("ElevenLabs has insufficient credits. Check your ElevenLabs usage or add credits, then retry narration.");
    }
    if (res.status === 429) throw new Error("ElevenLabs is receiving too many requests. Wait briefly, then retry this narration.");
    if (expressive && /model_not_available|model_not_found|voice_not_available|unsupported_model/i.test(detail)) {
      throw new Error("ElevenLabs could not use Eleven v4 with the selected voice. Check model access, choose another voice, or select Neutral delivery.");
    }
    throw new Error(`Voice service error (HTTP ${res.status})${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Synthesize one narration segment with ElevenLabs and return it as base64
 * MP3. Called per slide so responses stay small. Uses ELEVENLABS_API_KEY and
 * optional ELEVENLABS_VOICE_ID (defaults to the standard "Rachel" voice until
 * the user's cloned voice id is configured).
 */
export async function synthesizeNarrationAction(
  text: string,
  voiceIdOverride?: string,
  options?: NarrationVoiceOptions,
  signal?: AbortSignal,
): Promise<{ base64: string; mimeType: string } | { error: string }> {
  try {
    const user = await requireUser();
    const key = process.env.ELEVENLABS_API_KEY?.trim();
    if (!key) return { error: "Voice generation is not configured. Set ELEVENLABS_API_KEY (and ELEVENLABS_VOICE_ID for your cloned voice)." };
    const t = text.trim();
    if (!t) return { error: "Nothing to synthesize." };
    if (t.length > 4000) return { error: "That segment is too long for one synthesis call." };
    if (options !== undefined && !isNarrationVoiceOptions(t, options)) return { error: "The delivery phrases do not match this narration. Review the cue and try again." };
    signal?.throwIfAborted();
    const voiceId = await resolveNarrationVoiceId(user.id, user.role, voiceIdOverride);
    signal?.throwIfAborted();
    const expressive = !!options && options.expressive !== false;
    const speech = options ? (expressive ? expressiveSynthesisText(options.phrases) : stripNarrationMarkup(t).trim()) : t;
    if (!speech.trim()) return { error: "Nothing to synthesize." };
    const buf = await synthesizeSegment(key, voiceId, speech, expressive, signal);
    return { base64: buf.toString("base64"), mimeType: "audio/mpeg" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not synthesize audio." };
  }
}

/**
 * Synthesize a long narration script by automatically chunking it into segments
 * (sentence-safe splits, max 3800 chars each) and concatenating the audio.
 * Handles scripts up to ~38k chars (about 10 segments, 25 minutes of speech).
 * Returns concatenated MPEG audio frames (standard players read as one stream).
 */
export async function synthesizeLongNarrationAction(
  text: string,
  voiceIdOverride?: string
): Promise<{ base64: string; mimeType: string; segments: number } | { error: string }> {
  try {
    const user = await requireUser();
    const key = process.env.ELEVENLABS_API_KEY?.trim();
    if (!key) return { error: "Voice generation is not configured. Set ELEVENLABS_API_KEY (and ELEVENLABS_VOICE_ID for your cloned voice)." };
    const t = text.trim();
    if (!t) return { error: "Nothing to synthesize." };
    // 10-chunk ceiling keeps the call inside the platform's 60s function cap.
    if (t.length > 38_000) return { error: "The script is too long to narrate (about 25 minutes of speech). Reduce the script minutes." };
    const voiceId = await resolveNarrationVoiceId(user.id, user.role, voiceIdOverride);
    const chunks = splitNarrationText(t);
    if (chunks.length > 10) return { error: "The script is too long to narrate (about 25 minutes of speech). Reduce the script minutes." };
    const buffers: Buffer[] = [];
    for (let i = 0; i < chunks.length; i++) {
      try {
        const buf = await synthesizeSegment(key, voiceId, chunks[i]);
        buffers.push(buf);
      } catch (err) {
        return { error: `Segment ${i + 1} of ${chunks.length}: ${err instanceof Error ? err.message : "Could not synthesize audio."}` };
      }
    }
    // ElevenLabs returns raw MPEG audio frames; byte concatenation of consecutive
    // segments plays as one continuous stream in standard players.
    const payload = Buffer.concat(buffers);
    return { base64: payload.toString("base64"), mimeType: "audio/mpeg", segments: chunks.length };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not synthesize audio." };
  }
}

/**
 * Create an ElevenLabs instant voice clone from uploaded audio samples and
 * return its voice id. Samples must fit the shared upload wire budget (see
 * `@/lib/upload-budget`) - ElevenLabs instant cloning itself needs only 1-3
 * minutes of audio, comfortably under 1MB compressed, so the real constraint
 * here is Vercel's request body cap, not the model.
 */
export async function createVoiceCloneAction(
  name: string,
  files: Array<{ base64: string; mimeType: string; fileName: string }>
): Promise<{ voiceId: string } | { error: string }> {
  try {
    await requireUser();
    const key = process.env.ELEVENLABS_API_KEY?.trim();
    if (!key) return { error: "Set ELEVENLABS_API_KEY to create a voice clone." };
    if (!name.trim()) return { error: "Name the voice (e.g. your own name)." };
    if (!files.length) return { error: "Upload at least one audio sample." };
    // Budget the COMBINED wire size of every sample, not each file alone -
    // several individually-small samples can still add up to a request body
    // Vercel's platform layer rejects before this function ever runs.
    const wireBudget = checkWireBudget(sumBase64WireBytes(files.map((f) => f.base64)), "The total size of your samples");
    if (!wireBudget.ok) return { error: wireBudget.error ?? "Samples are too large to upload in one request." };
    const form = new FormData();
    form.append("name", name.trim());
    for (const f of files) {
      const bytes = Buffer.from(f.base64, "base64");
      form.append("files", new Blob([new Uint8Array(bytes)], { type: f.mimeType || "audio/mpeg" }), f.fileName || "sample.mp3");
    }
    const res = await fetch("https://api.elevenlabs.io/v1/voices/add", {
      method: "POST",
      headers: { "xi-api-key": key },
      body: form,
    });
    const data = (await res.json().catch(() => null)) as { voice_id?: string; detail?: { message?: string } | string } | null;
    if (!res.ok || !data?.voice_id) {
      const msg = typeof data?.detail === "string" ? data.detail : data?.detail?.message;
      if (msg && msg.toLowerCase().includes("does not include instant voice cloning")) {
        return { error: "Your ElevenLabs plan does not include instant voice cloning (it needs Starter or higher). Pick a ready-made voice below instead - all narration features work with it." };
      }
      return { error: `Voice clone failed (HTTP ${res.status})${msg ? `: ${msg.slice(0, 200)}` : ""}` };
    }
    return { voiceId: data.voice_id };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not create the voice clone." };
  }
}
