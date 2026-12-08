import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "./supabase/types";

type Client = SupabaseClient<Database>;
export type RecordingAccountEntry = { value: Json; revision: number };

export class RecordingAccountConflict extends Error {
  constructor() {
    super("This recording data changed on another device or tab.");
    this.name = "RecordingAccountConflict";
  }
}

export async function readRecordingAccountState(client: Client, userId: string, namespace: string, entryKey: string) {
  const { data, error } = await client.from("recording_account_state").select("value,revision")
    .eq("user_id", userId).eq("namespace", namespace).eq("entry_key", entryKey).maybeSingle();
  if (error) throw error;
  return data;
}

export async function readRecordingAccountEntries(client: Client, userId: string, namespace: string) {
  const { data, error } = await client.from("recording_account_state").select("entry_key,value,revision")
    .eq("user_id", userId).eq("namespace", namespace).not("entry_key", "like", "workflow-manager:%")
    .not("entry_key", "like", "canvas-delivery-v1:%");
  if (error) throw error;
  return data;
}

export async function saveRecordingAccountState(client: Client, userId: string, namespace: string, entryKey: string,
  value: Json, expectedRevision: number): Promise<number> {
  const revision = expectedRevision + 1;
  const query = client.from("recording_account_state");
  const { data, error } = expectedRevision === 0
    ? await query.insert({ user_id: userId, namespace, entry_key: entryKey, value, revision }).select("revision").single()
    : await query.update({ value, revision, updated_at: new Date().toISOString() }).eq("user_id", userId)
      .eq("namespace", namespace).eq("entry_key", entryKey).eq("revision", expectedRevision).select("revision").maybeSingle();
  if (error?.code === "23505" || (!error && !data)) throw new RecordingAccountConflict();
  if (error) throw error;
  return data!.revision;
}
