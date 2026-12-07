"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { RecordingRecipe } from "@/lib/recording-workflow";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import WorkflowAssignments from "./WorkflowAssignments";
import WorkflowInstanceRow from "./WorkflowInstanceRow";
import { useWorkflowManager } from "./useWorkflowManager";

const actions = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(8rem,max-content))", gap: 1 };

export default function RecordedWorkflowManager({ recipe, sourceFile, sourceReference, draftBusy, onReview }: {
  recipe: RecordingRecipe | null; sourceFile: File | null; sourceReference: { id: string; name: string | null } | null;
  draftBusy: boolean;
  onReview: (workflow: ManagedWorkflow) => void;
}) {
  const manager = useWorkflowManager();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [assignmentId, setAssignmentId] = useState("");
  const [creating, setCreating] = useState<{ workflowId: string; institutionId: string; name: string; id: string }>();
  const [reviewed, setReviewed] = useState<{ recipe: RecordingRecipe; sourceFile: File | null }>();
  const pendingFocus = useRef("");
  const accepted = reviewed?.recipe === recipe && reviewed?.sourceFile === sourceFile;
  const data = manager.data;
  useEffect(() => {
    const target = pendingFocus.current && document.getElementById(pendingFocus.current);
    if (target && !target.matches(":disabled") && target.getAttribute("aria-disabled") !== "true") { target.focus(); pendingFocus.current = ""; }
  }, [creating, assignmentId, data, manager.busy]);
  const workflows = data?.workflows.filter(workflow => `${workflow.title} ${workflow.sourceRecordingName || ""} ${workflow.assignmentInstitutionIds.map(id => data.institutions.find(item => item.id === id)?.label || "").join(" ")} ${data.instances.filter(instance => instance.workflowId === workflow.id).map(instance => instance.name).join(" ")}`.toLowerCase().includes(query.toLowerCase())) ?? [];
  const reveal = (workflowId: string) => setExpanded(previous => new Set(previous).add(workflowId));

  return <Box component="section" aria-label="Saved recorded workflows" sx={{ display: "grid", gap: 2, m: 2, p: 2, border: 1, borderColor: "divider", borderRadius: 1, minWidth: 0 }}>
    <Typography component="h2" variant="h6">Saved workflows and instances</Typography>
    <Typography variant="body2">Save reviewed workflows to your account, explicitly assign institutions, and create as many instances as you need. Each instance uses its selected Chrome window and attempt. Saved settings return after sign-in; runs never start automatically.</Typography>
    {!manager.ownerId ? <Alert severity="info">Sign in to save and manage reusable workflows.</Alert> : <>
      {recipe && <Box sx={{ display: "grid", gap: 1 }}>
        <Typography variant="subtitle2">Ready to save: {recipe.title}</Typography>
        <FormControlLabel label={sourceFile ? "I reviewed these steps and want to save this workflow and its original recording privately to my account." : "I reviewed these steps and want to save this workflow to my account."}
          control={<Checkbox checked={accepted} disabled={manager.busy || draftBusy} onChange={(_, checked) => setReviewed(checked ? { recipe, sourceFile } : undefined)} />} />
        <Button variant="contained" sx={{ justifySelf: "start" }} disabled={manager.busy || draftBusy || !accepted} onClick={() => void manager.perform(() => manager.saveRecipe(recipe, sourceFile, sourceReference))}>Save as reusable workflow</Button>
      </Box>}
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(12rem,1fr) auto auto auto" }, gap: 1 }}>
        <TextField size="small" label="Search workflows, institutions or instances" value={query} onChange={event => {
          const value = event.target.value; setQuery(value);
          if (value.trim()) setExpanded(previous => new Set([...previous, ...(data?.instances.filter(instance => instance.name.toLowerCase().includes(value.toLowerCase())).map(instance => instance.workflowId) ?? [])]));
        }} />
        <Button disabled={manager.busy} onClick={() => void manager.perform(async () => { await manager.request(); })}>Refresh library</Button>
        <Button disabled={manager.busy} onClick={() => void manager.perform(async () => { await manager.refreshBrowser(); await manager.refreshWorkers(); })}>Refresh Chrome windows</Button>
        <Button component="a" href="/strayer-companion.zip" download>Download companion</Button>
      </Box>
      <Typography variant="body2">Install the unpacked companion in Chrome Extensions with Developer mode enabled. Open the target page in your chosen window. For pages outside Strayer, click the companion toolbar icon to bind the tab, then refresh Chrome windows here.</Typography>
      <Alert severity="info">Run processes the selected attempt once. Optional watching checks open Strayer attempts in that window, course and assignment only when the final grade, criterion score and draft are empty and the report is verified. It does not navigate grading queues or open tabs. Report-backed grading stops at an unposted draft. Other explicitly bound pages support approved page checks and navigation only. Pause and Stop take effect at safe step boundaries.</Alert>
      <Box aria-live="polite" aria-atomic="true">{manager.error && <Alert severity="error">{manager.error}</Alert>}{manager.notice && <Alert severity="info">{manager.notice}</Alert>}</Box>
      {!data ? <Typography role="status">{manager.error ? "The saved library is unavailable. Refresh to retry." : "Loading saved workflows..."}</Typography> : <TableContainer tabIndex={0} role="region" aria-label="Workflow management table">
        <Table size="small" aria-label="Saved workflows with institution instances" sx={{
          "& th, & td": { verticalAlign: "top", overflowWrap: "anywhere" },
          "@media(max-width:899px)": {
            "& thead": { display: "none" },
            "& tr": { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 1, borderBottom: 1, borderColor: "divider", py: 1 },
            "& td, & th": { display: "block", border: 0, minWidth: 0, px: 1, py: 0.5 },
            "& tr > :first-child, & tr > :last-child, & td[colspan]": { gridColumn: "1 / -1" },
            "& td[data-label]::before": { content: "attr(data-label)", display: "block", fontSize: "0.75rem", fontWeight: 600, mb: 0.5 },
          },
        }}>
          <TableHead><TableRow><TableCell>Workflow / instance</TableCell><TableCell>Institutions</TableCell><TableCell>Chrome window and attempt</TableCell><TableCell>Status</TableCell><TableCell>Actions</TableCell></TableRow></TableHead>
          {workflows.map(workflow => <Fragment key={workflow.id}><TableBody>
            <TableRow sx={{ bgcolor: "action.hover" }}>
              <TableCell component="th" scope="row"><Button id={`workflow-disclosure-${workflow.id}`} aria-label={`${expanded.has(workflow.id) ? "Hide" : "Show"} instances for ${workflow.title}`} aria-expanded={expanded.has(workflow.id)} aria-controls={`workflow-instances-${workflow.id}`} onClick={() => setExpanded(previous => { const next = new Set(previous); if (next.has(workflow.id)) next.delete(workflow.id); else next.add(workflow.id); return next; })}>{expanded.has(workflow.id) ? "Hide instances" : "Show instances"}</Button><Typography sx={{ fontWeight: 600 }}>{workflow.title}</Typography><Typography variant="caption">{workflow.sourceRecordingName || "Imported workflow; no original recording"}</Typography></TableCell>
              <TableCell data-label="Institutions">{workflow.assignmentInstitutionIds.map(id => data.institutions.find(item => item.id === id)?.label || "Unavailable institution").join(", ") || "Not assigned"}</TableCell>
              <TableCell data-label="Instances">{data.instances.filter(instance => instance.workflowId === workflow.id).length} instances</TableCell>
              <TableCell data-label="Status">Saved version {workflow.version}</TableCell>
              <TableCell><Box sx={actions}>
                <Button disabled={manager.busy || draftBusy} onClick={() => onReview(workflow)}>Review steps</Button>
                <Button disabled={manager.busy || !workflow.sourceRecordingId}
                  aria-expanded={manager.preview?.workflowId === workflow.id} aria-controls={manager.preview?.workflowId === workflow.id ? `workflow-original-${workflow.id}` : undefined}
                  onClick={() => manager.preview?.workflowId === workflow.id ? manager.closePreview() : void manager.perform(() => manager.openOriginal(workflow))}>
                  {manager.preview?.workflowId === workflow.id ? "Hide original recording" : "Original recording"}
                </Button>
                <Button id={`workflow-assign-${workflow.id}`} disabled={manager.busy} aria-expanded={assignmentId === workflow.id} onClick={() => { reveal(workflow.id); setAssignmentId(assignmentId === workflow.id ? "" : workflow.id); }}>Assign institutions</Button>
                <Button id={`workflow-add-${workflow.id}`} disabled={manager.busy || !workflow.assignmentInstitutionIds.length} onClick={() => { reveal(workflow.id); pendingFocus.current = `instance-institution-${workflow.id}`; setCreating({ workflowId: workflow.id, institutionId: "", name: "", id: crypto.randomUUID() }); }}>Add instance</Button>
              </Box></TableCell>
            </TableRow>
            {manager.preview?.workflowId === workflow.id && <TableRow><TableCell colSpan={5}>
              <Box id={`workflow-original-${workflow.id}`} component="section" aria-label="Original recording" sx={{ display: "grid", gap: 1, maxWidth: "54rem" }}>
                <Typography variant="subtitle2">{manager.preview.title}</Typography>
                <Box component="video" src={manager.preview.url} controls preload="metadata" aria-label={manager.preview.title} sx={{ width: "100%", maxHeight: "55vh" }} />
                <Button sx={{ justifySelf: "start" }} disabled={manager.busy} onClick={() => void manager.perform(manager.downloadOriginal)}>Download original</Button>
              </Box>
            </TableCell></TableRow>}
            </TableBody><TableBody id={`workflow-instances-${workflow.id}`} hidden={!expanded.has(workflow.id)} sx={{ "&[hidden]": { display: "none" }, "& > tr > :first-child": { borderLeft: 3, borderLeftColor: "divider" } }}>
            {assignmentId === workflow.id && <TableRow><TableCell colSpan={5}><WorkflowAssignments key={`${workflow.id}:${workflow.assignmentInstitutionIds.join(",")}`} workflow={workflow} manager={manager} onClose={() => { pendingFocus.current = `workflow-assign-${workflow.id}`; setAssignmentId(""); }} /></TableCell></TableRow>}
            {creating?.workflowId === workflow.id && <TableRow><TableCell colSpan={5}><Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr auto auto" } }}>
              <TextField id={`instance-institution-${workflow.id}`} select size="small" label="Institution for new instance" value={creating.institutionId} disabled={manager.busy} onChange={event => setCreating({ ...creating, institutionId: event.target.value })}>
                <MenuItem value="">Choose an assigned institution</MenuItem>
                {data.institutions.filter(item => workflow.assignmentInstitutionIds.includes(item.id)).map(item => <MenuItem key={item.id} value={item.id}>{item.label}</MenuItem>)}
              </TextField>
              <TextField size="small" label="Instance name (optional)" value={creating.name} disabled={manager.busy} onChange={event => setCreating({ ...creating, name: event.target.value })} />
              <Button disabled={manager.busy || !creating.institutionId} onClick={() => void manager.perform(async () => {
                await manager.request({ action: "createInstance", id: creating.id, workflowId: workflow.id, institutionId: creating.institutionId, name: creating.name.trim() || null, windowId: null });
                if (manager.current()) { pendingFocus.current = `workflow-disclosure-${workflow.id}`; setCreating(undefined); }
              })}>Create instance</Button>
              <Button disabled={manager.busy} onClick={() => { pendingFocus.current = `workflow-add-${workflow.id}`; setCreating(undefined); }}>Cancel</Button>
            </Box></TableCell></TableRow>}
            {data.instances.filter(instance => instance.workflowId === workflow.id).map(instance => <WorkflowInstanceRow key={instance.id} workflow={workflow} instance={instance} institution={data.institutions.find(item => item.id === instance.institutionId)} manager={manager} />)}
            {!data.instances.some(instance => instance.workflowId === workflow.id) && <TableRow><TableCell colSpan={5}>No instances yet. Assign institutions, then add an instance.</TableCell></TableRow>}
          </TableBody></Fragment>)}
            {!workflows.length && <TableBody><TableRow><TableCell colSpan={5}>{query ? "No workflows match this search." : "No saved workflows yet. Create or import one above, review it, then save it here."}</TableCell></TableRow></TableBody>}
        </Table>
      </TableContainer>}
    </>}
  </Box>;
}
