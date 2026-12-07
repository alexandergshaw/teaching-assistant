"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import WorkflowActionIcon from "./WorkflowActionIcon";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";
import Typography from "@mui/material/Typography";
import { normalizeWorkflowUrl, type ManagedInstance, type ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import type { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";

export default function InstanceWindowPreview({ instance, workflow, windows, disabled }: {
  instance: ManagedInstance; workflow: ManagedWorkflow; windows: ReturnType<typeof useWorkflowWindowPreviews>; disabled: boolean;
}) {
  let url: string | null = null;
  try { url = normalizeWorkflowUrl(workflow.url); } catch { /* Invalid stored addresses are not browser destinations. */ }
  if (!url) return null;
  const stored = windows.views[instance.id];
  const view = stored?.url === url && stored.institutionId === instance.institutionId && stored.institutionRevision === (instance.institutionRevision ?? 0) &&
    (!stored.preview || (stored.windowId === instance.windowId && stored.dedicatedWindowSession === instance.dedicatedWindowSession)) ? stored : undefined;
  const busy = view?.busy === true;
  return <Box sx={{ display: "grid", gap: 0.5, mb: 1, minWidth: 0 }}>
    <Button startIcon={<WorkflowActionIcon kind="open" />} id={`instance-url-${instance.id}`} disabled={disabled || busy} sx={{ justifyContent: "start", textAlign: "left", textTransform: "none", textDecoration: "underline", overflowWrap: "anywhere" }}
      aria-label={`Open ${url} in ${instance.name}'s dedicated Chrome window`} onClick={() => void windows.action(instance.id, "workflowWindowOpen")}>{url}</Button>
    {busy && <Box role="status" sx={{ display: "grid", gridTemplateColumns: "1rem 1fr", gap: 1, alignItems: "center" }}><LoadingSpinner size={14} /><Typography variant="caption">Updating {instance.name}&apos;s window...</Typography></Box>}
    {view?.preview && windows.visible && <Button startIcon={<WorkflowActionIcon kind="focus" />} disabled={disabled || busy} sx={{ p: 0, justifySelf: "start", maxWidth: "18rem" }}
      aria-label={`Focus ${instance.name}'s Chrome window`} onClick={() => void windows.action(instance.id, "workflowWindowFocus")}>
      <Box component="img" src={view.preview} alt={`Current Chrome window preview for ${instance.name}`} sx={{ width: "100%", height: "auto", maxHeight: "11rem", objectFit: "contain", borderRadius: 1 }} />
    </Button>}
    <Typography variant="caption" role="status">{view?.status || "Open this instance's URL in a dedicated Chrome window. This does not run the workflow."}</Typography>
    {!windows.visible && <Typography variant="caption">Preview capture is paused while this page is hidden.</Typography>}
    {view?.capturedAt && <Typography variant="caption">Preview captured {new Date(view.capturedAt).toLocaleTimeString()}. Click it to return to this window.</Typography>}
    {view?.state === "permission-required" && <Button startIcon={<WorkflowActionIcon kind="consent" />} size="small" disabled={disabled || busy}
      onClick={() => void windows.action(instance.id, "workflowWindowConsent")}>Allow thumbnail capture for {instance.name}</Button>}
    {view && ["blocked", "closed", "disconnected", "permission-required"].includes(view.state) && <Button startIcon={<WorkflowActionIcon kind="refresh" />} size="small" disabled={disabled || busy}
      onClick={() => void windows.action(instance.id, "retry")}>Refresh {instance.name} window status</Button>}
  </Box>;
}
