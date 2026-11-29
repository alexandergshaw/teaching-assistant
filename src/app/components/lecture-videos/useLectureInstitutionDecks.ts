"use client";
import { useEffect, useState } from "react";
import type { InstitutionBrandedDeck } from "@/lib/institution-branded-decks";
import { recordInstitutionDirectoryDiagnostic } from "@/lib/institution-directory-diagnostics";
import { RecordingInstitutionLookupError, requestRecordingInstitutionLookup, type RecordingInstitutionLookupKind, type RecordingInstitutionLookupRows } from "@/lib/recording-institution-lookup";

export type LectureInstitutionDecks = {
  account: string;
  files: InstitutionBrandedDeck[];
  loading: boolean;
  error: string;
  refresh: () => void;
};

const emptyFiles: InstitutionBrandedDeck[] = [];

export function useRecordingInstitutionLookup<K extends RecordingInstitutionLookupKind>(kind: K, account: string, active: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ account: string; attempt: number; rows?: RecordingInstitutionLookupRows[K]; error: string }>();
  const label = kind === "institutions" ? "institutions" : "institution slide decks";
  useEffect(() => {
    if (!active) return;
    const request = new AbortController();
    const started = performance.now();
    void requestRecordingInstitutionLookup(kind, account, request.signal).then((rows) => {
      if (request.signal.aborted) return;
      setResult({ account, attempt, rows, error: "" });
      if (kind === "institutions") recordInstitutionDirectoryDiagnostic("list", "success", "directory", undefined,
        { durationMs: performance.now() - started, institutionCount: rows.length });
    }, (error: unknown) => {
      if (request.signal.aborted) return;
      const reason = error instanceof RecordingInstitutionLookupError ? error.reason : "service";
      const message = reason === "session" ? `Sign in again to load ${label}.`
        : reason === "timeout" ? `Loading ${label} took too long. Try again.`
          : reason === "network" ? `Could not reach the app to load ${label}. Check your connection and try again.`
            : `Could not load ${label}. Try again.`;
      setResult((previous) => ({ account, attempt, error: message,
        rows: reason !== "session" && previous?.account === account ? previous.rows : undefined }));
      if (kind === "institutions") recordInstitutionDirectoryDiagnostic("list", "failure", "directory",
        reason === "session" ? "unauthenticated" : reason === "network" ? "unavailable" : reason === "service" ? "storage" : "timeout",
        { durationMs: performance.now() - started });
    });
    return () => request.abort();
  }, [account, active, attempt, kind, label]);
  const saved = result?.account === account ? result : undefined;
  const loading = active && saved?.attempt !== attempt;
  return { rows: saved?.rows, loading, error: loading ? "" : saved?.error ?? "", refresh: () => setAttempt((previous) => previous + 1) };
}

export function useLectureInstitutionDecks(account: string, active: boolean): LectureInstitutionDecks {
  const lookup = useRecordingInstitutionLookup("decks", account, active);
  return {
    account, files: lookup.rows ?? emptyFiles, loading: lookup.loading, error: lookup.error, refresh: lookup.refresh,
  };
}
