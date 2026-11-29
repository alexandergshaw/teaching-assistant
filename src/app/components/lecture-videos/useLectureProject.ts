"use client";

import { useEffect, useRef, useState } from "react";
import { emptyProject, keepCurrentLectureExports, type LecturePart, type LectureProject } from "./lectureProject";
import { createClient } from "@/lib/supabase/client";
import { RecordingAccountConflict } from "@/lib/recording-account-state";
import { LectureProjectCloud } from "./lecture-project-cloud";

const pendingWrites = new Map<string, Promise<void>>();
const pendingLoads = new Map<string, { transport: LectureProjectCloud; promise: ReturnType<LectureProjectCloud["load"]> }>();

function openCloudProject(account: string) {
  const pending = pendingLoads.get(account);
  if (pending) return pending;
  const transport = new LectureProjectCloud(createClient(), account);
  const entry = { transport, promise: transport.load() };
  pendingLoads.set(account, entry);
  const clear = () => { if (pendingLoads.get(account) === entry) pendingLoads.delete(account); };
  void entry.promise.then(clear, clear);
  return entry;
}

export function useLectureProject(account: string) {
  const [project, setProject] = useState<LectureProject>(emptyProject);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "failed" | "conflict">("saved");
  const revision = useRef(0);
  const current = useRef(project);
  const active = useRef(false);
  const cloud = useRef<LectureProjectCloud | null>(null);
  const conflicted = useRef(false);
  const ready = useRef(false);

  useEffect(() => {
    let cancelled = false;
    active.current = true;
    ready.current = false;
    conflicted.current = false;
    void (async () => {
      try {
        await pendingWrites.get(account)?.catch(() => undefined);
        const opened = openCloudProject(account);
        const saved = await opened.promise;
        if (!cancelled) {
          cloud.current = opened.transport;
          revision.current = saved.revision;
          current.current = saved.project;
          setProject(saved.project);
          ready.current = true;
        }
      } catch {
        if (!cancelled) setLoadError("The saved video project could not be opened. Reload the page to try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      active.current = false;
    };
  }, [account]);

  function save(next: LectureProject) {
    if (!ready.current || conflicted.current) return;
    setSaveStatus("saving");
    const transport = cloud.current!;
    const write = Promise.resolve(pendingWrites.get(account))
      .catch(() => undefined)
      .then(async () => {
        if (conflicted.current) throw new RecordingAccountConflict();
        try {
          revision.current = await transport.save(next, revision.current);
        } catch (cause) {
          if (cause instanceof RecordingAccountConflict) conflicted.current = true;
          throw cause;
        }
      });
    pendingWrites.set(account, write);
    function finish(status: "saved" | "failed" | "conflict") {
      if (pendingWrites.get(account) !== write) return;
      pendingWrites.delete(account);
      if (active.current) setSaveStatus(status);
    }
    void write.then(() => finish("saved"), (cause: unknown) => finish(cause instanceof RecordingAccountConflict ? "conflict" : "failed"));
  }

  function update(change: (project: LectureProject) => LectureProject) {
    if (!active.current || !ready.current) return;
    const previous = current.current;
    let next = change(previous);
    if (next.parts !== previous.parts) {
      const previousParts = new Map(previous.parts.map((part) => [part.id, part]));
      next = { ...next, parts: next.parts.map((part) => {
        const old = previousParts.get(part.id);
        return old && old !== part ? keepCurrentLectureExports(old, part) : part;
      }) };
    }
    current.current = next;
    setProject(next);
    save(next);
  }

  function updatePart(id: string, change: (part: LecturePart) => LecturePart) {
    update((previous) => ({
      ...previous,
      parts: previous.parts.map((part) => part.id === id ? change(part) : part),
    }));
  }

  return { project, loading, loadError, saveStatus, update, updatePart, getCurrentProject: () => current.current, retrySave: () => save(current.current) };
}
