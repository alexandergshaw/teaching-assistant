"use client";

import { useState } from "react";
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
import { queueRecoveryCommand, queueRecoveryEvidence } from "@/lib/recorded-queue-recovery";
import { activeWorker, isStrayerQueueTab, callCompanion, instanceRunRequest, queueCompanionUpdateMessage, selectedAttemptScope, supportsOpenAttemptWatch, supportsQueueMonitor, type CompanionTab } from "./companion-client";
import type { useWorkflowManager } from "./useWorkflowManager";
import type { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";
import InstanceWindowPreview from "./InstanceWindowPreview";

type Manager = ReturnType<typeof useWorkflowManager>;
const actions = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(4.5rem,1fr))", gap: 0.5 };

export default function WorkflowInstanceRow({ workflow, instance, institution, manager, instanceWindows, onAssign, onInstitutionChanged }: {
  workflow: ManagedWorkflow; instance: ManagedInstance; institution?: ManagedInstitution; manager: Manager;
  instanceWindows: ReturnType<typeof useWorkflowWindowPreviews>;
  onAssign: () => void; onInstitutionChanged: (institutionId: string) => void;
}) {
  const [selected, setSelected] = useState<{ tab: CompanionTab; bindingToken: string; windowId: number }>();
  const [runMode, setRunMode] = useState<"once" | "watch" | "queue">("once");
  const [recoveryId, setRecoveryId] = useState("");
  const worker = manager.workers.find(item => item.instanceId === instance.id);
  const recoverable = queueRecoveryEvidence(worker, manager.ownerId, workflow, instance);
  const active = activeWorker(worker);
  const terminal = !!worker && ["stopped", "completed", "blocked"].includes(worker.state);
  const resumable = !!worker && ["paused", "manual"].includes(worker.state);
  const otherSession = !!instance.bindingToken && !!manager.bindingToken && instance.bindingToken !== manager.bindingToken;
  const window = manager.windows.find(item => item.id === instance.windowId);
  const mode = worker?.mode || runMode;
  const options = window?.tabs.filter(item => mode === "queue" ? isStrayerQueueTab(item) : item.origin === institution?.origin) ?? [];
  const chosenTab = selected?.bindingToken === manager.bindingToken && selected.windowId === instance.windowId
    ? options.find(tab => tab.id === selected.tab.id && tab.key === selected.tab.key) : undefined;
  const tab = chosenTab ?? (mode === "queue" && options.length === 1 ? options[0] : undefined);
  const assigned = workflow.assignmentInstitutionIds.includes(instance.institutionId);
  const scope = selectedAttemptScope(tab, worker);
  const blocked = otherSession ? "This instance belongs to another Chrome session. Add a new instance." : !institution ? "Institution unavailable." : !assigned ? "Institution assignment was removed." : !institution.origin
    ? "Set this institution's LMS URL before running." : !manager.bindingToken ? "Refresh Chrome windows to connect."
      : !window ? "Choose an available Chrome window." : mode === "queue" && !tab ? "Open https://fac.strayer.edu/grading/needs-grading in a tab in the dedicated window for this instance, then refresh Chrome windows. The Canvas dashboard can stay open in another tab." : !options.length ? "No connected tab matches this institution's LMS origin. Open the page, bind it with the companion toolbar if needed, then refresh windows." : !tab ? "Choose the exact attempt tab in this window." : "Ready for an explicit run.";

  const run = () => manager.perform(async () => {
    const latest = await manager.request();
    const freshInstance = latest.instances.find(item => item.id === instance.id);
    const freshWorkflow = latest.workflows.find(item => item.id === workflow.id);
    const freshInstitution = latest.institutions.find(item => item.id === instance.institutionId);
    if (!freshInstance || !freshWorkflow || freshInstance.windowId !== instance.windowId || freshWorkflow.version !== workflow.version ||
      freshInstance.institutionId !== instance.institutionId || (freshInstance.institutionRevision ?? 0) !== (instance.institutionRevision ?? 0)) {
      throw new Error("The saved instance or workflow changed. Review the refreshed row before running.");
    }
    const fresh = await manager.refreshBrowser();
    if (!manager.current()) return;
    if (fresh.bindingToken !== manager.bindingToken) throw new Error("The Chrome session changed. Select the window and attempt again.");
    const command = instanceRunRequest(manager.ownerId, freshWorkflow, freshInstance, freshInstitution, fresh.windows, tab, fresh.bindingToken, mode);
    if (mode !== "once" && freshInstitution?.origin !== "https://canvas.strayer.edu") throw new Error("Watching open attempts currently requires a verified Strayer institution.");
    if (mode === "watch" && (!fresh.watchAvailable || !supportsOpenAttemptWatch(freshWorkflow))) throw new Error("Watching requires an updated companion and a Strayer rubric workflow with optional feedback only.");
    if (mode === "queue" && !fresh.queueAvailable) throw new Error(queueCompanionUpdateMessage);
    await manager.request({ action: "bindInstance", workflowId: workflow.id, instanceId: instance.id, institutionId: freshInstance.institutionId,
      expectedInstitutionRevision: freshInstance.institutionRevision ?? 0, windowId: freshInstance.windowId, bindingToken: fresh.bindingToken });
    if (!manager.current()) return;
    const reply = await callCompanion({ ...command, mode });
    if (!manager.current()) return;
    if (!reply.worker || reply.worker.ownerId !== manager.ownerId || reply.worker.instanceId !== instance.id) throw new Error("The companion returned no verified instance outcome. Refresh status before retrying.");
    await manager.refreshWorkers();
  });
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

  if (instance.archivedQueueRun) return <TableRow>
    <TableCell component="th" scope="row" sx={{ pl: 4 }}>{instance.name} (previous run)</TableCell>
    <TableCell data-label="Institution"><InstitutionLabel institution={institution} /></TableCell>
    <TableCell data-label="Chrome window and attempt">Window {instance.windowId} · queue tab {instance.archivedQueueRun.tabId}</TableCell>
    <TableCell data-label="Status"><Typography variant="body2">{instance.archivedQueueRun.status}</Typography>
      <Typography variant="caption">Blocked {new Date(instance.archivedQueueRun.updatedAt).toLocaleString()}</Typography></TableCell>
    <TableCell data-label="Actions">Read-only history</TableCell>
  </TableRow>;
  return <TableRow>
    <TableCell sx={{ pl: 4 }}><Typography variant="body2">{instance.name}</Typography><Typography variant="caption">{workflow.title}</Typography></TableCell>
    <TableCell data-label="Institution"><Box sx={{ display: "grid", gap: 1, minWidth: "10rem" }}>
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
    </Box></TableCell>
    <TableCell data-label="Chrome window and attempt" sx={{ minWidth: 230 }}><Box sx={{ display: "grid", gap: 1 }}>
      <InstanceWindowPreview instance={instance} workflow={workflow} windows={instanceWindows} disabled={manager.busy} />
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
      {mode === "queue" && <Typography variant="caption">The worker sets FAC Courses to all CIS376 sections and keeps checking for new extra-credit quiz submissions. It stops after one eligible draft.</Typography>}
      {scope && <Typography variant="caption">Scope: {scope}</Typography>}
      <TextField select size="small" label={`${mode === "queue" ? "Queue" : "Attempt"} tab for ${instance.name}`} value={tab ? String(tab.id) : ""}
        disabled={manager.busy || active || terminal || otherSession || !window || !options.length} onChange={event => {
          const chosen = options.find(item => String(item.id) === event.target.value);
          setSelected(chosen && window ? { tab: chosen, bindingToken: manager.bindingToken, windowId: window.id } : undefined);
        }}>
        <MenuItem value="">{mode === "queue" ? "Choose a connected queue" : "Choose a connected attempt"}</MenuItem>
        {options.map(item => <MenuItem key={item.id} value={String(item.id)}>{item.title} (tab {item.id})</MenuItem>)}
      </TextField>
      {!worker && institution?.origin === "https://canvas.strayer.edu" && <TextField select size="small" label={`Run mode for ${instance.name}`} disabled={manager.busy} value={runMode}
        onChange={event => { const value = event.target.value; if (value === "once" || value === "watch" || value === "queue") setRunMode(value); }}>
        <MenuItem value="once">Run selected attempt once</MenuItem>
        <MenuItem value="watch" disabled={!manager.watchAvailable || !supportsOpenAttemptWatch(workflow)}>Watch open attempts</MenuItem>
        <MenuItem value="queue" disabled={!manager.queueAvailable || !instance.dedicatedWindowSession || !supportsQueueMonitor(workflow)}>Wait for one new submission</MenuItem>
      </TextField>}
      {!worker && institution?.origin === "https://canvas.strayer.edu" && !supportsOpenAttemptWatch(workflow) && <Typography variant="caption">Watching requires only a report-backed rubric step, optionally followed by feedback.</Typography>}
      {manager.bindingToken && !manager.queueAvailable && institution?.origin === "https://canvas.strayer.edu" && supportsQueueMonitor(workflow) && (!worker || (resumable && mode === "queue")) && <Typography variant="caption">{queueCompanionUpdateMessage}</Typography>}
    </Box></TableCell>
    <TableCell data-label="Status" sx={{ minWidth: 190 }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{worker?.state || "Not connected"}</Typography>
      <Typography variant="body2">{worker?.status || worker?.reason || blocked}</Typography>
      {worker?.mode === "queue" && <Typography variant="caption" component="p">The worker sets FAC Courses to all CIS376 sections and keeps checking for new extra-credit quizzes. Stops after one eligible draft.</Typography>}
      {worker?.mode === "watch" && <Typography variant="caption" component="p">Watching open attempts only; no queue navigation.</Typography>}
      {worker?.updatedAt && <Typography variant="caption" component="p">Status updated: {new Date(worker.updatedAt).toLocaleTimeString()}</Typography>}
      {terminal && <Typography variant="caption" component="p">{recoverable ? "Recover this instance before reloading the companion to retain the blocked run." : "Add a new instance to run again."}</Typography>}
      {worker && !active && !terminal && <Typography variant="caption" component="p">{blocked}</Typography>}
    </TableCell>
    <TableCell><Box sx={actions}>
      {recoverable && <Button startIcon={<WorkflowActionIcon kind="refresh" />} disabled={manager.busy} onClick={() => void manager.perform(async () => {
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
      })}>Recover queue instance</Button>}
      <Button startIcon={<WorkflowActionIcon kind={runMode !== "once" && !resumable ? "watch" : "play"} />} disabled={manager.busy || active || terminal || otherSession || !tab || !assigned} onClick={() => void run()}>{worker?.state === "manual" ? "Resume after manual review" : resumable ? "Resume" : runMode === "queue" ? "Start queue monitor" : runMode === "watch" ? "Start watching" : "Run"}</Button>
      <Button startIcon={<WorkflowActionIcon kind="pause" />} disabled={manager.busy || !worker || !["running", "watching", "idle"].includes(worker.state)} onClick={() => void control("workerPause")}>Pause</Button>
      <Button startIcon={<WorkflowActionIcon kind="stop" />} disabled={manager.busy || !worker || ["stopped", "completed", "blocked"].includes(worker.state)} onClick={() => void control("workerStop")}>Stop</Button>
      <Button startIcon={<WorkflowActionIcon kind="remove" />} disabled={manager.busy || active} onClick={() => void manager.perform(async () => {
        const reply = await callCompanion({ action: "workerStatus", ownerId: manager.ownerId, instanceId: instance.id });
        if (!Array.isArray(reply.workers)) throw new Error("Connect the companion and verify this instance is stopped before removing it.");
        if (reply.workers.some(item => item.instanceId === instance.id && (activeWorker(item) || ["paused", "manual"].includes(item.state)))) throw new Error("Stop this instance before removing it.");
        if (manager.current()) await manager.request({ action: "removeInstance", workflowId: workflow.id, instanceId: instance.id });
      })}>Remove</Button>
    </Box></TableCell>
  </TableRow>;
}
