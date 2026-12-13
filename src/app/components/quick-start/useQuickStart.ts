"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useSupabase } from "@/context/SupabaseProvider";
import type { SupabaseAuthObserver } from "@/context/supabase-auth-observer";
import { listQuickStartAction } from "@/app/actions/quick-start";
import { recordSessionDiagnosticEntry } from "@/lib/session-diagnostic-log";
import type { School } from "./destinations";

type Loaded = { schools: School[]; errors: string[] };
const signIn = "Sign in again to load your schools and courses.";

// The auth epoch changes even across a rapid A -> B -> A switch. A timeout,
// retry or unmount also retires pending work before it can publish or log.
export function startQuickStartLoad(auth: SupabaseAuthObserver, publish: (value: Loaded) => void) {
  const { epoch, identity } = auth.snapshot();
  if (!identity) return;
  const owner = identity.accountId;
  const start = performance.now();
  let active = true;
  const cancel = () => { active = false; clearTimeout(timer); };
  const finish = (value: Loaded) => {
    if (!active || auth.snapshot().epoch !== epoch) return;
    cancel();
    publish(value);
    recordSessionDiagnosticEntry({
      at: new Date().toISOString(), surface: "courses", operation: "quick_start_load", label: "Load Quick Start",
      outcome: value.errors.length ? "failure" : "success", durationMs: Math.round(performance.now() - start),
      detail: {
        schoolCount: value.schools.length, courseCount: value.schools.reduce((n, school) => n + school.courses.length, 0),
        errorCount: value.errors.length,
      },
    });
  };
  const timer = setTimeout(() => finish({ schools: [], errors: ["Loading schools and courses took too long. Try again."] }), 20_000);
  void Promise.resolve().then(async () => {
    if (!active || auth.snapshot().epoch !== epoch) return;
    const now = new Date();
    const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
    const result = await listQuickStartAction(owner, day);
    if (result.ownerId === null) finish({ schools: [], errors: result.errors });
    else if (result.ownerId !== owner) finish({ schools: [], errors: [signIn] });
    else finish({ schools: result.schools, errors: result.errors });
  }).catch(() => finish({ schools: [], errors: ["Could not load your schools and courses. Try again."] }));
  return cancel;
}

export function useQuickStart() {
  const { user, loading: checking, authObserver } = useSupabase();
  const auth = useSyncExternalStore(authObserver.subscribe, authObserver.snapshot, authObserver.snapshot);
  const owner = user?.id === auth.identity?.accountId ? user?.id : undefined;
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded & { epoch: symbol; attempt: number }>();
  useEffect(() => {
    if (!owner || authObserver.snapshot().epoch !== auth.epoch) return;
    const cancel = startQuickStartLoad(authObserver, value => setLoaded({ ...value, epoch: auth.epoch, attempt }));
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = setTimeout(() => setAttempt(n => n + 1), midnight.getTime() - now.getTime() + 100);
    return () => { cancel?.(); clearTimeout(timer); };
  }, [attempt, auth.epoch, authObserver, owner]);

  const current = owner && loaded?.epoch === auth.epoch && loaded.attempt === attempt ? loaded : undefined;
  return {
    schools: current?.schools ?? [], loading: owner ? !current : checking,
    errors: current?.errors ?? (owner || checking ? [] : [signIn]),
    retry: () => {
      if (owner) setAttempt(n => n + 1);
      else window.location.reload();
    },
  };
}
