"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import WorkflowActionIcon from "./WorkflowActionIcon";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { RecordingRecipe } from "@/lib/recording-workflow";
import type { useWorkflowManager } from "./useWorkflowManager";

export default function WorkflowSaveControls({ recipe, sourceFile, sourceReference, initialUrl, draftBusy, manager }: {
  recipe: RecordingRecipe; sourceFile: File | null; sourceReference: { id: string; name: string | null } | null;
  initialUrl: string | null; draftBusy: boolean; manager: ReturnType<typeof useWorkflowManager>;
}) {
  const [url, setUrl] = useState(initialUrl || "");
  const [reviewed, setReviewed] = useState<{ recipe: RecordingRecipe; sourceFile: File | null }>();
  const accepted = reviewed?.recipe === recipe && reviewed?.sourceFile === sourceFile;
  return <Box sx={{ display: "grid", gap: 1 }}>
    <Typography variant="subtitle2">Ready to save: {recipe.title}</Typography>
    <TextField size="small" type="url" label="Workflow URL (optional)" value={url} disabled={manager.busy || draftBusy}
      helperText={recipe.queue ? "Leave empty to use https://fac.strayer.edu/grading/needs-grading for this queue's dedicated window." : "Save a direct link to the workflow's page. You can change or clear it later."}
      slotProps={{ htmlInput: { maxLength: 4096, inputMode: "url" } }} onChange={event => setUrl(event.target.value)} />
    <FormControlLabel label={sourceFile ? "I reviewed these steps and want to save this workflow and its original recording privately to my account." : "I reviewed these steps and want to save this workflow to my account."}
      control={<Checkbox checked={accepted} disabled={manager.busy || draftBusy} onChange={(_, checked) => setReviewed(checked ? { recipe, sourceFile } : undefined)} />} />
    <Button startIcon={<WorkflowActionIcon kind="save" />} variant="contained" sx={{ justifySelf: "start" }} disabled={manager.busy || draftBusy || !accepted}
      onClick={() => void manager.perform(() => manager.saveRecipe(recipe, sourceFile, sourceReference, url))}>Save as reusable workflow</Button>
  </Box>;
}
