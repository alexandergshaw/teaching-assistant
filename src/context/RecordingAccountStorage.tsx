"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Alert, Button, Stack, Typography } from "@mui/material";
import { useSupabase } from "./SupabaseProvider";
import { readRecordingAccountEntries, readRecordingAccountState, RecordingAccountConflict, saveRecordingAccountState } from "@/lib/recording-account-state";
import { createRecordingStorageSession, type RecordingStorage, type RecordingStorageStatus } from "@/lib/recording-storage-session";

const Context = createContext<RecordingStorage | null>(null);
const IMPORT_KEY = "__device-import";

export function useOptionalRecordingAccountStorage() {
  return useContext(Context);
}

export function useRecordingAccountStorage(): RecordingStorage {
  const storage = useOptionalRecordingAccountStorage();
  if (!storage) throw new Error("Recording settings must open inside an account storage boundary.");
  return storage;
}

type BoundaryProps = { namespace: string; legacyKeys?: readonly string[]; children: ReactNode };
const noLegacyKeys: readonly string[] = [];

export function RecordingAccountBoundary({ namespace, legacyKeys = noLegacyKeys, children }: BoundaryProps) {
  const { loading, user } = useSupabase();
  const [generation, setGeneration] = useState(0);
  if (loading) return <Typography role="status">Opening recording settings…</Typography>;
  if (!user) return <Alert severity="info">Sign in to open recording settings.</Alert>;
  return <RecordingStorageSession key={`${user.id}:${namespace}:${generation}`} account={user.id}
    namespace={namespace} legacyKeys={legacyKeys} onReload={() => setGeneration((value) => value + 1)}>{children}</RecordingStorageSession>;
}

function RecordingStorageSession({ account, namespace, legacyKeys = noLegacyKeys, onReload, children }:
  BoundaryProps & { account: string; onReload: () => void }) {
  const { supabase } = useSupabase();
  const [session, setSession] = useState<ReturnType<typeof createRecordingStorageSession>>();
  const [status, setStatus] = useState<RecordingStorageStatus>("saved");
  const [legacy, setLegacy] = useState<ReadonlyMap<string, string>>();
  const [loadError, setLoadError] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    let active = true;
    readRecordingAccountEntries(supabase, account, namespace).then((rows) => {
      if (!active) return;
      const entries = rows.map(({ entry_key, ...entry }) => [entry_key, entry] as const);
      const savedKeys = new Set(rows.map((row) => row.entry_key));
      if (!savedKeys.has(IMPORT_KEY)) {
        const candidates = new Map<string, string>();
        try {
          for (const key of legacyKeys) {
            if (savedKeys.has(key)) continue;
            const value = window.localStorage.getItem(key);
            if (value !== null) candidates.set(key, value);
          }
        } catch { /* Some browsers deny access to the old device storage. */ }
        if (candidates.size) setLegacy(candidates);
      }
      setSession(createRecordingStorageSession(entries,
        (key) => readRecordingAccountState(supabase, account, namespace, key),
        (key, value, revision) => saveRecordingAccountState(supabase, account, namespace, key, value, revision),
        (value) => { if (active) setStatus(value); }));
    }).catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [account, namespace, legacyKeys, supabase]);

  async function resolveLegacy(importSettings: boolean) {
    if (importing) return;
    setImporting(true);
    setLoadError(false);
    try {
      for (const [key, value] of importSettings ? legacy ?? [] : []) {
        try { await saveRecordingAccountState(supabase, account, namespace, key, value, 0); }
        catch (error) { if (!(error instanceof RecordingAccountConflict)) throw error; }
      }
      try { await saveRecordingAccountState(supabase, account, namespace, IMPORT_KEY, true, 0); }
      catch (error) { if (!(error instanceof RecordingAccountConflict)) throw error; }
      onReload();
    } catch {
      setLoadError(true);
      setImporting(false);
    }
  }

  if (legacy) return <Alert severity={loadError ? "error" : "info"}>
    {loadError ? "The browser settings could not be imported. Retry or open the data saved to your account."
      : "This browser has older recording data. Import it only if it belongs to this account."}
    <Stack direction="row" spacing={1}>
      <Button disabled={importing} onClick={() => void resolveLegacy(true)}>Import browser data</Button>
      <Button disabled={importing} onClick={() => void resolveLegacy(false)}>Use account data</Button>
    </Stack>
  </Alert>;
  if (loadError) return <Alert severity="error" action={<Button onClick={onReload}>Retry</Button>}>Could not open the recording data saved to your account.</Alert>;
  if (!session) return <Typography role="status">Opening recording settings…</Typography>;
  return <Context.Provider value={session.storage}>
    {status === "saving" && <Typography role="status" variant="caption">Saving recording settings to your account…</Typography>}
    {status === "failed" && <Alert severity="error" action={<Button onClick={session.retry}>Retry save</Button>}>Some recording changes are unsaved.</Alert>}
    {status === "conflict" && <Alert severity="warning" action={<Button onClick={onReload}>Discard unsaved changes and reload</Button>}>Your recording data changed on another device or tab.</Alert>}
    {children}
  </Context.Provider>;
}
