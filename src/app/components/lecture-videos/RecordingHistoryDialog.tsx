"use client";

import { useState, type RefObject } from "react";
import { Box, Button, Checkbox, DialogActions, DialogContent, DialogTitle, FormControlLabel, TextField, Typography } from "@mui/material";
import type { RecordingHistoryFile, RecordingHistoryKind, RecordingHistoryRow } from "./recording-history-store";
import { ModalShell } from "../ui/ModalShell";
import { HISTORY_OUTPUTS } from "./recording-history-presentation";

export type HistoryEditor = { row: RecordingHistoryRow; file?: RecordingHistoryFile; mode: "rename" | "generate" | "regenerate" };

export default function RecordingHistoryDialog({ editor, onClose, onSubmit, restoreFocusRef, fallbackFocusRefs }: {
  editor: HistoryEditor;
  restoreFocusRef: RefObject<HTMLElement | null>;
  fallbackFocusRefs: readonly RefObject<HTMLElement | null>[];
  onClose: () => void;
  onSubmit: (value: { title: string; prompt: string; kinds: RecordingHistoryKind[] }) => Promise<void>;
}) {
  const [title, setTitle] = useState(editor.row.title);
  const [prompt, setPrompt] = useState("");
  const [kinds, setKinds] = useState<RecordingHistoryKind[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rename = editor.mode === "rename";
  const regenerate = editor.mode === "regenerate";
  const submit = async () => {
    if (busy || (rename && !title.trim()) || (!rename && !regenerate && !kinds.length)) return;
    setBusy(true);
    setError("");
    try { await onSubmit({ title: title.trim(), prompt, kinds: regenerate && editor.file ? [editor.file.kind] : kinds }); onClose(); }
    catch { setError("This action could not be completed. Your saved files are unchanged. Try again."); }
    finally { setBusy(false); }
  };
  const label = rename ? "Rename recording" : regenerate ? "Regenerate file" : "Generate multiple outputs";
  return <ModalShell label={label} onDismiss={() => { if (!busy) onClose(); }} restoreFocusRef={restoreFocusRef} fallbackFocusRefs={fallbackFocusRefs}
    contentStyle={{ width: "min(100%, 600px)", height: "auto", maxHeight: "90dvh", padding: 0, gap: 0, gridTemplateRows: "auto minmax(0, 1fr) auto" }}>
    <DialogTitle id="recording-history-editor-title">{rename ? "Rename recording" : regenerate ? "Regenerate file" : "Generate multiple outputs"}</DialogTitle>
    <DialogContent sx={{ display: "grid", gap: 2, pt: "var(--space-3) !important" }}>
      <Typography sx={{ overflowWrap: "anywhere" }}>{editor.row.title}</Typography>
      {rename ? <TextField autoFocus label="Recording name" slotProps={{ htmlInput: { maxLength: 500 } }} value={title} onChange={(event) => setTitle(event.target.value)} disabled={busy} fullWidth /> : <>
        {editor.file && <Box>
          <Typography sx={{ overflowWrap: "anywhere" }}>{editor.file.fileName} · Version {editor.file.version}</Typography>
          <Typography variant="body2">Source: {editor.row.originalName}</Typography>
          <Typography variant="body2">Uses your configured generation settings.</Typography>
          {editor.file.prompt && <Box sx={{ mt: 2 }}>
            <Typography variant="subtitle2">Previous instructions</Typography>
            <Typography sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{editor.file.prompt}</Typography>
            <Button onClick={() => setPrompt(editor.file?.prompt ?? "")} disabled={busy}>Reuse previous instructions</Button>
          </Box>}
        </Box>}
        {!regenerate && <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 10rem), 1fr))" }}>
          {HISTORY_OUTPUTS.map((output) => <FormControlLabel key={output.kind} label={output.label} control={<Checkbox checked={kinds.includes(output.kind)} disabled={busy} onChange={(_, checked) => setKinds((current) => checked ? [...current, output.kind] : current.filter((kind) => kind !== output.kind))} />} />)}
        </Box>}
        <TextField autoFocus={regenerate} label="Instructions for this version" slotProps={{ htmlInput: { maxLength: 2000 } }} helperText="Leave empty to use your generation settings." value={prompt} onChange={(event) => setPrompt(event.target.value)} multiline minRows={3} disabled={busy} fullWidth />
      </>}
      {error && <Typography role="alert" color="error">{error}</Typography>}
    </DialogContent>
    <DialogActions sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, max-content))", justifyContent: "end" }}>
      <Button disabled={busy} onClick={onClose}>Cancel</Button>
      <Button variant="contained" disabled={busy || (rename ? !title.trim() : !regenerate && !kinds.length)} onClick={() => void submit()}>{busy ? "Saving…" : rename ? "Save name" : regenerate ? "Regenerate" : "Generate selected"}</Button>
    </DialogActions>
  </ModalShell>;
}
