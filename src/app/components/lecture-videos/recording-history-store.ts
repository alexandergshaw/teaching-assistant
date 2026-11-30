import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/types";
import type { RecordingHistoryFileRow, RecordingHistoryKind } from "@/lib/supabase/types.recording-history";
import { lectureDownloads, type LectureDownload } from "./lecture-downloads";
import { lectureAnnouncementDownload } from "./lecture-output-downloads";
import { recordingProjectMedia } from "./lecture-project-media";
import { partFromVideo } from "./lectureMedia";
import type { LecturePart, LectureProject } from "./lectureProject";

export type { RecordingHistoryKind };
export type RecordingHistoryRow = {
  id: string; title: string; originalName: string; createdAt: string; duration: number;
  dateBasis?: "saved" | "file-modified" | "imported";
};
export type RecordingHistoryFile = {
  id: string; recordingId: string; kind: RecordingHistoryKind; variant: string;
  label: string; fileName: string; version: number; createdAt: string; prompt: string; previousId: string | null;
};
export type RecordingHistoryQuery = { query: string; sort: "name" | "date"; ascending: boolean; page: number; pageSize?: number };
export type RecordingOutputWrite = {
  recordingId: string; requestId: string; kind: RecordingHistoryKind; file: LectureDownload;
  prompt?: string; previousId?: string | null; settings?: Json;
};

const fileColumns = "id,recording_id,kind,variant,label,file_name,version,created_at,prompt,previous_id";
type FileMetadata = Pick<RecordingHistoryFileRow, "id" | "recording_id" | "kind" | "variant" | "label" | "file_name" | "version" | "created_at" | "prompt" | "previous_id">;
function fileMetadata(row: FileMetadata): RecordingHistoryFile {
  return { id: row.id, recordingId: row.recording_id, kind: row.kind, variant: row.variant, label: row.label,
    fileName: row.file_name, version: row.version, createdAt: row.created_at, prompt: row.prompt, previousId: row.previous_id };
}

function titleText(title: string) {
  const trimmed = title.trim();
  if (!trimmed || Array.from(trimmed).length > 500) throw new Error("Use a recording title between 1 and 500 characters.");
  return trimmed;
}

function legacyOutputKind(file: LectureDownload): RecordingHistoryKind {
  if (file.kind === "slides" || file.kind === "announcement") return file.kind;
  if (file.kind === "narration" || file.kind === "narrated" || (file.kind === "transcript" && file.label.includes("cue script"))) return "narration";
  return "captions";
}

export class RecordingHistoryStore {
  private readonly media;
  constructor(private readonly client: SupabaseClient<Database>, private readonly account: string) {
    this.media = recordingProjectMedia(client, account);
  }

  async list({ query, sort, ascending, page, pageSize = 25 }: RecordingHistoryQuery) {
    if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100)
      throw new Error("Invalid recording history page.");
    const { data, count, error } = await this.client.rpc("search_recording_history", { p_query: query.trim() }, { count: "exact" })
      .select("id,title,title_sort,original_name,created_at,date_basis,duration").eq("user_id", this.account)
      .order(sort === "name" ? "title_sort" : "created_at", { ascending }).order("id", { ascending })
      .range(page * pageSize, (page + 1) * pageSize - 1);
    if (error) throw error;
    const rows: RecordingHistoryRow[] = (data ?? []).map(row => ({
      id: row.id, title: row.title, originalName: row.original_name, createdAt: row.created_at, dateBasis: row.date_basis, duration: row.duration,
    }));
    return { rows, total: count ?? rows.length };
  }

  async children(recordingId: string): Promise<RecordingHistoryFile[]> {
    const children: RecordingHistoryFile[] = [];
    const batch = 100;
    for (let offset = 0; ; offset += batch) {
      const { data, error } = await this.client.from("recording_history_outputs").select(fileColumns)
        .eq("user_id", this.account).eq("recording_id", recordingId)
        .order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + batch - 1);
      if (error) throw error;
      children.push(...(data ?? []).map(fileMetadata));
      if (!data || data.length < batch) return children;
    }
  }

  async saveSource(part: LecturePart, imported = false): Promise<boolean> {
    const table = this.client.from("recording_history_sources");
    const existing = await table.select("id").eq("user_id", this.account).eq("id", part.id).maybeSingle();
    if (existing.error) throw existing.error;
    if (existing.data) return false;
    const title = Array.from(part.title.trim() || part.source.name || "Recording").slice(0, 500).join("");
    const source = await this.media.encode(part.source);
    const modified = imported && part.source.lastModified > 0 && part.source.lastModified <= Date.now() ? new Date(part.source.lastModified) : null;
    const { error } = await table.insert({ user_id: this.account, id: part.id, title, original_name: part.source.name,
      ...(modified ? { created_at: modified.toISOString(), date_basis: "file-modified" } : imported ? { date_basis: "imported" } : {}),
      duration: part.duration, title_origin: imported ? "manual" : "filename",
      source_ref: { media: source, focus: part.focus, mixSourceAudio: part.mixSourceAudio ?? false, watchUrl: part.watchUrl } });
    if (error?.code === "23505") return false;
    if (error) throw error;
    return true;
  }

  async suggestTitle(id: string, title: string): Promise<boolean> {
    const { data, error } = await this.client.from("recording_history_sources").update({ title: titleText(title), title_origin: "suggested" })
      .eq("user_id", this.account).eq("id", id).eq("title_origin", "filename").select("id").maybeSingle();
    if (error) throw error;
    return Boolean(data);
  }

  async rename(id: string, title: string): Promise<void> {
    const { error } = await this.client.from("recording_history_sources").update({ title: titleText(title), title_origin: "manual" })
      .eq("user_id", this.account).eq("id", id).select("id").single();
    if (error) throw error;
  }

  async loadPart(id: string): Promise<LecturePart> {
    const { data, error } = await this.client.from("recording_history_sources").select("id,title,duration,original_name,source_ref")
      .eq("user_id", this.account).eq("id", id).single();
    if (error) throw error;
    const ref = data.source_ref;
    if (!ref || typeof ref !== "object" || Array.isArray(ref)) throw new Error("Invalid archived recording.");
    let source: File;
    if (typeof ref.libraryPath === "string") {
      if (!ref.libraryPath.startsWith(this.account + "/")) throw new Error("Invalid archived recording path.");
      const download = await this.client.storage.from("recordings").download(ref.libraryPath);
      if (download.error) throw download.error;
      if (typeof ref.size === "number" && ref.size > 0 && download.data.size !== ref.size) throw new Error("The archived recording is incomplete.");
      const extension = ref.libraryPath.match(/\.[a-z0-9]{1,12}$/i)?.[0] ?? "";
      const name = data.original_name.toLowerCase().endsWith(extension.toLowerCase()) ? data.original_name : data.original_name + extension;
      source = new File([download.data], name, { type: typeof ref.mime === "string" ? ref.mime : download.data.type });
    } else {
      const blob = await this.media.decode(ref.media ?? null);
      if (!(blob instanceof File)) throw new Error("Archived source media is unavailable.");
      source = blob;
    }
    return { id: data.id, title: data.title, duration: data.duration || (await partFromVideo(source)).duration, source,
      focus: typeof ref.focus === "string" ? ref.focus : "", watchUrl: typeof ref.watchUrl === "string" ? ref.watchUrl : "",
      mixSourceAudio: ref.mixSourceAudio === true, audioMode: "cues", cues: [] };
  }

  async openFile(id: string): Promise<Blob> {
    const { data, error } = await this.client.from("recording_history_outputs").select("media_ref")
      .eq("user_id", this.account).eq("id", id).single();
    if (error) throw error;
    const blob = await this.media.decode(data.media_ref);
    if (!(blob instanceof Blob) || !blob.size) throw new Error("Archived output media is unavailable.");
    return blob;
  }

  async readLinkedPreviousIds(file: RecordingHistoryFile, sourceIds: string[]): Promise<Map<string, string>> {
    const table = this.client.from("recording_history_outputs");
    const previous = await table.select("request_id").eq("user_id", this.account)
      .eq("recording_id", file.recordingId).eq("id", file.id).single();
    if (previous.error) throw previous.error;
    const siblings = await table.select("recording_id,id").eq("user_id", this.account)
      .eq("request_id", previous.data.request_id).eq("kind", file.kind).eq("variant", file.variant).in("recording_id", sourceIds);
    if (siblings.error) throw siblings.error;
    return new Map(siblings.data.map(row => [row.recording_id, row.id]));
  }

  async readSettings(id: string): Promise<Json> {
    const { data, error } = await this.client.from("recording_history_outputs").select("settings")
      .eq("user_id", this.account).eq("id", id).single();
    if (error) throw error;
    return data.settings;
  }

  async saveAnnouncementEdit(previous: RecordingHistoryFile, text: string, requestId: string) {
    if (previous.variant !== "announcement" || !text.trim()) throw new Error("Choose a nonempty announcement.");
    const settings = await this.readSettings(previous.id);
    const linked = settings && typeof settings === "object" && !Array.isArray(settings) ? settings.sourceRecordingIds : undefined;
    const ids = Array.isArray(linked) ? linked.filter((id): id is string => typeof id === "string") : [previous.recordingId];
    if (!ids.includes(previous.recordingId)) throw new Error("The saved announcement source list is invalid.");
    const predecessors = ids.length === 1 ? new Map([[previous.recordingId, previous.id]]) : await this.readLinkedPreviousIds(previous, ids);
    if (predecessors.size !== ids.length) throw new Error("The linked announcement versions are incomplete.");
    const file: LectureDownload = { id: previous.id, kind: "announcement", label: previous.label, fileName: previous.fileName,
      blob: new Blob([text], { type: "text/markdown;charset=utf-8" }) };
    for (const recordingId of ids) {
      await this.saveOutput({ recordingId, requestId, kind: "announcement", file, previousId: predecessors.get(recordingId), prompt: previous.prompt, settings });
    }
  }

  async saveOutput(write: RecordingOutputWrite): Promise<RecordingHistoryFile> {
    const { file } = write;
    if (file.kind === "original" || !file.blob.size) throw new Error("Choose a completed generated file to archive.");
    // After a response is lost, revalidate the request at the database without reuploading the artifact.
    const saved = await this.client.from("recording_history_outputs").select("media_ref")
      .eq("user_id", this.account).eq("recording_id", write.recordingId).eq("kind", write.kind)
      .eq("request_id", write.requestId).eq("variant", file.kind).maybeSingle();
    if (saved.error) throw saved.error;
    const { data, error } = await this.client.rpc("save_recording_history_output", {
      p_recording: write.recordingId, p_request: write.requestId, p_kind: write.kind, p_variant: file.kind,
      p_label: file.label, p_name: file.fileName, p_prompt: write.prompt ?? "", p_previous: write.previousId ?? null,
      p_settings: write.settings ?? {}, p_media: saved.data?.media_ref ?? await this.media.encode(file.blob),
    }).single();
    if (error) throw error;
    return fileMetadata(data);
  }

  async importProject(project: LectureProject): Promise<void> {
    const imports = this.client.from("recording_history_imports");
    const completed = await imports.select("user_id").eq("user_id", this.account).maybeSingle();
    if (completed.error) throw completed.error;
    if (completed.data) return;
    const available = new Set(project.parts.map(part => part.id));
    const explicit = project.announcementPartIds;
    const ids = explicit ?? (project.parts.length === 1 ? [project.parts[0].id] : []);
    const linked = ids.length > 0 && ids.length <= 24 && new Set(ids).size === ids.length && ids.every(id => available.has(id));
    const announcement = linked ? lectureAnnouncementDownload(project) : undefined;
    for (const [index, part] of project.parts.entries()) {
      await this.saveSource(part, true);
      const existing = new Set((await this.children(part.id)).map(file => file.variant));
      const downloads = lectureDownloads(part, index).filter(file => file.kind !== "original");
      if (announcement && ids.includes(part.id)) downloads.push(announcement);
      for (const file of downloads) {
        if (!existing.has(file.kind)) await this.saveOutput({ recordingId: part.id, requestId: "legacy-current",
          kind: legacyOutputKind(file), file, settings: file.kind === "announcement" ? { imported: true, sourceRecordingIds: ids } : { imported: true } });
      }
    }
    const { error } = await imports.insert({ user_id: this.account });
    if (error && error.code !== "23505") throw error;
  }
}
