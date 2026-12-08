"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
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
import { recordingSectionScope } from "@/lib/recording-workflow";
import type { ManagedInstance, ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import WorkflowActionIcon from "./WorkflowActionIcon";
import InstitutionLabel from "./InstitutionLabel";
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
import { workflowRowScope, workflowTableGroups, type WorkflowGrouping } from "./workflow-table-groups";

const actions = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(7rem,max-content))", gap: 0.5 };
const noInstances: ManagedInstance[] = [];
const noWorkflows: ManagedWorkflow[] = [];
const hidden = { "&[hidden]": { display: "none" } };

export default function RecordedWorkflowManager({ recipe, sourceFile, sourceReference, draftBusy, draftVersion = 0, initialUrl = null, onReview, children }: {
  recipe: RecordingRecipe | null; sourceFile: File | null; sourceReference: { id: string; name: string | null } | null;
  draftBusy: boolean; draftVersion?: number; initialUrl?: string | null;
  onReview: (workflow: ManagedWorkflow) => void; children?: ReactNode;
}) {
  const manager = useWorkflowManager();
  const [query, setQuery] = useState("");
  const [grouping, setGrouping] = useState<WorkflowGrouping>("workflow");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [settings, setSettings] = useState<Set<string>>(new Set());
  const [authoringOpen, setAuthoringOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [assignmentId, setAssignmentId] = useState("");
  const [creating, setCreating] = useState<InstanceDraft>();
  const [creatingScope, setCreatingScope] = useState("");
  const [previewScope, setPreviewScope] = useState("");
  const [managed, setManaged] = useState({ id: "", request: 0 });
  const pendingFocus = useRef("");
  const data = manager.data;
  const groups = workflowTableGroups(data, grouping, query);
  const instanceWindows = useWorkflowWindowPreviews({ ownerId: manager.ownerId, current: manager.current, request: manager.request,
    instances: data?.instances ?? noInstances, workflows: data?.workflows ?? noWorkflows,
    visibleInstanceIds: groups.flatMap(group => group.kind === "institution" && !expanded.has(group.id) ? [] : group.items.flatMap(item => expanded.has(workflowRowScope(group, item.workflow.id)) ? item.instances.map(instance => instance.id) : [])) });
  useEffect(() => {
    const target = pendingFocus.current && document.getElementById(pendingFocus.current);
    if (target && !target.closest("[hidden]") && !target.matches(":disabled") && target.getAttribute("aria-disabled") !== "true") { target.focus(); pendingFocus.current = ""; }
  }, [creating, assignmentId, data, manager.busy, expanded, managed, settings, query]);
  const reveal = (id: string) => setExpanded(previous => new Set(previous).add(id));
  const toggle = (values: Set<string>, id: string) => { const next = new Set(values); if (next.has(id)) next.delete(id); else next.add(id); return next; };
  const manageInstance = (instanceId: string) => {
    const matches = workflowTableGroups(data, grouping, "").filter(group => group.items.some(item => item.instances.some(instance => instance.id === instanceId)));
    setQuery("");
    setExpanded(previous => new Set([...previous, ...matches.flatMap(group => [group.id, ...group.items.filter(item => item.instances.some(instance => instance.id === instanceId)).map(item => workflowRowScope(group, item.workflow.id))])]));
    setManaged(previous => ({ id: instanceId, request: previous.request + 1 }));
    pendingFocus.current = `instance-settings-${instanceId}`;
  };
  const beginCreate = (workflow: ManagedWorkflow, scopeId: string) => {
    reveal(scopeId);
    const eligible = data?.institutions.filter(item => workflow.assignmentInstitutionIds.includes(item.id)) ?? [];
    if (!eligible.length) {
      setSettings(previous => new Set(previous).add(scopeId)); setAssignmentId(scopeId);
      manager.setNotice("Assign an institution to add a browser."); return;
    }
    setCreatingScope(scopeId);
    setCreating({ workflowId: workflow.id, institutionId: eligible.length === 1 ? eligible[0].id : "", name: "", id: crypto.randomUUID() });
    pendingFocus.current = eligible.length === 1 ? `instance-name-${scopeId}` : `instance-institution-${scopeId}`;
  };
  const openWorkflowWindow = (workflow: ManagedWorkflow, scopeId: string) => {
    reveal(scopeId);
    const instances = data?.instances.filter(instance => instance.workflowId === workflow.id && !instance.archivedQueueRun) ?? [];
    if (instances.length === 1) { void instanceWindows.action(instances[0].id, "workflowWindowOpen"); return; }
    if (!instances.length) { beginCreate(workflow, scopeId); return; }
    const matches = workflowTableGroups(data, grouping, "").filter(group => group.items.some(item => item.workflow.id === workflow.id));
    setQuery(""); setExpanded(previous => new Set([...previous, ...matches.flatMap(group => [group.id, workflowRowScope(group, workflow.id)])]));
    pendingFocus.current = `instance-url-${instances[0].id}`;
    manager.setNotice("Choose the browser window to open below.");
  };

  return <Box sx={{ display: "grid", gap: 1.5, m: { xs: 1, sm: 2 }, minWidth: 0,
    "& .MuiButton-root": { minHeight: 32, textTransform: "none" }, "& [hidden]": { display: "none" } }}>
    <Box aria-label="Workflow tools" sx={{ ...actions, gridTemplateColumns: "auto auto minmax(0,1fr)", alignItems: "center" }}>
      <Button variant={authoringOpen ? "text" : "outlined"} startIcon={<WorkflowActionIcon kind={authoringOpen ? "collapse" : "add"} />}
        aria-expanded={authoringOpen} aria-controls="workflow-authoring" onClick={() => setAuthoringOpen(value => !value)}>Create workflow</Button>
      <Button startIcon={<WorkflowActionIcon kind={helpOpen ? "collapse" : "expand"} />} aria-expanded={helpOpen} aria-controls="workflow-connection" onClick={() => setHelpOpen(value => !value)}>Connection &amp; help</Button>
    </Box>
    <Box id="workflow-connection" hidden={!helpOpen} sx={{ ...hidden, display: "grid", gap: 1, p: 1.5, bgcolor: "action.hover", borderRadius: 1 }}>
      <Box sx={actions}>
        <Button startIcon={<WorkflowActionIcon kind="refresh" />} disabled={manager.busy || !manager.ownerId} onClick={() => void manager.perform(async () => { await manager.refreshBrowser(); await manager.refreshWorkers(); })}>Refresh Chrome windows</Button>
        <Button startIcon={<WorkflowActionIcon kind="download" />} component="a" href="/strayer-companion.zip" download>Download companion</Button>
      </Box>
      <Typography variant="body2">Load the unpacked companion in Chrome Extensions. For non-Strayer pages, click its toolbar icon on the target tab, then refresh windows.</Typography>
      <Typography variant="caption">Start uses the saved course and sections. Feedback stays unposted. Pause and Stop apply at safe step boundaries; opening a window never starts grading.</Typography>
    </Box>
    <Box id="workflow-authoring" hidden={!authoringOpen} sx={{ ...hidden, display: "grid", gap: 1.5, p: { xs: 1.5, sm: 2 }, border: 1, borderColor: "divider", borderRadius: 1 }}>
      {children}
      {manager.ownerId && recipe && <WorkflowSaveControls key={draftVersion} recipe={recipe} sourceFile={sourceFile} sourceReference={sourceReference} initialUrl={initialUrl} draftBusy={draftBusy} manager={manager} />}
    </Box>
    {manager.ownerId && <WorkflowQuickStart key={manager.ownerId} manager={manager} instanceWindows={instanceWindows} onManageInstance={manageInstance} />}
    <Box component="section" aria-label="Saved recorded workflows" sx={{ display: "grid", gap: 1.5, minWidth: 0 }}>
      <Box component="header" sx={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 1, alignItems: "center" }}>
        <Typography component="h2" variant="h6">Saved workflows{data ? ` (${data.workflows.length})` : ""}</Typography>
        {manager.ownerId && <Button startIcon={<WorkflowActionIcon kind="refresh" />} disabled={manager.busy} onClick={() => void manager.perform(async () => { await manager.request(); })}>Refresh library</Button>}
      </Box>
      {!manager.ownerId ? <Alert severity="info">Sign in to save your library. Create workflow is available above.</Alert> : <>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0,1fr)", md: "minmax(12rem,1fr) auto" }, gap: 1, alignItems: "center" }}>
          <TextField size="small" label="Search workflows, institutions or instances" value={query} onChange={event => {
            const value = event.target.value; setQuery(value);
            if (value.trim()) setExpanded(previous => new Set([...previous, ...workflowTableGroups(data, grouping, value).flatMap(group => [group.id, ...group.items.map(item => workflowRowScope(group, item.workflow.id))])]));
          }} />
          <ToggleButtonGroup exclusive value={grouping} aria-label="Group saved workflows" size="small" sx={{ justifySelf: { xs: "start", md: "end" } }} onChange={(_, value: WorkflowGrouping | null) => {
            if (!value) return; setGrouping(value); setAssignmentId(""); setCreating(undefined); manager.closePreview();
            if (query.trim()) setExpanded(new Set(workflowTableGroups(data, value, query).flatMap(group => [group.id, ...group.items.map(item => workflowRowScope(group, item.workflow.id))])));
          }}><ToggleButton value="workflow">By workflow</ToggleButton><ToggleButton value="institution">By institution</ToggleButton></ToggleButtonGroup>
        </Box>
        <Box aria-live="polite" aria-atomic="true">{manager.error && <Alert severity="error">{manager.error}</Alert>}{manager.notice && <Alert severity="info">{manager.notice}</Alert>}</Box>
        {!data ? <Typography role="status">{manager.error ? "Library unavailable. Refresh to retry." : "Loading saved workflows..."}</Typography> : <TableContainer tabIndex={0} role="region" aria-label="Workflow management table" sx={{ border: 1, borderColor: "divider", borderRadius: 1 }}>
          <Table size="small" aria-label="Saved workflows with institution instances" sx={{
            "& th, & td": { verticalAlign: "top", overflowWrap: "anywhere", py: 1 },
            "@media(max-width:899px)": {
              "& thead": { position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)" },
              "& tr": { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 1, borderBottom: 1, borderColor: "divider", py: 1 },
              "& td, & th": { display: "block", border: 0, minWidth: 0, px: 1, py: 0.5 },
              "& tr > th:first-of-type, & tr > td:last-of-type, & td[colspan]": { gridColumn: "1 / -1" },
              "& td[data-label]::before": { content: "attr(data-label)", display: "block", fontSize: "0.75rem", fontWeight: 600, mb: 0.5 },
            },
          }}>
            <TableHead><TableRow><TableCell>Workflow / browser</TableCell><TableCell>Institution</TableCell><TableCell>Activity</TableCell><TableCell>Controls</TableCell></TableRow></TableHead>
            {groups.map(group => <Fragment key={group.id}>
              {group.kind === "institution" && <TableBody><TableRow sx={{ bgcolor: "action.selected" }}><TableCell colSpan={4}>
                <Button startIcon={<WorkflowActionIcon kind={expanded.has(group.id) ? "collapse" : "expand"} />} aria-expanded={expanded.has(group.id)} aria-controls={expanded.has(group.id) ? `institution-group-${group.id}` : undefined} onClick={() => setExpanded(previous => toggle(previous, group.id))}>
                  <InstitutionLabel institution={data.institutions.find(item => `institution:${item.id}` === group.id)} fallback={group.label} />
                </Button>
                <Typography component="span" variant="caption" sx={{ ml: 1 }}>{group.items.reduce((count, item) => count + item.instances.filter(instance => !instance.archivedQueueRun).length, 0)} browsers</Typography>
              </TableCell></TableRow></TableBody>}
              {(group.kind === "workflow" || expanded.has(group.id)) && group.items.map(({ workflow, instances }) => {
                const scopeId = workflowRowScope(group, workflow.id);
                return <Fragment key={scopeId}><TableBody id={group.kind === "institution" && group.items[0].workflow.id === workflow.id ? `institution-group-${group.id}` : undefined}>
                  <TableRow sx={{ bgcolor: "action.hover" }}>
                    <TableCell component="th" scope="row"><WorkflowName name={workflow.title} workflowId={workflow.id} manager={manager} />
                      <Button size="small" startIcon={<WorkflowActionIcon kind={expanded.has(scopeId) ? "collapse" : "expand"} />} id={`workflow-disclosure-${scopeId}`} aria-label={`${expanded.has(scopeId) ? "Hide" : "Show"} instances for ${workflow.title}`} aria-expanded={expanded.has(scopeId)} aria-controls={`workflow-instances-${scopeId}`} onClick={() => setExpanded(previous => toggle(previous, scopeId))}>{instances.filter(instance => !instance.archivedQueueRun).length} browsers</Button>
                    </TableCell>
                    <TableCell data-label="Institution">{workflow.assignmentInstitutionIds.map(id => data.institutions.find(item => item.id === id)?.label || "Unavailable institution").join(", ") || "Not assigned"}</TableCell>
                    <TableCell data-label="Activity"><Typography variant="body2">{workflow.recipe.queue ? `${workflow.recipe.queue.courseCode} · ${recordingSectionScope(workflow.recipe.queue.sections)}` : `${workflow.recipe.steps.length} reviewed steps`}</Typography></TableCell>
                    <TableCell><Box sx={actions}>
                      <Button startIcon={<WorkflowActionIcon kind="add" />} id={`workflow-add-${scopeId}`} disabled={manager.busy} onClick={() => beginCreate(workflow, scopeId)}>Add instance</Button>
                      <Button size="small" startIcon={<WorkflowActionIcon kind={settings.has(scopeId) ? "collapse" : "expand"} />} aria-label={`Settings for workflow ${workflow.title}`} aria-expanded={settings.has(scopeId)} aria-controls={`workflow-settings-${scopeId}`} onClick={() => setSettings(previous => toggle(previous, scopeId))}>Settings</Button>
                    </Box></TableCell>
                  </TableRow>
                  <TableRow hidden={!settings.has(scopeId)} sx={hidden}><TableCell colSpan={4}><Box id={`workflow-settings-${scopeId}`} sx={{ display: "grid", gap: 1.5, p: 1 }}>
                    <Box sx={actions}>
                      <Button startIcon={<WorkflowActionIcon kind="review" />} disabled={manager.busy || draftBusy} onClick={() => { setAuthoringOpen(true); onReview(workflow); }}>Review steps</Button>
                      <Button startIcon={<WorkflowActionIcon kind="institution" />} id={`workflow-assign-${scopeId}`} disabled={manager.busy} aria-expanded={assignmentId === scopeId} onClick={() => { reveal(scopeId); setAssignmentId(assignmentId === scopeId ? "" : scopeId); }}>Assign institutions</Button>
                      <Button startIcon={<WorkflowActionIcon kind="play" />} disabled={manager.busy || !workflow.sourceRecordingId} aria-expanded={manager.preview?.workflowId === workflow.id && previewScope === scopeId} aria-controls={manager.preview?.workflowId === workflow.id && previewScope === scopeId ? `workflow-original-${scopeId}` : undefined} onClick={() => manager.preview?.workflowId === workflow.id && previewScope === scopeId ? manager.closePreview() : void manager.perform(async () => { await manager.openOriginal(workflow); setPreviewScope(scopeId); })}>{manager.preview?.workflowId === workflow.id && previewScope === scopeId ? "Hide original recording" : "Original recording"}</Button>
                    </Box>
                    <Typography variant="caption">Version {workflow.version} · {workflow.sourceRecordingName || "Imported workflow"}</Typography>
                    <WorkflowUrl workflow={workflow} manager={manager} onOpen={() => openWorkflowWindow(workflow, scopeId)} />
                    <WorkflowQueueSettings workflow={workflow} manager={manager} />
                    {manager.preview?.workflowId === workflow.id && previewScope === scopeId && <Box id={`workflow-original-${scopeId}`} component="section" aria-label="Original recording" sx={{ display: "grid", gap: 1, maxWidth: "54rem" }}>
                      <Box component="video" src={manager.preview.url} controls preload="metadata" aria-label={manager.preview.title} sx={{ width: "100%", maxHeight: "55vh" }} />
                      <Button startIcon={<WorkflowActionIcon kind="download" />} disabled={manager.busy} onClick={() => void manager.perform(manager.downloadOriginal)}>Download original</Button>
                    </Box>}
                  </Box></TableCell></TableRow>
                </TableBody><TableBody id={`workflow-instances-${scopeId}`} hidden={!expanded.has(scopeId)} sx={{ ...hidden, "& > tr > th, & > tr > td[colspan]": { borderLeft: 3, borderLeftColor: "divider" } }}>
                  {assignmentId === scopeId && <TableRow><TableCell colSpan={4}><WorkflowAssignments key={`${scopeId}:${workflow.assignmentInstitutionIds.join(",")}`} workflow={workflow} manager={manager} onClose={() => { pendingFocus.current = `workflow-assign-${scopeId}`; setAssignmentId(""); }} /></TableCell></TableRow>}
                  {creating?.workflowId === workflow.id && creatingScope === scopeId && <TableRow><TableCell colSpan={4}><Box component="section" aria-label={`Add instance for ${workflow.title}`} sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr auto auto" }, p: 1 }}>
                    <TextField id={`instance-institution-${scopeId}`} select size="small" label="Institution for new instance" value={creating.institutionId} disabled={manager.busy} onChange={event => setCreating(previous => updateInstanceDraft(previous, creating.id, { institutionId: event.target.value }))}>
                      <MenuItem value="">Choose an assigned institution</MenuItem>{data.institutions.filter(item => workflow.assignmentInstitutionIds.includes(item.id)).map(item => <MenuItem key={item.id} value={item.id}>{item.label}</MenuItem>)}
                    </TextField>
                    <TextField id={`instance-name-${scopeId}`} size="small" label="Instance name (optional)" value={creating.name} disabled={manager.busy} onChange={event => setCreating(previous => updateInstanceDraft(previous, creating.id, { name: event.target.value }))} />
                    <Button startIcon={<WorkflowActionIcon kind="add" />} disabled={manager.busy || !creating.institutionId} onClick={() => void manager.perform(async () => {
                      await manager.request({ action: "createInstance", id: creating.id, workflowId: workflow.id, institutionId: creating.institutionId, name: creating.name.trim() || null, windowId: null });
                      if (manager.current()) {
                        if (grouping === "institution") setExpanded(previous => new Set(previous).add(`institution:${creating.institutionId}`).add(`institution:${creating.institutionId}:${workflow.id}`));
                        pendingFocus.current = `instance-row-${creating.id}`; setCreating(undefined);
                      }
                    })}>Create instance</Button>
                    <Button disabled={manager.busy} onClick={() => { pendingFocus.current = `workflow-add-${scopeId}`; setCreating(undefined); }}>Cancel</Button>
                  </Box></TableCell></TableRow>}
                  {instances.map(instance => <WorkflowInstanceRow key={instance.id} workflow={workflow} instance={instance} institution={data.institutions.find(item => item.id === instance.institutionId)} manager={manager} instanceWindows={instanceWindows}
                    manageRequest={managed.id === instance.id ? managed.request : 0} onAssign={() => { reveal(scopeId); setSettings(previous => new Set(previous).add(scopeId)); setAssignmentId(scopeId); }} onInstitutionChanged={institutionId => {
                      if (grouping === "institution") setExpanded(previous => new Set(previous).add(`institution:${institutionId}`).add(`institution:${institutionId}:${workflow.id}`));
                      pendingFocus.current = `instance-settings-${instance.id}`; setManaged(previous => ({ id: instance.id, request: previous.request + 1 }));
                    }} />)}
                  {!instances.length && !creating && <TableRow><TableCell colSpan={4}><Typography variant="body2" color="text.secondary">No browsers in this group. Add an instance to get started.</Typography></TableCell></TableRow>}
                </TableBody></Fragment>;
              })}
            </Fragment>)}
            {!groups.length && <TableBody><TableRow><TableCell colSpan={4}>{query ? "No workflows match this search." : "No saved workflows yet. Choose Create workflow above to begin."}</TableCell></TableRow></TableBody>}
          </Table>
        </TableContainer>}
      </>}
    </Box>
  </Box>;
}
