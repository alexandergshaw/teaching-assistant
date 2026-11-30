import type { Json } from "./types";

export type RecordingHistoryKind = "captions" | "narration" | "announcement" | "slides";

type Source = {
  user_id: string;
  id: string;
  title: string;
  title_sort: string;
  title_origin: "filename" | "suggested" | "manual";
  original_name: string;
  duration: number;
  date_basis: "saved" | "file-modified" | "imported";
  created_at: string;
  source_ref: Json;
};

export type RecordingHistoryFileRow = {
  user_id: string;
  id: string;
  recording_id: string;
  request_id: string;
  kind: RecordingHistoryKind;
  variant: string;
  label: string;
  file_name: string;
  version: number;
  created_at: string;
  prompt: string;
  previous_id: string | null;
  settings: Json;
  media_ref: Json;
};

export type RecordingHistoryTables = {
  recording_history_sources: {
    Row: Source;
    Insert: Omit<Source, "created_at" | "title_sort" | "date_basis"> & { created_at?: string; date_basis?: Source["date_basis"] };
    Update: Pick<Partial<Source>, "title" | "title_origin">;
    Relationships: [];
  };
  recording_history_outputs: {
    Row: RecordingHistoryFileRow;
    Insert: never;
    Update: never;
    Relationships: [];
  };
  recording_history_imports: {
    Row: { user_id: string; completed_at: string };
    Insert: { user_id: string; completed_at?: string };
    Update: never;
    Relationships: [];
  };
};
