"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSupabase } from "@/context/SupabaseProvider";
import { readRecordingAccountState, saveRecordingAccountState } from "@/lib/recording-account-state";
import { createRecordingStorageSession, type RecordingStorageStatus } from "@/lib/recording-storage-session";
import { DEFAULT_REC_VIEW, isRecordingUrl, normalizeRecordingEntry, resolveRecViewFromUrl } from "../../url-state";
import type { RecView } from "../recording/rec-views";

const namespace = "navigation";
const entry = "recording-view";

export function useRecordingAccountView() {
  const { user, loading, supabase } = useSupabase();
  const account = user?.id;
  const [explicit] = useState(() => {
    if (typeof window === "undefined") return undefined;
    const { search } = window.location;
    return isRecordingUrl(search) && new URLSearchParams(search).has("recView") ? resolveRecViewFromUrl(search, null) : undefined;
  });
  const [loadingResult, setLoadingResult] = useState<{ account: string; view: RecView; error?: boolean }>();
  const [selection, setSelection] = useState<{ account: string | undefined; view: RecView }>();
  const [saveStatus, setSaveStatus] = useState<{ account: string; status: RecordingStorageStatus }>();
  const [previousAccount, setPreviousAccount] = useState(account);
  const [attempt, setAttempt] = useState(0);
  const session = useRef<{ account: string; store: ReturnType<typeof createRecordingStorageSession> } | undefined>(undefined);
  const intent = useRef<{ account: string | undefined; view: RecView } | undefined>(undefined);

  if (previousAccount !== account) {
    setPreviousAccount(account);
    setLoadingResult(undefined);
    setSelection(undefined);
    setSaveStatus(undefined);
  }

  useEffect(() => {
    if (!account) return;
    let active = true;
    const read = () => readRecordingAccountState(supabase, account, namespace, entry);
    void read().then((saved) => {
      if (!active) return;
      const store = createRecordingStorageSession(saved ? [[entry, saved]] : [], read,
        (key, value, revision) => saveRecordingAccountState(supabase, account, namespace, key, value, revision),
        (status) => { if (active) setSaveStatus({ account, status }); });
      session.current = { account, store };
      setSaveStatus({ account, status: "saved" });
      if (intent.current?.account === account) {
        store.storage.setItem(entry, normalizeRecordingEntry(intent.current.view));
        intent.current = undefined;
      }
      setLoadingResult({ account, view: normalizeRecordingEntry(saved?.value) });
    }, () => {
      if (active) setLoadingResult({ account, view: DEFAULT_REC_VIEW, error: true });
    });
    return () => {
      active = false;
      if (session.current?.account === account) session.current = undefined;
      if (intent.current?.account === account) intent.current = undefined;
    };
  }, [account, attempt, supabase]);

  const setView = useCallback((view: RecView) => {
    const next = { account, view };
    setSelection(next);
    if (account && session.current?.account === account) session.current.store.storage.setItem(entry, normalizeRecordingEntry(view));
    else if (account) intent.current = next;
  }, [account]);
  const own = loadingResult?.account === account ? loadingResult : undefined;
  const chosen = selection && selection.account === account ? selection.view : undefined;
  const status = saveStatus?.account === account ? saveStatus?.status : undefined;
  return {
    view: chosen ?? explicit ?? own?.view ?? DEFAULT_REC_VIEW,
    setView,
    ready: !loading && (!account || !!own),
    error: own?.error ? "Could not load your saved Recording tab." : status === "conflict"
      ? "Your saved Recording tab changed on another device." : status === "failed" ? "Your Recording tab choice is unsaved." : "",
    retry() {
      if (status === "failed" && session.current?.account === account) session.current?.store.retry();
      else {
        intent.current = undefined;
        setSelection(undefined);
        setAttempt((value) => value + 1);
      }
    },
  };
}
