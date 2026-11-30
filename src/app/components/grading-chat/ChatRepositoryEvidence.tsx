import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import Box from "@mui/material/Box";
import { useState } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { stageRepositoryBatchResult, emptyRepositoryEvidence, type RepositoryEvidenceState } from "./chatRepositoryBatch";
import { recordRepositoryBatchResult } from "./chatRepositoryDiagnostic";
import AppDisclosure from "@/app/components/ui/AppDisclosure";

export function ChatRepositoryEvidence({ evidence, onChange }: {
  evidence: RepositoryEvidenceState;
  onChange: (next: RepositoryEvidenceState) => void;
}) {
  const [draft, setDraft] = useState("");
  const stage = () => {
    const startedAtMs = performance.now();
    const next = stageRepositoryBatchResult(draft, evidence);
    onChange(next.state);
    recordRepositoryBatchResult(next, {
      startedAtMs, settledAtMs: performance.now(), at: new Date().toISOString(),
    });
    if (!next.state.error) setDraft("");
  };
  return (
    <AppDisclosure summary={<>Repository evidence ({evidence.lines.filter((line) => line.status === "accepted").length} staged)</>}>

      <Typography component="p" variant="inherit">Paste up to 40 GitHub links, one per line. The optional prefix Additional link: is supported.</Typography>
      <TextField label="Repository links" multiline minRows={2} maxRows={6} fullWidth size="small"
        value={draft} onChange={(event) => setDraft(event.target.value)} />
      <Button size="small" disabled={!draft.trim()} onClick={stage}>Stage repository links</Button>
      <Button size="small" disabled={!evidence.lines.length && !evidence.error} onClick={() => onChange(emptyRepositoryEvidence())}>Clear repository evidence</Button>
      {evidence.error && <Typography component="p" variant="inherit" role="alert">{evidence.error}</Typography>}
      <Typography component="p" variant="inherit" role="status" aria-live="polite">
        {(["accepted", "duplicate", "rejected", "unresolved"] as const).map((status) => `${evidence.lines.filter((line) => line.status === status).length} ${status}`).join("; ")}
      </Typography>
      {evidence.lines.length > 0 && <>
        <Typography component="p" variant="inherit">Repository evidence staged locally. Confirm existing students and scopes below before fetching.</Typography>
        <List component="ol" disablePadding sx={{ listStyle: "revert" }} style={{ maxHeight: "14rem", overflowY: "auto", overflowWrap: "anywhere" }}>
          {evidence.lines.map((line, index) => <ListItem disablePadding sx={{ display: "list-item" }} key={index}>
            <Box component="code">{line.original}</Box> — {line.status}: {line.reason}
            <Button size="small" aria-label={`Remove repository input ${index + 1}`} onClick={() => onChange({ ...evidence, lines: evidence.lines.filter((_, i) => i !== index) })}>Remove</Button>
          </ListItem>)}
        </List>
      </>}
    </AppDisclosure>
  );
}
