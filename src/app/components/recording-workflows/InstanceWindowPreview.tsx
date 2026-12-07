"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import WorkflowActionIcon from "./WorkflowActionIcon";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";
import Typography from "@mui/material/Typography";
import { normalizeWorkflowUrl, type ManagedInstance, type ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import type { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";

export default function InstanceWindowPreview({ instance, workflow, windows, disabled, compact = false }: {
  instance: ManagedInstance; workflow: ManagedWorkflow; windows: ReturnType<typeof useWorkflowWindowPreviews>; disabled: boolean; compact?: boolean;
}) {
  let url: string | null = null;
  try { url = normalizeWorkflowUrl(workflow.url); } catch { /* Invalid stored addresses are not browser destinations. */ }
  if (!url) return null;
  const stored = windows.views[instance.id];
  const view = stored?.url === url && stored.institutionId === instance.institutionId && stored.institutionRevision === (instance.institutionRevision ?? 0) &&
    (!stored.preview || (stored.windowId === instance.windowId && stored.dedicatedWindowSession === instance.dedicatedWindowSession)) ? stored : undefined;
  const busy = view?.busy === true;
  const attention = view && ["blocked", "closed", "disconnected", "permission-required"].includes(view.state);
  return <Box sx={{ display: "grid", gap: 0.5, mt: compact ? 0.5 : 0, mb: compact ? 0 : 1, minWidth: 0,
    ...(compact && view?.preview && windows.visible ? { gridTemplateColumns: "6rem minmax(0,1fr)", alignItems: "center" } : {}) }}>
    <Button startIcon={<WorkflowActionIcon kind="open" />} id={`instance-url-${instance.id}`} disabled={disabled || busy} sx={{ justifyContent: "start", textAlign: "left", textTransform: "none", textDecoration: "underline", overflowWrap: "anywhere" }}
      aria-label={`Open ${url} in ${instance.name}'s dedicated Chrome window`} onClick={() => void windows.action(instance.id, "workflowWindowOpen")}>{compact ? "Open window" : url}</Button>
    {busy && <Box role="status" sx={{ display: "grid", gridTemplateColumns: "1rem 1fr", gap: 1, alignItems: "center" }}><LoadingSpinner size={14} /><Typography variant="caption">Updating {instance.name}&apos;s window...</Typography></Box>}
    {view?.preview && windows.visible && <Button startIcon={compact ? undefined : <WorkflowActionIcon kind="focus" />} disabled={disabled || busy} sx={{ p: 0, justifySelf: "start", maxWidth: compact ? "6rem" : "18rem", ...(compact ? { gridColumn: 1, gridRow: "1 / 3" } : {}) }}
      aria-label={`Focus ${instance.name}'s Chrome window`} onClick={() => void windows.action(instance.id, "workflowWindowFocus")}>
      <Box component="img" src={view.preview} alt={`Current Chrome window preview for ${instance.name}`} sx={{ width: "100%", height: "auto", maxHeight: compact ? "4rem" : "11rem", objectFit: "contain", borderRadius: 1 }} />
    </Button>}
    {(!compact || attention) && <Typography variant="caption" role="status" sx={compact ? { gridColumn: "1 / -1" } : undefined}>{view?.status || "Open this instance's URL in a dedicated Chrome window. This does not run the workflow."}</Typography>}
    {!windows.visible && !compact && <Typography variant="caption">Preview capture is paused while this page is hidden.</Typography>}
    {view?.capturedAt && !compact && <Typography variant="caption">Preview captured {new Date(view.capturedAt).toLocaleTimeString()}. Click it to return to this window.</Typography>}
    {view?.state === "permission-required" && <Button startIcon={<WorkflowActionIcon kind="consent" />} size="small" disabled={disabled || busy}
      onClick={() => void windows.action(instance.id, "workflowWindowConsent")}>Allow thumbnail capture for {instance.name}</Button>}
    {view && ["blocked", "closed", "disconnected", "permission-required"].includes(view.state) && <Button startIcon={<WorkflowActionIcon kind="refresh" />} size="small" disabled={disabled || busy}
      onClick={() => void windows.action(instance.id, "retry")}>Refresh {instance.name} window status</Button>}
  </Box>;
}
