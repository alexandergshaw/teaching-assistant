"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import WorkflowActionIcon from "./WorkflowActionIcon";
import { WorkflowNameEditor } from "./workflow-name-editor";
import type { useWorkflowManager } from "./useWorkflowManager";

type Props = { name: string; workflowId: string; instanceId?: string; manager: ReturnType<typeof useWorkflowManager> };
export default function WorkflowName({ name, workflowId, instanceId, manager }: Props) {
  const { current, request, perform } = manager;
  const controller = useMemo(() => new WorkflowNameEditor({ workflowId, ...(instanceId ? { instanceId } : {}) }, { current, request, perform }),
    [workflowId, instanceId, current, request, perform]);
  return <WorkflowNameControl name={name} worker={!!instanceId} controller={controller} busy={manager.busy} />;
}

export function WorkflowNameControl({ name, worker, controller, busy }: { name: string; worker: boolean; controller: WorkflowNameEditor; busy: boolean }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!busy && state.focus) {
      if (state.focus === "input") input.current?.focus(); else trigger.current?.focus();
      controller.focused();
    }
  }, [busy, state.focus, controller]);
  const kind = worker ? "worker" : "workflow";
  return <Box sx={{ display: "grid", gap: 0.5, minWidth: 0, "& .MuiButton-root": { minWidth: 0, minHeight: 28, px: 0.75, py: 0.25, fontSize: "0.75rem", textTransform: "none" }, "& .MuiButton-startIcon": { mr: 0.5, ml: 0 } }}>
    {state.editing ? <Box component="form" noValidate aria-label={`Rename ${kind}`} onSubmit={event => { event.preventDefault(); void controller.save(); }}
      onKeyDown={event => {
        if (event.key === "Escape" && !busy && !state.saving) { event.preventDefault(); controller.cancel(); }
      }}
      sx={{ display: "grid", gap: 0.5 }}>
      <TextField inputRef={input} autoFocus size="small" label={worker ? "Worker name" : "Workflow name"} value={state.value}
        disabled={busy || state.saving} error={!!state.error} helperText={state.error || "Enter to save. Escape to cancel."}
        slotProps={{ htmlInput: { maxLength: 120 } }} onChange={event => controller.change(event.target.value)}
        onKeyDown={event => {
          if (!busy && !state.saving && !event.nativeEvent.isComposing && event.key === "Enter") {
            event.preventDefault(); void controller.key(event.key);
          }
        }} />
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,6rem),1fr))", gap: 0.5 }}>
        <Button startIcon={<WorkflowActionIcon kind="save" />} size="small" type="submit" disabled={busy || state.saving}>Save name</Button>
        <Button startIcon={<WorkflowActionIcon kind="clear" />} size="small" type="button" disabled={busy || state.saving} onClick={() => controller.cancel()}>Cancel rename</Button>
      </Box>
      {state.error && <Typography variant="caption" role="alert" color="error">Your edit is kept. If the saved name changed elsewhere, refresh the library, then cancel and reopen Rename.</Typography>}
    </Box> : <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", alignItems: "center", gap: 0.5 }}>
      <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: "anywhere", lineHeight: 1.4 }}>{name}</Typography>
      <Button ref={trigger} startIcon={<WorkflowActionIcon kind="edit" />} size="small" sx={{ color: "text.primary" }} disabled={busy} aria-label={`Rename ${kind} ${name}`}
        onClick={() => controller.begin(name)}>Rename</Button>
    </Box>}
  </Box>;
}
