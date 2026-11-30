import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/types";

export const LECTURE_MEDIA_BUCKET = "recording-workspace";
export const LECTURE_MEDIA_CHUNK_BYTES = 4 * 1024 * 1024;
type MediaReference = {
  __lectureMedia: 1; paths: string[]; size: number; type: string;
  name?: string; lastModified?: number;
};

const sharedMedia = new WeakMap<SupabaseClient<Database>, Map<string, LectureProjectMedia>>();

function retryableUpload(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const status = Number("statusCode" in error ? error.statusCode : "status" in error ? error.status : 0);
  const message = "message" in error ? String(error.message) : "";
  return status === 408 || status === 429 || (status >= 500 && status <= 599)
    || /failed to fetch|fetch failed|network(?:error| request failed)|load failed|timed? ?out/i.test(message);
}

async function uploadRecordingChunk(storage: ReturnType<SupabaseClient<Database>["storage"]["from"]>, path: string, chunk: Blob) {
  const send = async () => {
    const { error } = await storage.upload(path, chunk, { contentType: "application/octet-stream", upsert: false });
    if (error) throw error;
  };
  try {
    await send();
  } catch (first) {
    if (!retryableUpload(first)) throw first;
    await new Promise(resolve => setTimeout(resolve, 250));
    try {
      await send();
    } catch (second) {
      // A lost response may leave a complete object at this immutable key.
      const message = second && typeof second === "object" && "message" in second ? String(second.message) : "";
      if (!/already exists|duplicate/i.test(message)) throw second;
      const existing = await storage.download(path);
      if (existing.error || existing.data?.size !== chunk.size) throw second;
      const [stored, expected] = await Promise.all([existing.data.arrayBuffer(), chunk.arrayBuffer()]);
      const bytes = new Uint8Array(expected);
      if (!new Uint8Array(stored).every((byte, i) => byte === bytes[i])) throw second;
    }
  }
}

export function recordingProjectMedia(client: SupabaseClient<Database>, account: string) {
  const accounts = sharedMedia.get(client) ?? new Map<string, LectureProjectMedia>();
  sharedMedia.set(client, accounts);
  const media = accounts.get(account) ?? new LectureProjectMedia(client, account);
  accounts.set(account, media);
  return media;
}

/** References are account scoped, immutable, and retained for the lifetime of each Blob. */
export class LectureProjectMedia {
  private references = new WeakMap<Blob, MediaReference>();
  private uploading = new WeakMap<Blob, Promise<MediaReference>>();
  constructor(private client: SupabaseClient<Database>, private account: string) {}

  private async uploadBlob(value: Blob): Promise<MediaReference> {
    const id = crypto.randomUUID();
    const reference: MediaReference = {
      __lectureMedia: 1, paths: [], size: value.size, type: value.type,
      ...(value instanceof File ? { name: value.name, lastModified: value.lastModified } : {}),
    };
    const storage = this.client.storage.from(LECTURE_MEDIA_BUCKET);
    try {
      // Empty files still get an object, preserving their identity and MIME type.
      for (let offset = 0; offset < Math.max(1, value.size); offset += LECTURE_MEDIA_CHUNK_BYTES) {
        const path = `${this.account}/${id}/${reference.paths.length}`;
        try {
          await uploadRecordingChunk(storage, path, value.slice(offset, offset + LECTURE_MEDIA_CHUNK_BYTES));
        } catch (error) {
          const reason = error && typeof error === "object" && "message" in error ? String(error.message) : "Unknown upload failure";
          throw new Error(`Could not upload project media: ${reason}`);
        }
        reference.paths.push(path);
      }
    } catch (cause) {
      if (reference.paths.length) await storage.remove(reference.paths).catch(() => undefined);
      throw cause;
    }
    this.references.set(value, reference);
    return reference;
  }

  async encode(value: unknown): Promise<Json> {
    if (value instanceof Blob) {
      const cached = this.references.get(value);
      if (cached) return cached;
      const pending = this.uploading.get(value);
      if (pending) return pending;
      const upload = this.uploadBlob(value).finally(() => this.uploading.delete(value));
      this.uploading.set(value, upload);
      return upload;
    }
    if (Array.isArray(value)) {
      const items: Json[] = [];
      for (const item of value) items.push(await this.encode(item));
      return items;
    }
    if (value && typeof value === "object") {
      const result: Record<string, Json> = Object.create(null);
      for (const [key, item] of Object.entries(value)) {
        if (item !== undefined) result[key] = await this.encode(item);
      }
      return result;
    }
    if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") return value;
    throw new Error("Unsupported project value.");
  }

  async decode(value: Json): Promise<unknown> {
    return this.decodeValue(value, new Map());
  }

  private async decodeValue(value: Json, decoded: Map<string, Blob>): Promise<unknown> {
    if (Array.isArray(value)) {
      const items: unknown[] = [];
      for (const item of value) items.push(await this.decodeValue(item, decoded));
      return items;
    }
    if (value && typeof value === "object") {
      if (value.__lectureMedia === 1) {
        const reference = value as unknown as MediaReference;
        if (!Number.isSafeInteger(reference.size) || reference.size < 0 || typeof reference.type !== "string"
          || !Array.isArray(reference.paths) || reference.paths.length !== Math.max(1, Math.ceil(reference.size / LECTURE_MEDIA_CHUNK_BYTES))
          || reference.paths.some((path, index) => {
            if (typeof path !== "string") return true;
            const [account, id, chunk, extra] = path.split("/");
            return account !== this.account || !/^[a-f0-9-]{36}$/.test(id) || chunk !== String(index) || extra !== undefined;
          })) {
          throw new Error("Invalid project media reference.");
        }
        const key = JSON.stringify([reference.paths, reference.size, reference.type, reference.name, reference.lastModified]);
        const existing = decoded.get(key);
        if (existing) return existing;
        const storage = this.client.storage.from(LECTURE_MEDIA_BUCKET);
        const chunks: Blob[] = [];
        for (let offset = 0; offset < reference.paths.length; offset += 4) {
          const batch = reference.paths.slice(offset, offset + 4);
          chunks.push(...await Promise.all(batch.map(async path => {
            const { data, error } = await storage.download(path);
            if (error || !data) throw new Error(`Could not open project media: ${error?.message ?? "Missing file"}`);
            return data;
          })));
        }
        const blob = reference.name !== undefined
          ? new File(chunks, reference.name, { type: reference.type, lastModified: reference.lastModified })
          : new Blob(chunks, { type: reference.type });
        if (blob.size !== reference.size) throw new Error("Project media is incomplete. Reload to try again.");
        decoded.set(key, blob);
        this.references.set(blob, reference);
        return blob;
      }
      const result: Record<string, unknown> = Object.create(null);
      for (const [key, item] of Object.entries(value)) {
        if (item !== undefined) result[key] = await this.decodeValue(item, decoded);
      }
      return result;
    }
    return value;
  }
}
