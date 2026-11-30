import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/types";
import { readRecordingAccountState, saveRecordingAccountState } from "@/lib/recording-account-state";
import { emptyProject, loadLectureProject, type LectureProject } from "./lectureProject";
import { LectureProjectMedia, recordingProjectMedia } from "./lecture-project-media";

function orderedJson(value: Json): string {
  return JSON.stringify(value, (_, item) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]));
  });
}

export class LectureProjectCloud {
  private media: LectureProjectMedia;
  constructor(private client: SupabaseClient<Database>, private account: string) {
    this.media = recordingProjectMedia(client, account);
  }

  async load(): Promise<{ project: LectureProject; revision: number }> {
    const row = await readRecordingAccountState(this.client, this.account, "lecture-project", "current");
    if (row) {
      if (!row.value || typeof row.value !== "object" || Array.isArray(row.value)
        || row.value.version !== 1 || !row.value.project) throw new Error("Unsupported saved project.");
      const project = await this.media.decode(row.value.project) as LectureProject;
      if (!project || !Array.isArray(project.parts)) throw new Error("Invalid saved project.");
      return { project: { ...emptyProject(), ...project }, revision: row.revision };
    }
    // The old IndexedDB key is the authenticated account ID. Never import another
    // account or a generic legacy key, and never consult local state over a cloud row.
    const local = typeof indexedDB === "undefined" ? null : await loadLectureProject(this.account);
    const project = local?.project ?? emptyProject();
    // Inserting with expected revision 0 prevents an import from overwriting a
    // project that another device saved while media was being uploaded.
    return { project, revision: await this.save(project, 0) };
  }

  async save(project: LectureProject, revision: number): Promise<number> {
    const value = { version: 1, project: await this.media.encode(project) };
    try {
      return await saveRecordingAccountState(this.client, this.account, "lecture-project", "current", value, revision);
    } catch (error) {
      // The server can commit before the response is lost. Reuse that revision
      // only when every field, including the media references, matches this save.
      const saved = await readRecordingAccountState(this.client, this.account, "lecture-project", "current").catch(() => null);
      if (saved && saved.revision > revision && orderedJson(saved.value) === orderedJson(value)) return saved.revision;
      throw error;
    }
  }
}
