"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSupabase } from "@/context/SupabaseProvider";
import { normalizeWorkflowUrl, type WorkflowManagerState, type ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import { extForFile, getRecordingFileById, getRecordingFileUrl, saveRecordingFile } from "@/lib/recording-files";
import { parseRecordingRecipe, type RecordingRecipe } from "@/lib/recording-workflow";
import { callCompanion, readCompanionWindows, readCompanionRunCapabilities, type CompanionWindow, type WorkerSnapshot } from "./companion-client";
import { workflowSaveAttempt, type WorkflowSaveAttempt } from "./workflow-save-attempt";

const message = (error: unknown) => error instanceof Error ? error.message : "This operation could not be completed.";

export function useWorkflowManager() {
  const { user, supabase, authObserver } = useSupabase();
  const auth = useSyncExternalStore(authObserver.subscribe, authObserver.snapshot, authObserver.snapshot);
  const ownerId = user?.id ?? "";
  const [loaded, setLoaded] = useState<{ epoch: symbol; data: WorkflowManagerState }>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [browser, setBrowser] = useState<ReturnType<typeof readCompanionRunCapabilities> & { epoch: symbol; windows: CompanionWindow[]; bindingToken: string }>();
  const [live, setLive] = useState<{ epoch: symbol; workers: WorkerSnapshot[] }>();
  const [preview, setPreview] = useState<{ epoch: symbol; workflowId: string; url: string; title: string; fileName: string }>();
  const mounted = useRef(true);
  const latch = useRef(false);
  const readSequence = useRef(0);
  const savedSource = useRef<{ epoch: symbol; file: File; id: string }>(undefined);
  const saveAttempt = useRef<WorkflowSaveAttempt>(undefined);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = useCallback(() => mounted.current && authObserver.snapshot().epoch === auth.epoch &&
    authObserver.snapshot().identity?.accountId === ownerId, [auth.epoch, authObserver, ownerId]);

  const request = useCallback(async (body?: object) => {
    if (!ownerId || !current()) throw new Error("Sign in again before managing saved workflows.");
    const sequence = ++readSequence.current;
    const response = await fetch("/api/recorded-grading-workflows", {
      method: body ? "POST" : "GET", cache: "no-store", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "x-workflow-owner": ownerId },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json();
    if (!current()) throw new Error("The signed-in account changed. Reload the workflow library.");
    if (!response.ok || result.error) throw new Error(result.error || "Saved workflows could not be loaded.");
    if (result.ownerId !== ownerId || !Array.isArray(result.workflows) || !Array.isArray(result.instances) || !Array.isArray(result.institutions)) throw new Error("The saved workflow response could not be verified.");
    if (sequence === readSequence.current) setLoaded({ epoch: auth.epoch, data: result });
    return result as WorkflowManagerState;
  }, [auth.epoch, current, ownerId]);

  const perform = useCallback(async (operation: () => Promise<void>) => {
    if (latch.current || !current()) return;
    latch.current = true; setBusy(true); setError(""); setNotice("");
    try { await operation(); }
    catch (error) { if (current()) setError(message(error)); }
    finally { latch.current = false; if (current()) setBusy(false); }
  }, [current]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setError(""); setNotice(""); setBusy(false);
      if (!ownerId || !current()) return;
      try { await request(); } catch (error) { if (active && current()) setError(message(error)); }
    });
    return () => { active = false; };
  }, [ownerId, current, request]);

  const refreshWorkers = useCallback(async () => {
    const reply = await callCompanion({ action: "workerStatus", ownerId });
    if (!current()) return;
    if (!Array.isArray(reply.workers)) throw new Error("The companion returned no worker status. Update it and refresh.");
    setLive({ epoch: auth.epoch, workers: reply.workers.filter(worker => worker.ownerId === ownerId) });
  }, [auth.epoch, current, ownerId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active && ownerId && current()) return refreshWorkers();
    }).catch(() => { /* Saved workflows remain usable without a connected companion. */ });
    return () => { active = false; };
  }, [ownerId, current, refreshWorkers]);

  const workers = live?.epoch === auth.epoch ? live.workers : [];
  const hasActive = workers.some(worker => ["running", "watching", "idle", "pausing", "stopping"].includes(worker.state));
  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(() => { void refreshWorkers().catch(error => { if (current()) setError(message(error)); }); }, 2000);
    return () => clearInterval(timer);
  }, [hasActive, current, refreshWorkers]);

  const refreshBrowser = useCallback(async () => {
    if (!ownerId || !current()) throw new Error("Sign in again before refreshing Chrome windows.");
    const reply = await callCompanion({ action: "workerWindows", ownerId });
    const windows = readCompanionWindows(reply);
    const capabilities = readCompanionRunCapabilities(reply);
    if (current()) setBrowser({ epoch: auth.epoch, windows, bindingToken: reply.bindingToken!, ...capabilities });
    return { version: reply.version, windows, bindingToken: reply.bindingToken!, ...capabilities };
  }, [ownerId, current, auth.epoch]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active && ownerId && current()) return refreshBrowser();
    }).catch(() => { /* A missing companion does not prevent reading the saved library. */ });
    return () => { active = false; };
  }, [ownerId, current, refreshBrowser]);

  async function saveRecipe(recipe: RecordingRecipe, sourceFile: File | null, sourceReference: { id: string; name: string | null } | null, rawUrl = "") {
    const validated = parseRecordingRecipe(recipe);
    const url = normalizeWorkflowUrl(rawUrl);
    const content = JSON.stringify(validated);
    saveAttempt.current = workflowSaveAttempt(saveAttempt.current, { epoch: auth.epoch, content, file: sourceFile, sourceId: sourceReference?.id, url }, () => crypto.randomUUID());
    const attempt = saveAttempt.current;
    if (attempt.complete) { setNotice("This reviewed workflow is already saved. Edit its steps to save another workflow."); return; }
    let sourceRecordingId: string | undefined = sourceReference?.id;
    if (sourceFile) {
      if (savedSource.current?.epoch === auth.epoch && savedSource.current.file === sourceFile) sourceRecordingId = savedSource.current.id;
      else {
        setNotice("Saving the original recording privately to your account...");
        const saved = await saveRecordingFile(supabase, ownerId, sourceFile, { name: sourceFile.name, kind: "recording",
          mimeType: sourceFile.type || "video/webm", durationSec: null, fileExt: sourceFile.name.split(".").at(-1), source: "recorded-workflow", workflowName: validated.title });
        if (!current()) return;
        sourceRecordingId = saved.id;
        savedSource.current = { epoch: auth.epoch, file: sourceFile, id: saved.id };
      }
    }
    if (!current()) return;
    await request({ action: "saveWorkflow", id: attempt.id, recipe: validated, url, sourceRecordingId: sourceRecordingId ?? null, sourceRecordingName: sourceFile?.name ?? sourceReference?.name ?? null });
    if (current()) { attempt.complete = true; setNotice("Workflow saved to your account. Choose institutions explicitly to use it."); }
  }

  async function openOriginal(workflow: ManagedWorkflow) {
    if (!workflow.sourceRecordingId) throw new Error("This workflow was imported without an original recording.");
    const file = await getRecordingFileById(supabase, ownerId, workflow.sourceRecordingId);
    if (!current()) return;
    if (!file) throw new Error("The saved original recording is unavailable.");
    const url = await getRecordingFileUrl(supabase, file);
    if (current()) setPreview({ epoch: auth.epoch, workflowId: workflow.id, url, title: workflow.sourceRecordingName || workflow.title,
      fileName: workflow.sourceRecordingName || `${file.name}.${extForFile(file)}` });
  }

  async function downloadOriginal() {
    if (!preview || preview.epoch !== auth.epoch || !current()) return;
    const response = await fetch(preview.url);
    if (!response.ok) throw new Error("The original recording could not be downloaded. Reopen its preview and retry.");
    const blob = await response.blob();
    if (!current()) return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = preview.fileName; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return {
    ownerId, current, data: loaded?.epoch === auth.epoch ? loaded.data : undefined,
    error, notice, busy, perform, request, saveRecipe, refreshBrowser, refreshWorkers, openOriginal, downloadOriginal,
    preview: preview?.epoch === auth.epoch ? preview : undefined, closePreview: () => setPreview(undefined),
    windows: browser?.epoch === auth.epoch ? browser.windows : [], bindingToken: browser?.epoch === auth.epoch ? browser.bindingToken : "",
    queueAvailable: browser?.epoch === auth.epoch && browser.queueAvailable,
    backlogAvailable: browser?.epoch === auth.epoch && browser.backlogAvailable,
    recordedQueueConfigurationAvailable: browser?.epoch === auth.epoch && browser.recordedQueueConfigurationAvailable,
    generalAssignmentAssessmentAvailable: browser?.epoch === auth.epoch && browser.generalAssignmentAssessmentAvailable,
    selectedFacSectionsAvailable: browser?.epoch === auth.epoch && browser.selectedFacSectionsAvailable,
    canvasAssessmentCommentDeliveryAvailable: browser?.epoch === auth.epoch && browser.canvasAssessmentCommentDeliveryAvailable,
    queueRecoveryAvailable: browser?.epoch === auth.epoch && browser.queueRecoveryAvailable,
    canvasReviewQueueAvailable: browser?.epoch === auth.epoch && browser.canvasReviewQueueAvailable,
    watchAvailable: browser?.epoch === auth.epoch && browser.watchAvailable,
    workers, setNotice, setError,
  };
}
