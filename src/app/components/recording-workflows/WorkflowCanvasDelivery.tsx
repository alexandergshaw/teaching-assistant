"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormLabel from "@mui/material/FormLabel";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Typography from "@mui/material/Typography";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import WorkflowActionIcon from "./WorkflowActionIcon";
import { canvasSubmissionPreference, saveCanvasDeliveryPreference, supportsCanvasDeliverySetting } from "./workflow-canvas-delivery";
import type { useWorkflowManager } from "./useWorkflowManager";

export default function WorkflowCanvasDelivery({ workflow, manager }: { workflow: ManagedWorkflow; manager: ReturnType<typeof useWorkflowManager> }) {
  const [edit, setEdit] = useState<{ choice: "draft" | "submit"; version: number; ownerId: string }>();
  const [error, setError] = useState("");
  const supported = supportsCanvasDeliverySetting(workflow, manager);
  if (!supported && !workflow.canvasDelivery) return null;
  const savedChoice = workflow.canvasDelivery ? "submit" : "draft";
  const choice = edit?.choice ?? savedChoice;
  const available = supported && manager.canvasAssessmentCommentDeliveryAvailable === true;
  const save = () => void manager.perform(async () => {
    if (!edit || !manager.current()) return;
    try {
      if (edit.ownerId !== manager.ownerId) throw new Error("The signed-in account changed. Reopen this workflow before changing delivery.");
      const complete = await saveCanvasDeliveryPreference(manager, workflow, edit.version, choice === "submit" ? canvasSubmissionPreference : null);
      if (complete) { setEdit(undefined); setError(""); manager.setNotice(choice === "submit"
        ? "Canvas delivery preference saved. Existing workers keep their current delivery until you explicitly choose Adopt saved submit-and-close on an eligible paused or blocked worker in its original Chrome session. Other instances are not started."
        : "Draft-only delivery saved. Existing workers are not restarted or changed. Review their saved version before continuing."); }
    } catch (error) { if (manager.current()) setError(error instanceof Error ? error.message : "Canvas delivery could not be saved."); }
  });
  return <Box component="section" aria-label="Canvas delivery preference" sx={{ display: "grid", gap: 0.75, borderTop: 1, borderColor: "divider", pt: 1 }}>
    <FormControl component="fieldset" disabled={manager.busy || !manager.ownerId}>
      <FormLabel component="legend">Canvas delivery</FormLabel>
      <RadioGroup aria-label="Canvas delivery" value={choice} onChange={event => {
        const value = event.target.value;
        if (value !== "draft" && value !== "submit" || value === "submit" && !available) return;
        setEdit(previous => ({ choice: value, version: previous?.version ?? workflow.version, ownerId: previous?.ownerId ?? manager.ownerId })); setError("");
      }}>
        <FormControlLabel value="draft" control={<Radio size="small" />} label="Leave an unposted draft (default)" />
        <FormControlLabel value="submit" disabled={!available} control={<Radio size="small" />} label="Submit the rubric and comment to Canvas, then close verified worker-created attempt tabs" />
      </RadioGroup>
    </FormControl>
    <Typography variant="caption">Saving this preference does not submit anything. Submission requires a compatible companion to verify the exact Canvas attempt. Only verified attempt tabs created by the worker may close after confirmed delivery.</Typography>
    {!available && <Typography variant="caption">Canvas submission is unavailable in the connected companion. Select draft-only delivery to grade with this companion.</Typography>}
    <Typography variant="caption">Queue or institution changes clear submission consent. Review and select it again for the new workflow version.</Typography>
    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2,max-content)", gap: 0.5 }}>
      <Button size="small" startIcon={<WorkflowActionIcon kind="save" />} disabled={manager.busy || !edit || choice === savedChoice} onClick={save}>Save delivery preference</Button>
      {edit && <Button size="small" startIcon={<WorkflowActionIcon kind="clear" />} disabled={manager.busy} onClick={() => { setEdit(undefined); setError(""); }}>Cancel delivery edit</Button>}
    </Box>
    {error && <Typography role="alert" variant="body2" color="error">{error} Your selection is kept. If the saved workflow changed, refresh and cancel this edit before choosing again.</Typography>}
  </Box>;
}
