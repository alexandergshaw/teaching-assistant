"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Typography from "@mui/material/Typography";
import { recordingSectionScope } from "@/lib/recording-workflow";
import WorkflowActionIcon from "./WorkflowActionIcon";
import WorkflowName from "./WorkflowName";
import type { WorkerRow } from "./quick-worker-operations";
import type { QuickStartOutcome } from "./quick-start-workers";
import type { useWorkflowManager } from "./useWorkflowManager";
import { workerRowColumns, workerRowGutter } from "./worker-row-layout";
import { workerDisplayReason, workerDisplayState } from "./worker-display-state";

export default function WorkflowWorkerRow({ row, manager, outcome, selected, busy, onSelect, onStart, onControl, onManageInstance }: {
  row: WorkerRow; manager: ReturnType<typeof useWorkflowManager>; outcome?: QuickStartOutcome; selected: boolean; busy: boolean;
  onSelect(id: string, checked: boolean): void; onStart(id: string): void;
  onControl(action: "pause" | "resume" | "recover" | "adopt-delivery", row: WorkerRow): void; onManageInstance?: (id: string) => void;
}) {
  const { instance, workflow, worker } = row;
  const saved = workflow.recipe.queue;
  const failed = outcome?.state === "failed";
  const starting = !worker && outcome?.state === "starting";
  const state = worker ? workerDisplayState(worker) : starting ? "Starting" : failed ? "Start failed" : outcome?.state === "started" ? "Started" : instance.archivedQueueRun ? "Previous run" : row.unavailable ? "Needs setup" : "Ready";
  const earlierSession = !!worker?.bindingToken && !!manager.bindingToken && worker.bindingToken !== manager.bindingToken;
  const reason = outcome?.state !== "started" && outcome?.reason || (earlierSession ? "Restore the original Chrome session. Recovery and delivery adoption cannot switch sessions." : worker && workerDisplayReason(worker)) || outcome?.reason || row.unavailable;
  const counts = worker?.queueCounts;
  const deliveryCounts = worker?.canvasDelivery && counts ? `${counts.submitted ?? 0} submitted · ${counts.closed === undefined ? "Tab closure not reported" : `${counts.closed} owned tabs closed`} · ` : "";
  const countText = counts ? `${deliveryCounts}${counts.drafted} drafted · ${counts.pending} pending · ${counts.skipped} skipped · ${counts.needsReview} need review` : "";
  const action = row.action;
  const canStart = action === "start" && outcome?.state !== "started";
  const label = action === "pause" ? "Pause" : action === "resume" ? "Resume" : action === "recover" ? "Recover" : action === "adopt-delivery" ? "Adopt delivery" : "Start grading";
  const stackedAction = !worker || action === "adopt-delivery";
  return <Box component="li" data-worker-id={instance.id} sx={{ display: "grid", gridTemplateColumns: workerRowColumns,
    alignItems: "center", columnGap: 1, rowGap: 0.25, px: workerRowGutter, py: 0.25, minHeight: 48, borderTop: 1, borderColor: "divider", "&:hover": { bgcolor: "action.hover" } }}>
    {canStart ? <Checkbox data-worker-column="selection" checked={selected} disabled={busy} size="small" sx={{ p: 0.5, minWidth: 28, minHeight: 28 }}
      slotProps={{ input: { "aria-label": `Select ${instance.name} to start` } }} onChange={event => onSelect(instance.id, event.target.checked)} />
      : <Box data-worker-column="selection" aria-hidden="true" sx={{ width: 28 }} />}
    <Box data-worker-column="name" sx={{ minWidth: 0, gridColumn: { xs: "2 / -1", md: "auto" } }}>
      {instance.archivedQueueRun ? <Typography variant="body2" sx={{ fontWeight: 600 }}>{instance.name} (previous run)</Typography> : <WorkflowName name={instance.name} workflowId={workflow.id} instanceId={instance.id} manager={manager} />}
      <Typography variant="caption" color="text.secondary" noWrap component="p" sx={{ fontSize: "0.6875rem", lineHeight: 1.4, m: 0 }}>{row.institution}</Typography>
    </Box>
    <Box data-worker-column="actions" sx={{ display: "grid", gridAutoFlow: stackedAction ? "row" : "column", gridAutoColumns: "max-content", gap: stackedAction ? 0 : 0.5, gridColumn: { xs: "2 / -1", md: "auto" }, justifySelf: "start", minWidth: 0,
      "& .MuiButton-root": { minWidth: 0, minHeight: 28, px: 0.75, py: 0.25, textTransform: "none", fontSize: "0.75rem" },
      "& .MuiButton-root[data-worker-secondary]": { minHeight: stackedAction ? 24 : 28, fontSize: stackedAction ? "0.6875rem" : "0.75rem" }, "& .MuiButton-startIcon": { mr: 0.5, ml: 0 } }}>
      {(action !== "manage" || !worker && !instance.archivedQueueRun) && <Button aria-label={action === "adopt-delivery" ? `Adopt delivery: saved submit-and-close for ${instance.name}` : `${action === "recover" ? "Recover and resume" : label} ${instance.name}`} title={action === "recover" ? "Recover this same worker and resume after verifying its original assignment. Queue history and receipts are preserved." : action === "adopt-delivery" ? "Apply the saved submit-and-close preference to remaining eligible submissions in this same worker. Existing drafts and uncertain attempts are preserved." : undefined} variant={action === "start" ? "contained" : "outlined"} size="small" disableElevation sx={action === "start" ? undefined : { color: "text.primary" }}
        startIcon={<WorkflowActionIcon kind={action === "pause" ? "pause" : action === "recover" || action === "adopt-delivery" ? "refresh" : "play"} />} disabled={busy || starting || action === "start" && !canStart || action === "manage"}
        onClick={() => action === "start" ? onStart(instance.id) : action !== "manage" && onControl(action, row)}>{label}</Button>}
      {onManageInstance && <Button data-worker-secondary aria-label={`Manage ${instance.name}`} size="small" sx={{ color: "text.secondary", justifySelf: "start" }} disabled={busy} onClick={() => onManageInstance(instance.id)}>Manage</Button>}
    </Box>
    <Box data-worker-column="scope" sx={{ minWidth: 0, gridColumn: { xs: "2 / -1", md: "auto" } }} title={workflow.title}>
      <Typography variant="caption" component="p" sx={{ m: 0, fontWeight: 600, lineHeight: 1.45 }}>{saved?.courseCode ?? "CIS376"} · {recordingSectionScope(saved?.sections ?? "all")}</Typography>
      <Typography variant="caption" color="text.secondary" component="p" sx={{ m: 0, fontSize: "0.6875rem", lineHeight: 1.4 }}>
        {saved?.assignment === "all-assignments" ? "All assignments" : "Weekly extra-credit quizzes"} · {saved?.weeks.length ? `weeks ${saved.weeks.join(", ")}` : "all weeks"} · {saved?.policy === "one-new" || worker?.mode === "queue" && !worker.queuePolicy ? "one new submission" : "existing, then watch"}
        {(worker ? worker.canvasDelivery : workflow.canvasDelivery) && " · Canvas submission selected"}
        {action === "adopt-delivery" && " · Saved submit-and-close ready to adopt"}
      </Typography>
    </Box>
    <Box data-worker-column="status" role="status" aria-label={`${instance.name}: ${state}.${failed && worker ? " Action failed." : ""} ${reason || ""} ${countText}`} sx={{ minWidth: 0, gridColumn: { xs: "2 / -1", md: "auto" } }}>
      <Typography variant="caption" component="p" noWrap={!failed} title={reason || state} sx={{ m: 0, lineHeight: 1.5, overflowWrap: "anywhere" }}>
        <Box component="span" sx={{ fontWeight: 700, color: "text.primary" }}>{state}</Box>
        {failed && worker && <> · <Box component="span" sx={{ fontWeight: 600 }}>Action failed</Box></>}
        {reason && <> · <Box component="span" data-worker-reason>{reason}</Box></>}
      </Typography>
      {countText && <Typography variant="caption" component="p" sx={{ m: 0, fontSize: "0.6875rem", lineHeight: 1.4 }}>{countText}</Typography>}
    </Box>
  </Box>;
}
