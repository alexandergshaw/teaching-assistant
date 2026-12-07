"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import TableCell from "@mui/material/TableCell";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { ManagedInstance, ManagedInstitution, ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import { activeWorker, callCompanion, instanceRunRequest, selectedAttemptScope, supportsOpenAttemptWatch, type CompanionTab } from "./companion-client";
import type { useWorkflowManager } from "./useWorkflowManager";

type Manager = ReturnType<typeof useWorkflowManager>;
const actions = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(4.5rem,1fr))", gap: 0.5 };

export default function WorkflowInstanceRow({ workflow, instance, institution, manager }: {
  workflow: ManagedWorkflow; instance: ManagedInstance; institution?: ManagedInstitution; manager: Manager;
}) {
  const [selected, setSelected] = useState<{ tab: CompanionTab; bindingToken: string; windowId: number }>();
  const [watch, setWatch] = useState(false);
  const worker = manager.workers.find(item => item.instanceId === instance.id);
  const active = activeWorker(worker);
  const terminal = !!worker && ["stopped", "completed", "blocked"].includes(worker.state);
  const resumable = !!worker && ["paused", "manual"].includes(worker.state);
  const otherSession = !!instance.bindingToken && !!manager.bindingToken && instance.bindingToken !== manager.bindingToken;
  const window = manager.windows.find(item => item.id === instance.windowId);
  const tab = selected?.bindingToken === manager.bindingToken && selected.windowId === instance.windowId
    ? window?.tabs.find(tab => tab.id === selected.tab.id && tab.key === selected.tab.key) : undefined;
  const options = window?.tabs.filter(item => item.origin === institution?.origin) ?? [];
  const assigned = workflow.assignmentInstitutionIds.includes(instance.institutionId);
  const scope = selectedAttemptScope(tab, worker);
  const blocked = otherSession ? "This instance belongs to another Chrome session. Add a new instance." : !institution ? "Institution unavailable." : !assigned ? "Institution assignment was removed." : !institution.origin
    ? "Set this institution's LMS URL before running." : !manager.bindingToken ? "Refresh Chrome windows to connect."
      : !window ? "Choose an available Chrome window." : !options.length ? "No connected tab matches this institution's LMS origin. Open the page, bind it with the companion toolbar if needed, then refresh windows." : !tab ? "Choose the exact attempt tab in this window." : "Ready for an explicit run.";

  const run = () => manager.perform(async () => {
    const latest = await manager.request();
    const freshInstance = latest.instances.find(item => item.id === instance.id);
    const freshWorkflow = latest.workflows.find(item => item.id === workflow.id);
    const freshInstitution = latest.institutions.find(item => item.id === instance.institutionId);
    if (!freshInstance || !freshWorkflow || freshInstance.windowId !== instance.windowId || freshWorkflow.version !== workflow.version) {
      throw new Error("The saved instance or workflow changed. Review the refreshed row before running.");
    }
    const fresh = await manager.refreshBrowser();
    if (!manager.current()) return;
    if (fresh.bindingToken !== manager.bindingToken) throw new Error("The Chrome session changed. Select the window and attempt again.");
    const command = instanceRunRequest(manager.ownerId, freshWorkflow, freshInstance, freshInstitution, fresh.windows, tab, fresh.bindingToken);
    const mode = worker?.mode || (watch ? "watch" : "once");
    if (mode === "watch" && freshInstitution?.origin !== "https://canvas.strayer.edu") throw new Error("Watching open attempts currently requires a verified Strayer institution.");
    if (mode === "watch" && (!fresh.watchAvailable || !supportsOpenAttemptWatch(freshWorkflow))) throw new Error("Watching requires an updated companion and a Strayer rubric workflow with optional feedback only.");
    await manager.request({ action: "bindInstance", workflowId: workflow.id, instanceId: instance.id, windowId: freshInstance.windowId, bindingToken: fresh.bindingToken });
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
      previousWindowId: instance.windowId, windowId: value ? Number(value) : null });
    setSelected(undefined);
  });

  return <TableRow>
    <TableCell sx={{ pl: 4 }}><Typography variant="body2">{instance.name}</Typography></TableCell>
    <TableCell data-label="Institution">{institution?.label || "Institution unavailable"}</TableCell>
    <TableCell data-label="Chrome window and attempt" sx={{ minWidth: 230 }}><Box sx={{ display: "grid", gap: 1 }}>
      <TextField select size="small" label={`Chrome window for ${instance.name}`} value={window ? String(window.id) : ""}
        disabled={manager.busy || !!worker || !!instance.bindingToken || !manager.bindingToken} onChange={event => void changeWindow(event.target.value)}>
        <MenuItem value="">Choose a window</MenuItem>
        {manager.windows.map(item => <MenuItem key={item.id} value={String(item.id)}>Window {item.id} ({item.tabs.length} connected tabs)</MenuItem>)}
      </TextField>
      {scope && <Typography variant="caption">Scope: {scope}</Typography>}
      <TextField select size="small" label={`Attempt tab for ${instance.name}`} value={tab ? String(tab.id) : ""}
        disabled={manager.busy || active || terminal || otherSession || !window || !options.length} onChange={event => {
          const chosen = options.find(item => String(item.id) === event.target.value);
          setSelected(chosen && window ? { tab: chosen, bindingToken: manager.bindingToken, windowId: window.id } : undefined);
        }}>
        <MenuItem value="">Choose a connected attempt</MenuItem>
        {options.map(item => <MenuItem key={item.id} value={String(item.id)}>{item.title} (tab {item.id})</MenuItem>)}
      </TextField>
      {!worker && institution?.origin === "https://canvas.strayer.edu" && <FormControlLabel label="Watch open attempts in this course and assignment" control={<Checkbox checked={watch} disabled={manager.busy || !manager.watchAvailable || !supportsOpenAttemptWatch(workflow)} onChange={(_, checked) => setWatch(checked)} />} />}
      {!worker && institution?.origin === "https://canvas.strayer.edu" && !supportsOpenAttemptWatch(workflow) && <Typography variant="caption">Watching requires only a report-backed rubric step, optionally followed by feedback.</Typography>}
    </Box></TableCell>
    <TableCell data-label="Status" sx={{ minWidth: 190 }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{worker?.state || "Not connected"}</Typography>
      <Typography variant="body2">{worker?.status || worker?.reason || blocked}</Typography>
      {worker?.mode === "watch" && <Typography variant="caption" component="p">Watching open attempts only; no queue navigation.</Typography>}
      {worker?.updatedAt && <Typography variant="caption" component="p">Status updated: {new Date(worker.updatedAt).toLocaleTimeString()}</Typography>}
      {terminal && <Typography variant="caption" component="p">Add a new instance to run again.</Typography>}
      {worker && !active && !terminal && <Typography variant="caption" component="p">{blocked}</Typography>}
    </TableCell>
    <TableCell><Box sx={actions}>
      <Button disabled={manager.busy || active || terminal || otherSession || !tab || !assigned} onClick={() => void run()}>{worker?.state === "manual" ? "Resume after manual review" : resumable ? "Resume" : watch ? "Start watching" : "Run"}</Button>
      <Button disabled={manager.busy || !worker || !["running", "watching", "idle"].includes(worker.state)} onClick={() => void control("workerPause")}>Pause</Button>
      <Button disabled={manager.busy || !worker || ["stopped", "completed", "blocked"].includes(worker.state)} onClick={() => void control("workerStop")}>Stop</Button>
      <Button disabled={manager.busy || active} onClick={() => void manager.perform(async () => {
        const reply = await callCompanion({ action: "workerStatus", ownerId: manager.ownerId, instanceId: instance.id });
        if (!Array.isArray(reply.workers)) throw new Error("Connect the companion and verify this instance is stopped before removing it.");
        if (reply.workers.some(item => item.instanceId === instance.id && (activeWorker(item) || ["paused", "manual"].includes(item.state)))) throw new Error("Stop this instance before removing it.");
        if (manager.current()) await manager.request({ action: "removeInstance", workflowId: workflow.id, instanceId: instance.id });
      })}>Remove</Button>
    </Box></TableCell>
  </TableRow>;
}
