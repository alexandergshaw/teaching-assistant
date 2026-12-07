"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import WorkflowActionIcon from "./WorkflowActionIcon";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Typography from "@mui/material/Typography";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import type { useWorkflowManager } from "./useWorkflowManager";

export default function WorkflowAssignments({ workflow, manager, onClose }: {
  workflow: ManagedWorkflow; manager: ReturnType<typeof useWorkflowManager>; onClose: () => void;
}) {
  const [selected, setSelected] = useState(workflow.assignmentInstitutionIds);
  const institutions = manager.data?.institutions ?? [];
  return <Box sx={{ display: "grid", gap: 1, p: 2 }}>
    <Typography component="h4" variant="subtitle2">Assign {workflow.title} to institutions</Typography>
    <Typography variant="body2">Choose institutions individually or select all. Saving assignments does not start a run.</Typography>
    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,14rem),1fr))", gap: 1 }}>
      {institutions.map(item => <FormControlLabel key={item.id} label={item.label}
        control={<Checkbox disabled={manager.busy} checked={selected.includes(item.id)} onChange={(_, checked) => setSelected(values => checked ? [...values, item.id] : values.filter(id => id !== item.id))} />} />)}
    </Box>
    {!institutions.length && <Typography variant="body2">Add institutions in Settings to assign this workflow.</Typography>}
    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(9rem,max-content))", gap: 1 }}>
      <Button startIcon={<WorkflowActionIcon kind="select" />} disabled={manager.busy || !institutions.length} onClick={() => setSelected(institutions.map(item => item.id))}>Select all institutions</Button>
      <Button startIcon={<WorkflowActionIcon kind="clear" />} disabled={manager.busy || !selected.length} onClick={() => setSelected([])}>Clear selection</Button>
      <Button startIcon={<WorkflowActionIcon kind="save" />} variant="contained" disabled={manager.busy} onClick={() => void manager.perform(async () => {
        const removed = workflow.assignmentInstitutionIds.filter(id => !selected.includes(id));
        const affected = manager.data?.instances.filter(instance => instance.workflowId === workflow.id && removed.includes(instance.institutionId)) ?? [];
        if (affected.length) throw new Error("Stop and remove the institution's instances before removing its assignment.");
        if (!manager.current()) return;
        await manager.request({ action: "assign", workflowId: workflow.id, institutionIds: selected, previousInstitutionIds: workflow.assignmentInstitutionIds });
        if (manager.current()) { manager.setNotice("Institution assignments saved. Instances run only when you select Run."); onClose(); }
      })}>Save assignments</Button>
      <Button startIcon={<WorkflowActionIcon kind="clear" />} disabled={manager.busy} onClick={onClose}>Cancel</Button>
    </Box>
  </Box>;
}
