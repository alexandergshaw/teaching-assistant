"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import WorkflowActionIcon from "./WorkflowActionIcon";
import InstitutionLabel from "./InstitutionLabel";
import MenuItem from "@mui/material/MenuItem";
import TableCell from "@mui/material/TableCell";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { ManagedInstance, ManagedInstitution, ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import { recordingSectionScope } from "@/lib/recording-workflow";
import { queueRecoveryCommand, queueRecoveryEvidence } from "@/lib/recorded-queue-recovery";
import { activeWorker, isStrayerQueueTab, callCompanion, backlogCompanionUpdateMessage, queueCompanionUpdateMessage, selectedAttemptScope, supportsOpenAttemptWatch, supportsQueueMonitor, type CompanionTab } from "./companion-client";
import { startInstanceWorker, type InstanceRunMode } from "./start-instance-worker";
import type { useWorkflowManager } from "./useWorkflowManager";
import type { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";
import InstanceWindowPreview from "./InstanceWindowPreview";
import WorkflowName from "./WorkflowName";
import { workerDisplayReason, workerDisplayState } from "./worker-display-state";

type Manager = ReturnType<typeof useWorkflowManager>;
const actions = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(4.5rem,1fr))", gap: 0.5 };

export default function WorkflowInstanceRow({ workflow, instance, institution, manager, instanceWindows, onAssign, onInstitutionChanged, manageRequest = 0 }: {
  workflow: ManagedWorkflow; instance: ManagedInstance; institution?: ManagedInstitution; manager: Manager;
  instanceWindows: ReturnType<typeof useWorkflowWindowPreviews>;
  manageRequest?: number; onAssign: () => void; onInstitutionChanged: (institutionId: string) => void;
}) {
  const [settingsChoice, setSettingsChoice] = useState({ open: false, handledRequest: 0 });
  const settingsOpen = settingsChoice.open || manageRequest > 0 && manageRequest !== settingsChoice.handledRequest;
  const settingsButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (manageRequest) settingsButton.current?.focus(); }, [manageRequest]);
  const [selected, setSelected] = useState<{ tab: CompanionTab; bindingToken: string; windowId: number }>();
  const [choice, setRunMode] = useState<InstanceRunMode>();
  const [recoveryId, setRecoveryId] = useState("");
  const worker = manager.workers.find(item => item.instanceId === instance.id);
  const recoverable = queueRecoveryEvidence(worker, manager.ownerId, workflow, instance);
  const active = activeWorker(worker);
  const terminal = !!worker && ["stopped", "completed", "blocked"].includes(worker.state);
  const resumable = !!worker && ["paused", "manual"].includes(worker.state);
  const otherSession = !!instance.bindingToken && !!manager.bindingToken && instance.bindingToken !== manager.bindingToken;
  const window = manager.windows.find(item => item.id === instance.windowId);
  const saved = workflow.recipe.queue;
  const savedMode = saved ? saved.policy === "existing-and-new" ? "queue-backlog" : "queue" : undefined;
  const runMode: InstanceRunMode = worker?.mode === "queue" && worker.queuePolicy === "existing-and-new" ? "queue-backlog"
    : worker?.mode ?? savedMode ?? choice ?? "once";
  const queueRun = runMode === "queue" || runMode === "queue-backlog";
  const mode = queueRun ? "queue" : runMode;
  const autoPrepare = queueRun && !worker && !!manager.backlogAvailable && !!workflow.url;
  const readyCompanion = !queueRun || (manager.queueAvailable && (runMode !== "queue-backlog" || manager.backlogAvailable) &&
    (!saved || manager.recordedQueueConfigurationAvailable) && (saved?.assignment !== "all-assignments" || manager.generalAssignmentAssessmentAvailable) &&
    (!saved || saved.sections === "all" || manager.selectedFacSectionsAvailable));
  const queueDescription = saved ? `The worker sets FAC Courses to ${saved.courseCode}, ${recordingSectionScope(saved.sections)}, and keeps checking ${saved.assignment === "all-assignments" ? "all assignments" : "weekly extra-credit quizzes"} (${saved.weeks.length ? "weeks " + saved.weeks.join(", ") : "all weeks"})`
    : "The worker sets FAC Courses to all CIS376 sections and keeps checking weekly extra-credit quizzes (all weeks)";
  const options = window?.tabs.filter(item => mode === "queue" ? isStrayerQueueTab(item) : item.origin === institution?.origin) ?? [];
  const chosenTab = selected?.bindingToken === manager.bindingToken && selected.windowId === instance.windowId
    ? options.find(tab => tab.id === selected.tab.id && tab.key === selected.tab.key) : undefined;
  const tab = chosenTab ?? (mode === "queue" && options.length === 1 ? options[0] : undefined);
  const assigned = workflow.assignmentInstitutionIds.includes(instance.institutionId);
  const scope = selectedAttemptScope(tab, worker);
  const blocked = otherSession ? "This instance belongs to another Chrome session. Add a new instance." : !institution ? "Institution unavailable." : !assigned ? "Institution assignment was removed." : !institution.origin
    ? "Set this institution's LMS URL before running." : !manager.bindingToken ? "Refresh Chrome windows to connect."
      : autoPrepare ? "Start opens the assigned window and selects the course sections in FAC." : !window ? "Choose an available Chrome window." : mode === "queue" && !tab ? "Open https://fac.strayer.edu/grading/needs-grading in a tab in the dedicated window for this instance, then refresh Chrome windows. The Canvas dashboard can stay open in another tab." : !options.length ? "No connected tab matches this institution's LMS origin. Open the page, bind it with the companion toolbar if needed, then refresh windows." : !tab ? "Choose the exact attempt tab in this window." : "Ready for an explicit run.";

  const run = () => manager.perform(async () => { await startInstanceWorker({ manager, workflow, instance, mode: runMode, tab, worker,
    openWindow: () => instanceWindows.action(instance.id, "workflowWindowOpen") }); });
  const control = (action: "workerPause" | "workerStop") => manager.perform(async () => {
    await callCompanion({ action, ownerId: manager.ownerId, instanceId: instance.id });
    if (manager.current()) await manager.refreshWorkers();
  });
  const changeWindow = (value: string) => manager.perform(async () => {
    await manager.refreshWorkers();
    const status = await callCompanion({ action: "workerStatus", ownerId: manager.ownerId, instanceId: instance.id });
    if (!Array.isArray(status.workers)) throw new Error("Refresh companion status before changing this instance.");
    if (status.workers.some(item => item.instanceId === instance.id)) throw new Error("This instance already has a run. Stop it and add a new instance to choose another window.");
    if (!manager.current()) return;
    await manager.request({ action: "updateInstance", workflowId: workflow.id, instanceId: instance.id,
      institutionId: instance.institutionId, expectedInstitutionRevision: instance.institutionRevision ?? 0,
      previousWindowId: instance.windowId, windowId: value ? Number(value) : null });
    setSelected(undefined);
  });


  const attention = worker && ["blocked", "paused", "manual"].includes(worker.state);
  const stateLabel = worker ? workerDisplayState(worker) : "Not started";
  const setupHint = otherSession ? "Different Chrome session" : !institution || !assigned ? "Institution needs attention" : !institution.origin ? "LMS URL needed" : !manager.bindingToken ? "Connect Chrome" : !readyCompanion ? "Update companion" : !autoPrepare && !window ? "Choose a window in Settings" : !autoPrepare && !tab ? "Choose a tab in Settings" : "Ready";
  if (instance.archivedQueueRun) return <TableRow>
    <TableCell component="th" scope="row">{instance.name} (previous run)</TableCell>
    <TableCell data-label="Institution"><InstitutionLabel institution={institution} /></TableCell>
    <TableCell data-label="Activity"><Typography variant="body2">{instance.archivedQueueRun.status}</Typography><Typography variant="caption">Window {instance.windowId} · {new Date(instance.archivedQueueRun.updatedAt).toLocaleString()}</Typography></TableCell>
    <TableCell>Read-only history</TableCell>
  </TableRow>;
  return <Fragment>
    <TableRow id={`instance-row-${instance.id}`} tabIndex={-1} sx={{ "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: -2 } }}>
      <TableCell component="th" scope="row" sx={{ minWidth: { md: 210 } }}>
        <WorkflowName name={instance.name} workflowId={workflow.id} instanceId={instance.id} manager={manager} />
        <InstanceWindowPreview instance={instance} workflow={workflow} windows={instanceWindows} disabled={manager.busy} compact />
      </TableCell>
      <TableCell data-label="Institution"><InstitutionLabel institution={institution} /></TableCell>
      <TableCell data-label="Activity" sx={{ minWidth: { md: 160 } }}>
        <Typography variant="body2" sx={{ fontWeight: 600, textTransform: "capitalize" }}>{stateLabel}</Typography>
        {worker?.queueCounts && <Typography variant="caption" component="p">{worker.queueCounts.pending} pending · {worker.queueCounts.drafted} drafted · {worker.queueCounts.skipped} skipped · {worker.queueCounts.needsReview} need review</Typography>}
        {attention ? <Typography variant="body2" color="text.secondary">{workerDisplayReason(worker)}</Typography> : !worker && <Typography variant="caption">{setupHint}</Typography>}
        {terminal && <Typography variant="caption" component="p">{recoverable ? "Recovery available in Settings." : "Add an instance to run again."}</Typography>}
      </TableCell>
      <TableCell><Box sx={{ display: "grid", gap: 0.5 }}><Box sx={actions}>
        {!active && !terminal && <Button variant="contained" size="small" startIcon={<WorkflowActionIcon kind={runMode !== "once" && !resumable ? "watch" : "play"} />} aria-label={`${resumable ? "Resume" : runMode === "once" ? "Run" : "Start"} ${instance.name}`} disabled={manager.busy || otherSession || !institution?.origin || !manager.bindingToken || (!tab && !autoPrepare) || !assigned || !readyCompanion} onClick={() => void run()}>{resumable ? "Resume" : runMode === "once" ? "Run" : "Start"}</Button>}
        {worker && ["running", "watching", "idle"].includes(worker.state) && <Button startIcon={<WorkflowActionIcon kind="pause" />} size="small" disabled={manager.busy} aria-label={`Pause ${instance.name}`} onClick={() => void control("workerPause")}>Pause</Button>}
        {worker && !terminal && <Button startIcon={<WorkflowActionIcon kind="stop" />} size="small" disabled={manager.busy} aria-label={`Stop ${instance.name}`} onClick={() => void control("workerStop")}>Stop</Button>}
        <Button ref={settingsButton} id={`instance-settings-${instance.id}`} size="small" startIcon={<WorkflowActionIcon kind={settingsOpen ? "collapse" : "expand"} />} aria-label={`Settings for ${instance.name}`} aria-expanded={settingsOpen} aria-controls={`instance-configuration-${instance.id}`} onClick={() => setSettingsChoice({ open: !settingsOpen, handledRequest: manageRequest })}>Settings</Button>
      </Box>
      {queueRun && saved?.assignment === "all-assignments" && !active && !terminal && <Typography variant="caption" color="text.secondary">Start shares submitted work and its rubric with Gemini. Feedback stays unposted.</Typography>}
      </Box></TableCell>
    </TableRow>
    <TableRow hidden={!settingsOpen} sx={{ "&[hidden]": { display: "none" } }}><TableCell colSpan={4}>
      <Box id={`instance-configuration-${instance.id}`} component="section" aria-label={`Browser settings for ${instance.name}`} sx={{ display: "grid", gap: 1.5, p: 1 }}>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(0,1fr) minmax(0,1fr)" }, gap: 2 }}>
          <Box sx={{ display: "grid", gap: 1, minWidth: "10rem" }}>
      <TextField id={`instance-institution-edit-${instance.id}`} select size="small" label={`Institution for ${instance.name}`} value={instance.institutionId}
        disabled={manager.busy || active || !!instance.bindingToken} onChange={event => {
          const institutionId = event.target.value;
          if (institutionId === instance.institutionId) return;
          void manager.perform(async () => {
            await manager.request({ action: "setInstanceInstitution", workflowId: workflow.id, instanceId: instance.id, institutionId,
              previousInstitutionId: instance.institutionId, expectedInstitutionRevision: instance.institutionRevision ?? 0,
              previousWindowId: instance.windowId, previousDedicatedWindowSession: instance.dedicatedWindowSession ?? null });
            if (!manager.current()) return;
            setSelected(undefined);
            manager.setNotice(instance.windowId === null ? "Instance institution updated." : "Instance institution updated. Its old Chrome window stays open but is detached; open a new window for this institution.");
            onInstitutionChanged(institutionId);
          });
        }}>
        {!manager.data?.institutions.some(item => item.id === instance.institutionId && workflow.assignmentInstitutionIds.includes(item.id)) && <MenuItem value={instance.institutionId}><InstitutionLabel institution={institution} /></MenuItem>}
        {manager.data?.institutions.filter(item => workflow.assignmentInstitutionIds.includes(item.id)).sort((a, b) => a.label.localeCompare(b.label, "en", { sensitivity: "base", numeric: true }) || a.id.localeCompare(b.id)).map(item => <MenuItem key={item.id} value={item.id}><InstitutionLabel institution={item} /></MenuItem>)}
      </TextField>
      <Button startIcon={<WorkflowActionIcon kind="institution" />} size="small" disabled={manager.busy} onClick={onAssign}>Assign another institution</Button>
      {instance.bindingToken && <Typography variant="caption">This instance has an execution binding. Create a new instance to use another institution.</Typography>}
    </Box>

          <Box sx={{ display: "grid", gap: 1 }}>
      <TextField select size="small" label={`Chrome window for ${instance.name}`} value={instance.windowId !== null ? String(instance.windowId) : ""}
        disabled={manager.busy || !!worker || !!instance.bindingToken || !!instance.dedicatedWindowSession || !manager.bindingToken} onChange={event => void changeWindow(event.target.value)}>
        <MenuItem value="">Choose a window</MenuItem>
        {!window && instance.windowId !== null && <MenuItem value={String(instance.windowId)}>Window {instance.windowId} (refresh Chrome windows for replay)</MenuItem>}
        {manager.windows.map(item => <MenuItem key={item.id} value={String(item.id)}>Window {item.id} ({item.tabs.length} connected tabs)</MenuItem>)}
      </TextField>
      {instance.dedicatedWindowSession && <Typography variant="caption">This instance uses its dedicated window. Refresh Chrome windows to see connected tabs.</Typography>}
      {instance.dedicatedWindowSession && !instance.bindingToken && <Box sx={{ display: "grid", gap: 0.5 }}>
        <Button startIcon={<WorkflowActionIcon kind="disconnect" />} size="small" disabled={manager.busy || active || resumable}
          aria-label={`Disconnect saved window for ${instance.name}`} onClick={() => void manager.perform(async () => {
            await manager.request({ action: "disconnectWorkflowWindow", workflowId: workflow.id, instanceId: instance.id,
              institutionId: instance.institutionId, expectedInstitutionRevision: instance.institutionRevision ?? 0,
              previousWindowId: instance.windowId, previousDedicatedWindowSession: instance.dedicatedWindowSession });
            if (!manager.current()) return;
            setSelected(undefined);
            manager.setNotice("Saved window disconnected. Its Chrome window stays open. Open this instance's URL to create a new dedicated window.");
          })}>Disconnect saved window</Button>
        <Typography variant="caption">Use after a browser restart or to replace an idle window. The old Chrome window stays open and detached.</Typography>
      </Box>}
      {queueRun && <Typography variant="body2">{queueDescription}. {runMode === "queue-backlog" ? "Grades existing submissions, then watches for new arrivals." : "Waits for one new submission."} Feedback stays in draft.</Typography>}
      {queueRun && saved?.assignment === "all-assignments" && <Typography variant="caption">Starting sends submitted text or document pages and the assignment’s rubric to Gemini for suggested ratings. The worker selects the ratings and clicks Generate Feedback in Canvas.</Typography>}
      {scope && <Typography variant="caption">Scope: {scope}</Typography>}
      {!autoPrepare && <TextField select size="small" label={`${mode === "queue" ? "Queue" : "Attempt"} tab for ${instance.name}`} value={tab ? String(tab.id) : ""}
        disabled={manager.busy || active || terminal || otherSession || !window || !options.length} onChange={event => {
          const chosen = options.find(item => String(item.id) === event.target.value);
          setSelected(chosen && window ? { tab: chosen, bindingToken: manager.bindingToken, windowId: window.id } : undefined);
        }}>
        <MenuItem value="">{mode === "queue" ? "Choose a connected queue" : "Choose a connected attempt"}</MenuItem>
        {options.map(item => <MenuItem key={item.id} value={String(item.id)}>{item.title} (tab {item.id})</MenuItem>)}
      </TextField>}
      {!worker && !saved && institution?.origin === "https://canvas.strayer.edu" && <TextField select size="small" label={`Run mode for ${instance.name}`} disabled={manager.busy} value={runMode}
        onChange={event => { const value = event.target.value; if (value === "once" || value === "watch" || value === "queue" || value === "queue-backlog") setRunMode(value); }}>
        <MenuItem value="once">Run selected attempt once</MenuItem>
        <MenuItem value="watch" disabled={!manager.watchAvailable || !supportsOpenAttemptWatch(workflow)}>Watch open attempts</MenuItem>
        <MenuItem value="queue-backlog" disabled={!manager.backlogAvailable || !workflow.url || !supportsQueueMonitor(workflow)}>Grade existing submissions, then watch</MenuItem>
        <MenuItem value="queue" disabled={!manager.queueAvailable || (!manager.backlogAvailable && !instance.dedicatedWindowSession) || !supportsQueueMonitor(workflow)}>Wait for one new submission</MenuItem>
      </TextField>}
      {!worker && institution?.origin === "https://canvas.strayer.edu" && !supportsOpenAttemptWatch(workflow) && <Typography variant="caption">Watching requires only a report-backed rubric step, optionally followed by feedback.</Typography>}
      {manager.bindingToken && !manager.queueAvailable && institution?.origin === "https://canvas.strayer.edu" && supportsQueueMonitor(workflow) && (!worker || (resumable && mode === "queue")) && <Typography variant="caption">{queueCompanionUpdateMessage}</Typography>}
    </Box>

        </Box>
        <Box sx={{ display: "grid", gap: 0.5 }}>
          <Typography variant="body2">{worker ? workerDisplayReason(worker) : blocked}</Typography>
          {worker?.reason && <Typography variant="caption">Reason: {worker.reason}</Typography>}
          {worker?.updatedAt && <Typography variant="caption">Status updated: {new Date(worker.updatedAt).toLocaleTimeString()}</Typography>}
          {queueRun && manager.bindingToken && manager.queueAvailable && !readyCompanion && <Typography variant="caption">{backlogCompanionUpdateMessage}</Typography>}
          {worker?.mode === "watch" && <Typography variant="caption">Watching open attempts only; no queue navigation.</Typography>}
        </Box>
        <Box sx={actions}>{recoverable && <Button startIcon={<WorkflowActionIcon kind="refresh" />} disabled={manager.busy} onClick={() => void manager.perform(async () => {
        const browser = await manager.refreshBrowser();
        if (!manager.current()) return;
        const status = await callCompanion({ action: "workerStatus", ownerId: manager.ownerId, instanceId: instance.id });
        if (!manager.current()) return;
        const successorId = recoveryId || crypto.randomUUID();
        setRecoveryId(successorId);
        const command = queueRecoveryCommand(status.workers?.length === 1 ? status.workers[0] : null,
          manager.ownerId, workflow, instance, recoverable, browser, successorId);
        await manager.request(command);
        if (manager.current()) manager.setNotice(`Recovered ${instance.name}. Its previous run is saved. Reload the updated companion, then open the window in the new instance row.`);
      })}>Recover queue instance</Button>}<Button startIcon={<WorkflowActionIcon kind="remove" />} disabled={manager.busy || active} onClick={() => void manager.perform(async () => {
        const reply = await callCompanion({ action: "workerStatus", ownerId: manager.ownerId, instanceId: instance.id });
        if (!Array.isArray(reply.workers)) throw new Error("Connect the companion and verify this instance is stopped before removing it.");
        if (reply.workers.some(item => item.instanceId === instance.id && (activeWorker(item) || ["paused", "manual"].includes(item.state)))) throw new Error("Stop this instance before removing it.");
        if (manager.current()) await manager.request({ action: "removeInstance", workflowId: workflow.id, instanceId: instance.id });
      })}>Remove</Button></Box>
      </Box>
    </TableCell></TableRow>
  </Fragment>;
}
