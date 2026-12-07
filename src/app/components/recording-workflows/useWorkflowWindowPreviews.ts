"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { ManagedInstance, ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import { callCompanion } from "./companion-client";
import { WorkflowWindowController, type InstanceWindowReply } from "./workflow-window-controller";

export function useWorkflowWindowPreviews({ ownerId, current, request, instances, workflows, visibleInstanceIds }: {
  ownerId: string; current: () => boolean; request: (command?: object) => Promise<unknown>;
  instances: readonly ManagedInstance[]; workflows: readonly ManagedWorkflow[];
  visibleInstanceIds: string[];
}) {
  const controller = useMemo(() => new WorkflowWindowController({ ownerId, current, claim: request,
    send: message => callCompanion<InstanceWindowReply>(message) }), [ownerId, current, request]);
  useEffect(() => { controller.configure(instances, workflows); }, [controller, instances, workflows]);
  const demand = [...visibleInstanceIds].sort().join("\n");
  useEffect(() => { controller.setDemand(demand ? demand.split("\n") : []); }, [controller, demand]);
  useEffect(() => {
    const visibility = () => controller.setVisible(document.visibilityState === "visible");
    controller.start(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", visibility);
    return () => { document.removeEventListener("visibilitychange", visibility); controller.stop(); };
  }, [controller]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return { ...snapshot, action: (instanceId: string, action: Parameters<WorkflowWindowController["action"]>[1]) => controller.action(instanceId, action) };
}
