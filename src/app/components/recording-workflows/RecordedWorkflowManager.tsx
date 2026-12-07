"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import WorkflowActionIcon from "./WorkflowActionIcon";
import InstitutionLabel from "./InstitutionLabel";
import MenuItem from "@mui/material/MenuItem";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import type { RecordingRecipe } from "@/lib/recording-workflow";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import WorkflowAssignments from "./WorkflowAssignments";
import WorkflowInstanceRow from "./WorkflowInstanceRow";
import WorkflowUrl from "./WorkflowUrl";
import WorkflowQueueSettings from "./WorkflowQueueSettings";
import WorkflowQuickStart from "./WorkflowQuickStart";
import WorkflowName from "./WorkflowName";
import WorkflowSaveControls from "./WorkflowSaveControls";
import { updateInstanceDraft, type InstanceDraft } from "./instance-draft";
import { useWorkflowManager } from "./useWorkflowManager";
import { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";
import type { ManagedInstance } from "@/lib/recorded-workflow-manager";
import { workflowRowScope, workflowTableGroups, type WorkflowGrouping } from "./workflow-table-groups";

const actions = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(8rem,max-content))", gap: 1 };
const noInstances: ManagedInstance[] = [];
const noWorkflows: ManagedWorkflow[] = [];

export default function RecordedWorkflowManager({ recipe, sourceFile, sourceReference, draftBusy, draftVersion = 0, initialUrl = null, onReview, children }: {
  recipe: RecordingRecipe | null; sourceFile: File | null; sourceReference: { id: string; name: string | null } | null;
  draftBusy: boolean;
  draftVersion?: number; initialUrl?: string | null;
  onReview: (workflow: ManagedWorkflow) => void;
  children?: ReactNode;
}) {
  const manager = useWorkflowManager();
  const [query, setQuery] = useState("");
  const [grouping, setGrouping] = useState<WorkflowGrouping>("workflow");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [assignmentId, setAssignmentId] = useState("");
  const [creating, setCreating] = useState<InstanceDraft>();
  const [creatingScope, setCreatingScope] = useState("");
  const [previewScope, setPreviewScope] = useState("");
  const pendingFocus = useRef("");
  const data = manager.data;
  const groups = workflowTableGroups(data, grouping, query);
  const instanceWindows = useWorkflowWindowPreviews({ ownerId: manager.ownerId, current: manager.current, request: manager.request,
    instances: data?.instances ?? noInstances, workflows: data?.workflows ?? noWorkflows,
    visibleInstanceIds: groups.flatMap(group => group.kind === "institution" && !expanded.has(group.id) ? [] : group.items.flatMap(item => expanded.has(workflowRowScope(group, item.workflow.id)) ? item.instances.map(instance => instance.id) : [])) });
  useEffect(() => {
    const target = pendingFocus.current && document.getElementById(pendingFocus.current);
    if (target && !target.matches(":disabled") && target.getAttribute("aria-disabled") !== "true") { target.focus(); pendingFocus.current = ""; }
  }, [creating, assignmentId, data, manager.busy, expanded]);
  const reveal = (workflowId: string) => setExpanded(previous => new Set(previous).add(workflowId));
  const openWorkflowWindow = (workflow: ManagedWorkflow, scopeId: string) => {
    reveal(scopeId);
    const instances = data?.instances.filter(instance => instance.workflowId === workflow.id && !instance.archivedQueueRun) ?? [];
    if (instances.length === 1) { void instanceWindows.action(instances[0].id, "workflowWindowOpen"); return; }
    if (instances.length > 1) {
      const shown = groups.flatMap(group => group.items.filter(item => item.workflow.id === workflow.id).flatMap(item => item.instances.filter(instance => !instance.archivedQueueRun)));
      setExpanded(previous => new Set([...previous, ...groups.filter(group => group.items.some(item => item.workflow.id === workflow.id)).flatMap(group => [group.id, workflowRowScope(group, workflow.id)])]));
      pendingFocus.current = `instance-url-${(shown[0] || instances[0]).id}`;
      manager.setNotice(`Choose the URL in the instance row whose Chrome window you want to open for ${workflow.title}.`);
    } else if (!workflow.assignmentInstitutionIds.length) {
      setAssignmentId(scopeId);
      manager.setNotice("Assign this workflow to an institution, then add an instance to open its dedicated window.");
    } else {
      pendingFocus.current = `instance-institution-${scopeId}`;
      setCreatingScope(scopeId);
      setCreating({ workflowId: workflow.id, institutionId: "", name: "", id: crypto.randomUUID() });
      manager.setNotice("Choose an assigned institution and create an instance before opening its window.");
    }
  };

  return <>
    {manager.ownerId && <WorkflowQuickStart key={manager.ownerId} manager={manager} instanceWindows={instanceWindows} />}
    {children}
    <Box component="section" aria-label="Saved recorded workflows" sx={{ display: "grid", gap: 2, m: 2, p: 2, border: 1, borderColor: "divider", borderRadius: 1, minWidth: 0 }}>
    <Typography component="h2" variant="h6">Saved workflows and instances</Typography>
    <Typography variant="body2">Save reviewed workflows to your account, explicitly assign institutions, and create as many instances as you need. Each instance uses its selected Chrome window and attempt. Saved settings return after sign-in; runs never start automatically.</Typography>
    {!manager.ownerId ? <Alert severity="info">Sign in to save and manage reusable workflows.</Alert> : <>
      {recipe && <WorkflowSaveControls key={draftVersion} recipe={recipe} sourceFile={sourceFile} sourceReference={sourceReference}
        initialUrl={initialUrl} draftBusy={draftBusy} manager={manager} />}
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(12rem,1fr) auto auto auto" }, gap: 1 }}>
        <TextField size="small" label="Search workflows, institutions or instances" value={query} onChange={event => {
          const value = event.target.value; setQuery(value);
          if (value.trim()) setExpanded(previous => new Set([...previous, ...workflowTableGroups(data, grouping, value).flatMap(group => [group.id, ...group.items.map(item => workflowRowScope(group, item.workflow.id))])]));
        }} />
        <Button startIcon={<WorkflowActionIcon kind="refresh" />} disabled={manager.busy} onClick={() => void manager.perform(async () => { await manager.request(); })}>Refresh library</Button>
        <Button startIcon={<WorkflowActionIcon kind="refresh" />} disabled={manager.busy} onClick={() => void manager.perform(async () => { await manager.refreshBrowser(); await manager.refreshWorkers(); })}>Refresh Chrome windows</Button>
        <Button startIcon={<WorkflowActionIcon kind="download" />} component="a" href="/strayer-companion.zip" download>Download companion</Button>
      </Box>
      <ToggleButtonGroup exclusive value={grouping} aria-label="Group saved workflows" size="small" sx={{ justifySelf: "start" }} onChange={(_, value: WorkflowGrouping | null) => {
        if (!value) return; setGrouping(value); setAssignmentId(""); setCreating(undefined); manager.closePreview();
        if (query.trim()) setExpanded(new Set(workflowTableGroups(data, value, query).flatMap(group => [group.id, ...group.items.map(item => workflowRowScope(group, item.workflow.id))])));
      }}><ToggleButton value="workflow" sx={{ gap: 1 }}><WorkflowActionIcon kind="workflow" />By workflow</ToggleButton><ToggleButton value="institution" sx={{ gap: 1 }}><WorkflowActionIcon kind="institution" />By institution</ToggleButton></ToggleButtonGroup>
      <Typography variant="body2">Install the unpacked companion in Chrome Extensions with Developer mode enabled. Open the target page in your chosen window. For pages outside Strayer, click the companion toolbar icon to bind the tab, then refresh Chrome windows here.</Typography>
      <Alert severity="info">Quick start opens each selected instance’s dedicated window, prepares FAC, and uses its saved course, section, assignment and week settings. Existing-and-new mode grades existing eligible submissions, then watches for new arrivals. One-new mode waits for one new submission and stops at an unposted draft. Opening a URL or thumbnail only opens or focuses its window. Other workflows support running the selected attempt once or watching open Strayer attempts. Pause and Stop take effect at safe step boundaries.</Alert>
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
          {groups.map(group => <Fragment key={group.id}>
            {group.kind === "institution" && <TableBody><TableRow sx={{ bgcolor: "action.selected" }}><TableCell colSpan={5}>
              <Button startIcon={<WorkflowActionIcon kind={expanded.has(group.id) ? "collapse" : "expand"} />} aria-expanded={expanded.has(group.id)} aria-controls={expanded.has(group.id) ? `institution-group-${group.id}` : undefined} onClick={() => setExpanded(previous => { const next = new Set(previous); if (next.has(group.id)) next.delete(group.id); else next.add(group.id); return next; })}><Box component="span" sx={{ mr: 1 }}>{expanded.has(group.id) ? "Hide" : "Show"}</Box><InstitutionLabel institution={data.institutions.find(item => `institution:${item.id}` === group.id)} fallback={group.label} /></Button>
              <Typography component="span" variant="caption">{group.items.reduce((count, item) => count + item.instances.filter(instance => !instance.archivedQueueRun).length, 0)} instances</Typography>
            </TableCell></TableRow></TableBody>}
            {(group.kind === "workflow" || expanded.has(group.id)) && group.items.map(({ workflow, instances }) => {
              const scopeId = workflowRowScope(group, workflow.id);
              return <Fragment key={scopeId}><TableBody id={group.kind === "institution" && group.items[0].workflow.id === workflow.id ? `institution-group-${group.id}` : undefined}>
            <TableRow sx={{ bgcolor: "action.hover" }}>
              <TableCell component="th" scope="row"><Button startIcon={<WorkflowActionIcon kind={expanded.has(scopeId) ? "collapse" : "expand"} />} id={`workflow-disclosure-${scopeId}`} aria-label={`${expanded.has(scopeId) ? "Hide" : "Show"} instances for ${workflow.title}`} aria-expanded={expanded.has(scopeId)} aria-controls={`workflow-instances-${scopeId}`} onClick={() => setExpanded(previous => { const next = new Set(previous); if (next.has(scopeId)) next.delete(scopeId); else next.add(scopeId); return next; })}>{expanded.has(scopeId) ? "Hide instances" : "Show instances"}</Button><WorkflowName name={workflow.title} workflowId={workflow.id} manager={manager} /><Typography variant="caption">{workflow.sourceRecordingName || "Imported workflow; no original recording"}</Typography><WorkflowUrl workflow={workflow} manager={manager} onOpen={() => openWorkflowWindow(workflow, scopeId)} /><WorkflowQueueSettings workflow={workflow} manager={manager} /></TableCell>
              <TableCell data-label="Institutions">{workflow.assignmentInstitutionIds.map(id => data.institutions.find(item => item.id === id)?.label || "Unavailable institution").join(", ") || "Not assigned"}</TableCell>
              <TableCell data-label="Instances">{instances.filter(instance => !instance.archivedQueueRun).length} instances in this group</TableCell>
              <TableCell data-label="Status">Saved version {workflow.version}</TableCell>
              <TableCell><Box sx={actions}>
                <Button startIcon={<WorkflowActionIcon kind="review" />} disabled={manager.busy || draftBusy} onClick={() => onReview(workflow)}>Review steps</Button>
                <Button startIcon={<WorkflowActionIcon kind="play" />} disabled={manager.busy || !workflow.sourceRecordingId}
                  aria-expanded={manager.preview?.workflowId === workflow.id && previewScope === scopeId} aria-controls={manager.preview?.workflowId === workflow.id && previewScope === scopeId ? `workflow-original-${scopeId}` : undefined}
                  onClick={() => manager.preview?.workflowId === workflow.id && previewScope === scopeId ? manager.closePreview() : void manager.perform(async () => { await manager.openOriginal(workflow); setPreviewScope(scopeId); })}>
                  {manager.preview?.workflowId === workflow.id && previewScope === scopeId ? "Hide original recording" : "Original recording"}
                </Button>
                <Button startIcon={<WorkflowActionIcon kind="institution" />} id={`workflow-assign-${scopeId}`} disabled={manager.busy} aria-expanded={assignmentId === scopeId} onClick={() => { reveal(scopeId); setAssignmentId(assignmentId === scopeId ? "" : scopeId); }}>Assign institutions</Button>
                <Button startIcon={<WorkflowActionIcon kind="add" />} id={`workflow-add-${scopeId}`} disabled={manager.busy || !workflow.assignmentInstitutionIds.length} onClick={() => { reveal(scopeId); setCreatingScope(scopeId); pendingFocus.current = `instance-institution-${scopeId}`; setCreating({ workflowId: workflow.id, institutionId: "", name: "", id: crypto.randomUUID() }); }}>Add instance</Button>
              </Box></TableCell>
            </TableRow>
            {manager.preview?.workflowId === workflow.id && previewScope === scopeId && <TableRow><TableCell colSpan={5}>
              <Box id={`workflow-original-${scopeId}`} component="section" aria-label="Original recording" sx={{ display: "grid", gap: 1, maxWidth: "54rem" }}>
                <Typography variant="subtitle2">{manager.preview.title}</Typography>
                <Box component="video" src={manager.preview.url} controls preload="metadata" aria-label={manager.preview.title} sx={{ width: "100%", maxHeight: "55vh" }} />
                <Button startIcon={<WorkflowActionIcon kind="download" />} sx={{ justifySelf: "start" }} disabled={manager.busy} onClick={() => void manager.perform(manager.downloadOriginal)}>Download original</Button>
              </Box>
            </TableCell></TableRow>}
            </TableBody><TableBody id={`workflow-instances-${scopeId}`} hidden={!expanded.has(scopeId)} sx={{ "&[hidden]": { display: "none" }, "& > tr > :first-child": { borderLeft: 3, borderLeftColor: "divider" } }}>
            {assignmentId === scopeId && <TableRow><TableCell colSpan={5}><WorkflowAssignments key={`${scopeId}:${workflow.assignmentInstitutionIds.join(",")}`} workflow={workflow} manager={manager} onClose={() => { pendingFocus.current = `workflow-assign-${scopeId}`; setAssignmentId(""); }} /></TableCell></TableRow>}
            {creating?.workflowId === workflow.id && creatingScope === scopeId && <TableRow><TableCell colSpan={5}><Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr auto auto" } }}>
              <TextField id={`instance-institution-${scopeId}`} select size="small" label="Institution for new instance" value={creating.institutionId} disabled={manager.busy} onChange={event => {
                const institutionId = event.target.value;
                setCreating(previous => updateInstanceDraft(previous, creating.id, { institutionId }));
              }}>
                <MenuItem value="">Choose an assigned institution</MenuItem>
                {data.institutions.filter(item => workflow.assignmentInstitutionIds.includes(item.id)).map(item => <MenuItem key={item.id} value={item.id}>{item.label}</MenuItem>)}
              </TextField>
              <TextField size="small" label="Instance name (optional)" value={creating.name} disabled={manager.busy} onChange={event => {
                const name = event.target.value;
                setCreating(previous => updateInstanceDraft(previous, creating.id, { name }));
              }} />
              <Button startIcon={<WorkflowActionIcon kind="add" />} disabled={manager.busy || !creating.institutionId} onClick={() => void manager.perform(async () => {
                await manager.request({ action: "createInstance", id: creating.id, workflowId: workflow.id, institutionId: creating.institutionId, name: creating.name.trim() || null, windowId: null });
                if (manager.current()) {
                  if (grouping === "institution") setExpanded(previous => new Set(previous).add(`institution:${creating.institutionId}`).add(`institution:${creating.institutionId}:${workflow.id}`));
                  pendingFocus.current = `instance-institution-edit-${creating.id}`; setCreating(undefined);
                }
              })}>Create instance</Button>
              <Button startIcon={<WorkflowActionIcon kind="clear" />} disabled={manager.busy} onClick={() => { pendingFocus.current = `workflow-add-${scopeId}`; setCreating(undefined); }}>Cancel</Button>
            </Box></TableCell></TableRow>}
            {instances.map(instance => <WorkflowInstanceRow key={instance.id} workflow={workflow} instance={instance} institution={data.institutions.find(item => item.id === instance.institutionId)} manager={manager} instanceWindows={instanceWindows}
              onAssign={() => { reveal(scopeId); setAssignmentId(scopeId); }} onInstitutionChanged={institutionId => {
                if (grouping === "institution") setExpanded(previous => new Set(previous).add(`institution:${institutionId}`).add(`institution:${institutionId}:${workflow.id}`));
                pendingFocus.current = `instance-institution-edit-${instance.id}`;
              }} />)}
            {!instances.length && <TableRow><TableCell colSpan={5}>No instances in this group. Assign institutions, then add an instance.</TableCell></TableRow>}
          </TableBody></Fragment>; })}</Fragment>)}
            {!groups.length && <TableBody><TableRow><TableCell colSpan={5}>{query ? "No workflows match this search." : "No saved workflows yet. Create or import one above, review it, then save it here."}</TableCell></TableRow></TableBody>}
        </Table>
      </TableContainer>}
    </>}
  </Box></>;
}
