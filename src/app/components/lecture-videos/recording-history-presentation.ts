import type { RecordingHistoryFile } from "./recording-history-store";

export const HISTORY_OUTPUTS = [
  { kind: "captions", label: "CC", description: "captions" },
  { kind: "narration", label: "Narration", description: "narration" },
  { kind: "announcement", label: "Announcement", description: "an announcement" },
  { kind: "slides", label: "Slides", description: "slides" },
] as const;

export function historyVersions(files: RecordingHistoryFile[], earlier: boolean): RecordingHistoryFile[] {
  const sorted = [...files].sort((a, b) => b.version - a.version || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  if (earlier) return sorted;
  const latest = new Map<string, RecordingHistoryFile>();
  for (const file of sorted) {
    const key = `${file.kind}:${file.variant}`;
    if (!latest.has(key)) latest.set(key, file);
  }
  return [...latest.values()];
}

export function historyDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "Duration unavailable";
  const rounded = Math.round(seconds);
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
}

export function historyDate(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? date.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }) : "Date unavailable";
}
