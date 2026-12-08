"use client";

import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import RecordingQueueSettings from "../RecordingQueueSettings";
import WorkflowActionIcon from "./WorkflowActionIcon";
import { recordingSectionScope, type RecordingRecipe } from "@/lib/recording-workflow";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import type { useWorkflowManager } from "./useWorkflowManager";
import WorkflowCanvasDelivery from "./WorkflowCanvasDelivery";

export default function WorkflowQueueSettings({ workflow, manager }: { workflow: ManagedWorkflow; manager: ReturnType<typeof useWorkflowManager> }) {
  const [editing, setEditing] = useState<{ recipe: RecordingRecipe; version: number }>();
  const [error, setError] = useState("");
  const button = useRef<HTMLButtonElement | null>(null);
  const restoreFocus = useRef(false);
  useEffect(() => { if (!editing && !manager.busy && restoreFocus.current) { button.current?.focus(); restoreFocus.current = false; } }, [editing, manager.busy]);
  const close = () => { restoreFocus.current = true; setEditing(undefined); setError(""); };
  const save = (recipe: RecordingRecipe) => void manager.perform(async () => {
    if (!editing) return;
    try {
      await manager.request({ action: "setWorkflowQueue", workflowId: workflow.id, expectedVersion: editing.version, queue: recipe.queue ?? null });
      if (manager.current()) { close(); manager.setNotice("Queue settings saved to your account. Start a new run to use them."); }
    } catch (error) { if (manager.current()) setError(error instanceof Error ? error.message : "Queue settings could not be saved."); }
  });
  return <Box sx={{ display: "grid", gap: 1, mt: 1 }}>
    <Typography variant="caption">{workflow.recipe.queue ? `${workflow.recipe.queue.courseCode} · ${recordingSectionScope(workflow.recipe.queue.sections)} · ${workflow.recipe.queue.assignment === "all-assignments" ? "all assignments" : "weekly extra-credit quizzes"} · ${workflow.recipe.queue.weeks.length ? `weeks ${workflow.recipe.queue.weeks.join(", ")}` : "all weeks"} · ${workflow.recipe.queue.policy === "existing-and-new" ? "existing and new submissions" : "one new submission"} · ${workflow.canvasDelivery ? "Canvas submission selected (requires companion support)" : "unposted drafts"}` : "No saved queue configuration"}</Typography>
    <WorkflowCanvasDelivery workflow={workflow} manager={manager} />
    {editing ? <Box sx={{ display: "grid", gap: 1 }}>
      <RecordingQueueSettings recipe={editing.recipe} onChange={save} disabled={manager.busy} applyLabel="Save queue settings to account" />
      <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: "auto auto" }}>
        <Button startIcon={<WorkflowActionIcon kind="clear" />} disabled={manager.busy} onClick={close}>Cancel queue edit</Button>
      </Box>
      {error && <Typography role="alert" color="error" variant="body2">{error} Your edit is kept. Refresh, then cancel and reopen to use the latest saved version.</Typography>}
    </Box> : <Button startIcon={<WorkflowActionIcon kind="edit" />} ref={button} disabled={manager.busy} sx={{ justifySelf: "start" }} onClick={() => { setError(""); setEditing({ recipe: workflow.recipe, version: workflow.version }); }}>Edit queue settings</Button>}
  </Box>;
}
