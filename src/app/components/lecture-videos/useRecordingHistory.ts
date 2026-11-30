"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { titleRecordingAction } from "@/app/actions/recording-history-title";
import { createClient } from "@/lib/supabase/client";
import { extractVideoFrames } from "@/lib/narrate-video";
import { withBlobUrl } from "./lectureMedia";
import { recordingProjectMedia } from "./lecture-project-media";
import { RecordingHistoryArchiveQueue } from "./recording-history-archive";
import { lectureDownloads, type LectureDownload } from "./lecture-downloads";
import { requestLectureFileDownload } from "./lecture-output-downloads";
import { generateHistoryFiles } from "./recording-history-generation";
import { RecordingHistoryStore, type RecordingHistoryFile, type RecordingHistoryKind } from "./recording-history-store";
import type { LectureProject, LecturePart } from "./lectureProject";

function generationSettings(project: LectureProject) {
  const { title, goal, materials, materialFiles, guidance, sample, narrationDelivery, voice, institutionAcronym,
    voiceSelectionRequired, slideDeckBranding, slideDeckExemplar, announcementExemplar, resourceUrl, starterUrl } = project;
  return { title, goal, materials, materialFiles, guidance, sample, narrationDelivery, voice, institutionAcronym,
    voiceSelectionRequired, slideDeckBranding, slideDeckExemplar, announcementExemplar, resourceUrl, starterUrl };
}

export function useRecordingHistory(account: string, ready: boolean, current: () => LectureProject) {
  const [store] = useState(() => new RecordingHistoryStore(createClient(), account));
  const media = useMemo(() => recordingProjectMedia(createClient(), account), [account]);
  const [revision, bump] = useState(0);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const refresh = useCallback(() => bump(n => n + 1), []);
  const [archiveFailures, setArchiveFailures] = useState(0);
  const [archives] = useState(() => new RecordingHistoryArchiveQueue(store, setArchiveFailures, refresh));
  const currentRef = useRef(current);
  useEffect(() => { currentRef.current = current; }, [current]);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    store.importProject(currentRef.current()).then(() => { if (active) refresh(); })
      .catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [ready, store, refresh, attempt]);

  async function saveSource(part: LecturePart, onTitle?: (title: string) => void) {
    const created = await store.saveSource(part);
    refresh();
    if (!created) return;
    void (async () => {
      const signal = AbortSignal.timeout(30000);
      const { frames } = await withBlobUrl(part.source, url => extractVideoFrames(url, 3, { timestampNotes: "", signal }));
      const title = await titleRecordingAction(frames.slice(0, 3).map(f => f.base64), part.focus.slice(0, 2000));
      if (title && await store.suggestTitle(part.id, title)) { onTitle?.(title); refresh(); }
    })().catch(() => { /* The source retains its provisional title. */ });
  }

  async function generate(id: string, kind: RecordingHistoryKind, prompt: string, previous?: RecordingHistoryFile,
    progress: (s: string) => void = () => {}, signal: AbortSignal = new AbortController().signal) {
    const project = currentRef.current();
    let settings = generationSettings(project);
    let sourceIds = [id];
    if (previous) {
      const saved = await media.decode(await store.readSettings(previous.id));
      if (saved && typeof saved === "object" && !Array.isArray(saved)) {
        const { sourceRecordingIds, ...historicalSettings } = saved as Record<string, unknown>;
        settings = { ...settings, ...historicalSettings };
        if (kind === "announcement" && sourceRecordingIds !== undefined) {
          if (!Array.isArray(sourceRecordingIds) || sourceRecordingIds.length > 24 || !sourceRecordingIds.includes(id)
            || sourceRecordingIds.some(sourceId => typeof sourceId !== "string" || !sourceId.trim())
            || new Set(sourceRecordingIds).size !== sourceRecordingIds.length) throw new Error("The saved announcement source list is invalid.");
          sourceIds = sourceRecordingIds;
        }
      }
    }
    const sources: LecturePart[] = [];
    for (const sourceId of sourceIds) {
      signal.throwIfAborted();
      const part = await store.loadPart(sourceId);
      const editing = project.parts.find(p => p.id === sourceId);
      sources.push(editing ? { ...part, focus: editing.focus, watchUrl: editing.watchUrl, mixSourceAudio: editing.mixSourceAudio } : part);
    }
    const previousIds = previous && (sourceIds.length === 1
      ? new Map([[id, previous.id]]) : await store.readLinkedPreviousIds(previous, sourceIds));
    if (previousIds && previousIds.size !== sourceIds.length) throw new Error("Retry saving the earlier version before regenerating it.");
    signal.throwIfAborted();
    const files = await generateHistoryFiles(kind, sources, { ...project, ...settings }, account, prompt, signal, progress, previous?.variant);
    const targets = previous ? files.filter(f => f.kind === previous.variant) : files;
    if (!targets.length) throw new Error("The generator did not return the requested file.");
    signal.throwIfAborted();
    const archive = archives.enqueue({
      requestId: crypto.randomUUID(), kind, files: targets, resolveSources: async () => sources, prompt, previousIds,
      encodeSettings: () => media.encode({ ...settings, sourceRecordingIds: sourceIds }),
    });
    const primary = kind === "captions" ? "captioned-original" : kind === "narration" ? "narrated" : kind;
    requestLectureFileDownload(targets.find(file => file.kind === primary) ?? targets[0]);
    return await archive ? "archived" : "archive-pending";
  }

  async function archiveDownload(file: LectureDownload, project: LectureProject, sourceIds?: readonly string[]) {
    const ids = [...new Set(file.kind === "announcement"
      ? sourceIds ?? project.announcementPartIds ?? [] : [file.id.split(":")[0]])];
    if (!ids.length || file.kind === "original") return;
    const part = project.parts.find(p => p.id === ids[0]);
    const kind = file.kind === "slides" || file.kind === "announcement" ? file.kind : (file.kind === "narrated" || file.kind === "narration") ? "narration" : "captions";
    const companions = kind === "captions" ? ["transcript", "captions"] : kind === "narration" ? ["transcript", "narration"] : [];
    const files = part ? [file, ...lectureDownloads(part, 0).filter(f => f.kind !== file.kind && companions.includes(f.kind))] : [file];
    const settings = generationSettings(project);
    await archives.enqueue({
      requestId: crypto.randomUUID(), kind, files,
      resolveSources: async () => {
        const sources: LecturePart[] = [];
        for (const id of ids) sources.push(project.parts.find(p => p.id === id) ?? await store.loadPart(id));
        return sources;
      },
      encodeSettings: () => media.encode({ ...settings, sourceRecordingIds: ids }),
    });
  }
  return {
    store, revision, refresh, error, generate, saveSource, archiveDownload, archiveFailures,
    retryArchive: () => { void archives.retry(); },
    setError, retry: () => { setError(""); retry(n => n + 1); },
  };
}
