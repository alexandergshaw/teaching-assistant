"use client";

import { useId, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import WorkflowActionIcon from "./WorkflowActionIcon";
import WorkflowWorkerRow from "./WorkflowWorkerRow";
import { QuickStartWorkers, quickStartTargets, type QuickStartOutcome } from "./quick-start-workers";
import { controlQuickWorker, quickWorkerRows, type WorkerRow } from "./quick-worker-operations";
import type { useWorkflowManager } from "./useWorkflowManager";
import type { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";
import { workerContentInset, workerRowGutter } from "./worker-row-layout";

export default function WorkflowQuickStart({ manager, instanceWindows, onManageInstance }: {
  manager: ReturnType<typeof useWorkflowManager>; instanceWindows: ReturnType<typeof useWorkflowWindowPreviews>;
  onManageInstance?: (instanceId: string) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [outcomes, setOutcomes] = useState<Record<string, QuickStartOutcome>>({});
  const [starting, setStarting] = useState(false);
  const [attentionOpen, setAttentionOpen] = useState(false);
  const [previousOpen, setPreviousOpen] = useState(false);
  const regionId = useId();
  const controller = useRef(new QuickStartWorkers());
  const rows = quickWorkerRows(manager);
  const targets = quickStartTargets(manager);
  const current = rows.filter(row => row.group === "current");
  const attention = rows.filter(row => row.group === "attention");
  const previous = rows.filter(row => row.group === "previous");
  const selectedIds = selected.filter(id => current.some(row => row.instance.id === id && row.action === "start") && outcomes[id]?.state !== "started");
  const busy = manager.busy || starting;
  const update = (id: string, outcome: QuickStartOutcome) => setOutcomes(values => ({ ...values, [id]: outcome }));
  const start = (ids: string[]) => {
    if (busy || !ids.length) return;
    void manager.perform(async () => {
      setStarting(true);
      try { await controller.current.start(ids, targets, manager, instanceWindows, update); }
      finally { if (manager.current()) setStarting(false); }
    });
  };
  const control = (action: "pause" | "resume" | "recover" | "adopt-delivery", row: WorkerRow) => {
    if (busy) return;
    void manager.perform(async () => {
      update(row.instance.id, { state: "starting", reason: action === "pause" ? "Requesting pause…" : action === "recover" ? "Verifying the original assignment and recovering this same worker…" : action === "adopt-delivery" ? "Verifying consent and adopting the saved delivery for this same worker…" : "Verifying this worker before resuming…" });
      try {
        const reason = await controlQuickWorker(action, row, manager, instanceWindows);
        if (manager.current()) update(row.instance.id, { state: "started", reason: reason || "Worker status refreshed." });
      } catch (error) {
        if (manager.current()) update(row.instance.id, { state: "failed", reason: error instanceof Error ? error.message : "This worker could not be updated." });
      }
    });
  };
  const renderRows = (items: WorkerRow[], label: string) => <Box component="ul" aria-label={label} sx={{ m: 0, p: 0, listStyle: "none" }}>
    {items.map(row => <WorkflowWorkerRow key={row.instance.id} row={row} manager={manager} outcome={outcomes[row.instance.id]}
      selected={selected.includes(row.instance.id)} busy={busy} onSelect={(id, checked) => {
        setSelected(values => checked ? [...new Set([...values, id])] : values.filter(value => value !== id));
      }} onStart={id => start([id])} onControl={control} onManageInstance={onManageInstance} />)}
  </Box>;
  if (!rows.length) return null;
  const reviewCount = attention.reduce((count, row) => count + (row.worker?.queueCounts?.needsReview ?? 0), 0);
  const previousReviewCount = previous.reduce((count, row) => count + (row.worker?.queueCounts?.needsReview ?? 0), 0);
  const running = current.filter(row => row.action === "pause").length;
  const ready = current.filter(row => row.action === "start").length;
  const existingFirst = rows.some(row => row.workflow.recipe.queue?.policy === "existing-and-new" || row.worker?.queuePolicy === "existing-and-new");
  const oneNew = rows.some(row => row.workflow.recipe.queue?.policy === "one-new");
  const canvasDeliverySelected = rows.some(row => row.worker ? row.worker.canvasDelivery : row.workflow.canvasDelivery);
  return <Box component="section" aria-label="Quick start workflows" sx={{ minWidth: 0, border: 1, borderColor: "divider", borderRadius: 1.5, m: 0, bgcolor: "background.paper", overflow: "hidden" }}>
    <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", alignItems: "center", gap: 1, pl: workerContentInset, pr: workerRowGutter, py: 0.75 }}>
      <Typography data-worker-title component="h3" variant="subtitle1" sx={{ fontWeight: 700, fontSize: "1.125rem", lineHeight: 1.4 }}>Grade submissions <Box component="span" sx={{ fontWeight: 400, color: "text.secondary", fontSize: "0.75rem", ml: 1 }}>{running} running · {ready} ready</Box></Typography>
      <Button startIcon={<WorkflowActionIcon kind="play" />} size="small" variant={selectedIds.length ? "contained" : "text"} disableElevation disabled={busy || !selectedIds.length} sx={{ minHeight: 28, textTransform: "none", fontSize: "0.75rem" }}
        onClick={() => start(selectedIds)}>Grade selected ({selectedIds.length})</Button>
    </Box>
    <Typography variant="body2" sx={{ m: 0, pl: workerContentInset, pr: workerRowGutter, pb: 0.75, fontSize: "0.75rem", lineHeight: 1.45 }}>
      Keep Chrome and this app open. {existingFirst ? "Grade existing submissions first, then watch for new ones." : "Workers follow their saved grading scope and mode."}{oneNew ? " One-new workflows wait for one new submission." : ""}
    </Typography>
    {renderRows(current, "Active and ready workers")}
    {!current.length && <Typography variant="body2" sx={{ px: 1.5, py: 1 }}>No active or ready workers. Open the groups below to inspect saved runs.</Typography>}
    <Typography variant="caption" component="p" sx={{ m: 0, px: 1.5, py: 0.5, borderTop: 1, borderColor: "divider", lineHeight: 1.45, fontSize: "0.6875rem" }}>
      {canvasDeliverySelected ? "Gemini uses submission evidence and the rubric. Canvas delivery follows each worker’s saved preference and requires explicit companion support. Draft-only workers leave unposted feedback." : rows.some(row => row.workflow.recipe.queue?.assignment === "all-assignments") ? "Gemini suggests ratings from submission text/pages and the rubric; Generate Feedback saves an unposted draft." : "Each selected worker runs in its own window. Feedback stays in an unposted draft."}
    </Typography>
    {attention.length > 0 && <>
      <ButtonBase data-worker-disclosure="attention" aria-expanded={attentionOpen} aria-controls={attentionOpen ? `${regionId}-attention` : undefined}
        onClick={() => setAttentionOpen(value => !value)} sx={{ display: "grid", gridTemplateColumns: "28px minmax(0,1fr)", gridTemplateRows: "auto", gridAutoRows: 0, columnGap: 1, justifyContent: "start", textAlign: "left", minHeight: 28, width: "100%", px: workerRowGutter, py: 0.25, textTransform: "none", fontSize: "0.75rem", fontWeight: 600, color: "text.primary", alignItems: "center", "& > svg": { gridArea: "1 / 1" }, "& [data-worker-disclosure-label]": { gridArea: "1 / 2" } }}>
        <WorkflowActionIcon kind={attentionOpen ? "collapse" : "expand"} /><Box component="span" data-worker-disclosure-label>Needs attention ({attention.length}){reviewCount > 0 ? ` · ${reviewCount} need review` : " · inspect or recover"}</Box>
      </ButtonBase>
      {attentionOpen && <Box id={`${regionId}-attention`}>{renderRows(attention, "Workers needing attention")}</Box>}
    </>}
    {previous.length > 0 && <>
      <ButtonBase data-worker-disclosure="previous" aria-expanded={previousOpen} aria-controls={previousOpen ? `${regionId}-previous` : undefined}
        onClick={() => setPreviousOpen(value => !value)} sx={{ display: "grid", gridTemplateColumns: "28px minmax(0,1fr)", gridTemplateRows: "auto", gridAutoRows: 0, columnGap: 1, justifyContent: "start", textAlign: "left", minHeight: 28, width: "100%", px: workerRowGutter, py: 0.25, textTransform: "none", fontSize: "0.75rem", color: "text.secondary", alignItems: "center", "& > svg": { gridArea: "1 / 1" }, "& [data-worker-disclosure-label]": { gridArea: "1 / 2" } }}><WorkflowActionIcon kind={previousOpen ? "collapse" : "expand"} /><Box component="span" data-worker-disclosure-label>Previous runs ({previous.length}){previousReviewCount > 0 ? ` · ${previousReviewCount} need review` : ""}</Box></ButtonBase>
      {previousOpen && <Box id={`${regionId}-previous`}>{renderRows(previous, "Previous workers")}</Box>}
    </>}
  </Box>;
}
