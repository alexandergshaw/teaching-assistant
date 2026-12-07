"use client";

import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import WorkflowActionIcon from "./WorkflowActionIcon";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { normalizeWorkflowUrl, type ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import type { useWorkflowManager } from "./useWorkflowManager";

export default function WorkflowUrl({ workflow, manager, onOpen }: {
  workflow: ManagedWorkflow; manager: ReturnType<typeof useWorkflowManager>;
  onOpen?: () => void;
}) {
  const [editing, setEditing] = useState<{ value: string; previous: string | null }>();
  const [error, setError] = useState("");
  const editButton = useRef<HTMLButtonElement | null>(null);
  const restoreFocus = useRef(false);
  let savedUrl: string | null = null;
  try { savedUrl = normalizeWorkflowUrl(workflow.url); } catch { /* Invalid historical values are never rendered as links. */ }
  useEffect(() => {
    if (!editing && !manager.busy && restoreFocus.current) {
      editButton.current?.focus(); restoreFocus.current = false;
    }
  }, [editing, manager.busy]);
  const close = () => { restoreFocus.current = true; setEditing(undefined); setError(""); };
  const save = (value: string) => manager.perform(async () => {
    if (!editing) return;
    try {
      const url = normalizeWorkflowUrl(value);
      await manager.request({ action: "setWorkflowUrl", workflowId: workflow.id, previousUrl: editing.previous, url });
      if (manager.current()) { close(); manager.setNotice(url ? "Workflow URL saved." : "Workflow URL cleared."); }
    } catch (error) {
      if (manager.current()) setError(error instanceof Error ? error.message : "The workflow URL could not be saved.");
    }
  });

  return <Box sx={{ display: "grid", gap: 0.5, mt: 1, minWidth: 0 }}>
    {savedUrl && <Button startIcon={<WorkflowActionIcon kind="open" />} disabled={manager.busy || !onOpen} onClick={onOpen}
      aria-label={`Open or choose an instance window for ${workflow.title}: ${savedUrl}`}
      sx={{ justifyContent: "start", textAlign: "left", textTransform: "none", textDecoration: "underline", overflowWrap: "anywhere" }}>{savedUrl}</Button>}
    {editing ? <Box component="form" noValidate onSubmit={event => { event.preventDefault(); void save(editing.value); }}
      sx={{ display: "grid", gap: 1 }}>
      <TextField autoFocus size="small" type="url" label={`Workflow URL for ${workflow.title}`} value={editing.value}
        disabled={manager.busy} error={!!error} helperText={error || "Use an http:// or https:// address. Leave empty to remove the link."}
        slotProps={{ htmlInput: { maxLength: 4096, inputMode: "url" } }}
        onChange={event => { setEditing({ ...editing, value: event.target.value }); setError(""); }}
        onKeyDown={event => { if (event.key === "Escape" && !manager.busy) { event.preventDefault(); close(); } }} />
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(6rem,max-content))", gap: 0.5 }}>
        <Button startIcon={<WorkflowActionIcon kind="save" />} type="submit" size="small" disabled={manager.busy}>Save URL</Button>
        <Button startIcon={<WorkflowActionIcon kind="remove" />} type="button" size="small" disabled={manager.busy || !editing.previous} onClick={() => void save("")}>Clear URL</Button>
        <Button startIcon={<WorkflowActionIcon kind="clear" />} type="button" size="small" disabled={manager.busy} onClick={close}>Cancel</Button>
      </Box>
      {error && <Typography role="alert" variant="caption" color="error">Your edit is kept. If the saved URL changed elsewhere, refresh the library, then cancel and reopen this editor before retrying.</Typography>}
    </Box> : <Button startIcon={<WorkflowActionIcon kind="edit" />} ref={editButton} size="small" disabled={manager.busy} sx={{ justifySelf: "start" }}
      onClick={() => { setError(""); setEditing({ value: savedUrl || "", previous: savedUrl }); }}>{savedUrl ? "Edit URL" : "Add URL"}</Button>}
  </Box>;
}
