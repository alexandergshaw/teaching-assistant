import type { InstitutionBrandedDeck } from "./institution-branded-decks";

export type RecordingInstitutionOption = { acronym: string; fullName: string };
export type RecordingInstitutionLookupRows = { institutions: RecordingInstitutionOption[]; decks: InstitutionBrandedDeck[] };
export type RecordingInstitutionLookupKind = keyof RecordingInstitutionLookupRows;
export const RECORDING_INSTITUTION_WAIT_MS = 12_000;

export class RecordingInstitutionLookupError extends Error {
  constructor(readonly reason: "session" | "timeout" | "service" | "network") { super(reason); }
}

function validRow(kind: RecordingInstitutionLookupKind, value: unknown) {
  if (!value || typeof value !== "object" || !("acronym" in value) || typeof value.acronym !== "string" || !value.acronym) return false;
  if (kind === "institutions") return "fullName" in value && typeof value.fullName === "string";
  return "id" in value && typeof value.id === "string" && "name" in value && typeof value.name === "string"
    && "size" in value && typeof value.size === "number" && Number.isSafeInteger(value.size) && value.size > 0
    && "extension" in value && (value.extension === "pptx" || value.extension === "potx");
}

/** HTTP reads stay independent of the client-side Server Action queue. */
export async function requestRecordingInstitutionLookup<K extends RecordingInstitutionLookupKind>(kind: K, account: string, signal: AbortSignal): Promise<RecordingInstitutionLookupRows[K]> {
  const deadline = new AbortController();
  const timeout = setTimeout(() => deadline.abort(), RECORDING_INSTITUTION_WAIT_MS);
  const requestSignal = AbortSignal.any([signal, deadline.signal]);
  try {
    requestSignal.throwIfAborted();
    let response: Response;
    try {
      response = await fetch(`/api/recording-institutions?kind=${kind}`, { method: "GET", credentials: "same-origin", cache: "no-store", headers: { "X-Recording-Account": account }, signal: requestSignal });
    } catch {
      signal.throwIfAborted();
      if (deadline.signal.aborted) throw new RecordingInstitutionLookupError("timeout");
      throw new RecordingInstitutionLookupError("network");
    }
    requestSignal.throwIfAborted();
    if (response.status === 401 || response.status === 403) throw new RecordingInstitutionLookupError("session");
    if (!response.ok) throw new RecordingInstitutionLookupError("service");
    const rows: unknown = await response.json().catch(() => undefined);
    signal.throwIfAborted();
    if (deadline.signal.aborted) throw new RecordingInstitutionLookupError("timeout");
    if (!Array.isArray(rows) || !rows.every((row) => validRow(kind, row))) throw new RecordingInstitutionLookupError("service");
    return rows as RecordingInstitutionLookupRows[K];
  } finally {
    clearTimeout(timeout);
  }
}
