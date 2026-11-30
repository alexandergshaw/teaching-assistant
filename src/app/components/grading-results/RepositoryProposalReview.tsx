import Typography from "@mui/material/Typography";
import { FormLabel } from "@mui/material";
import Box from "@mui/material/Box";
import { List, ListItem } from "@mui/material";
import { useState } from "react";
import Button from "@mui/material/Button";
import type { GradeRow, RowEdit, FeedbackField } from "./gradingResultsHelpers";
import type { RepositoryWorkflowAdapter } from "../grading-chat/chatRepositoryWorkflow";
import { repositoryEditSignature, type RepositoryFieldSelection } from "./repositoryProposalEdits";
import { Table as MuiTable, Box as MuiTableBox, TableHead as MuiTableHead, TableRow as MuiTableRow, TableCell as MuiTableCell, TableBody as MuiTableBody } from "@mui/material";
import AppDisclosure from "@/app/components/ui/AppDisclosure";
import { AppCheckbox } from "@/app/components/ui/AppFormField";

export function RepositoryProposalReview({ row, edit, adapter, onAccepted }: {
  row: GradeRow; edit: RowEdit; adapter: RepositoryWorkflowAdapter;
  onAccepted: (edit: RowEdit, scoreChanged: boolean) => void;
}) {
  const [selection, setSelection] = useState<RepositoryFieldSelection>({});
  const [ack, setAck] = useState({ signature: "", value: false });
  const [error, setError] = useState<string | null>(null);
  const source = adapter.sourceFor(row.student), state = adapter.stateFor(row.student);
  if (!source && !state) return null;
  const proposal = state?.proposal, conflict = !!state && repositoryEditSignature(edit) !== state.comparisonSignature;
  const acknowledge = !!source && ack.signature === source.signature && ack.value;
  const choose = (name: string, checked: boolean) => setSelection((previous) => ({ ...previous,
    criteria: checked ? [...(previous.criteria ?? []), name] : previous.criteria?.filter((item) => item !== name) }));
  const accept = () => {
    if (!state || !window.confirm("Apply only the selected repository proposal fields to this student's current row?")) return;
    const result = adapter.accept(row.student, edit, state.comparisonSignature, selection);
    if (!result.ok) setError(result.error);
    else { onAccepted(result.edit, result.scoreChanged); setError(null); setSelection({}); }
  };
  return <AppDisclosure summary={<>Repository grade proposal</>}>

    <Typography component="p" variant="inherit">Proposal and independent review verify the pinned sources again. Code is not executed and grades are not posted.</Typography>
    {source?.error && <Typography component="p" variant="inherit" role="alert">{source.error}</Typography>}
    {source?.partial && <FormLabel><AppCheckbox type="checkbox" checked={acknowledge} onChange={(event) => setAck({ signature: source.signature, value: event.target.checked })} />I acknowledge partial coverage for this evidence revision. Missing evidence is not an automatic deduction.</FormLabel>}
    <Button size="small" disabled={adapter.busy || !source || (source.partial && !acknowledge) || (!!state && !state.stale && (state.status === "proposed" || state.status === "reviewed" || state.status === "accepted")) || (!!state && !state.stale && state.proposeAttempts >= 2)} onClick={() => void adapter.propose(row.student, edit, acknowledge)}>Propose targeted update</Button>
    {state && <>
      <Typography component="p" variant="inherit" role="status">Proposal state: {state.status}. Proposal attempts: {state.proposeAttempts}/2; independent review attempts: {state.reviewAttempts}/2.</Typography>
      {(state.error || error) && <Typography component="p" variant="inherit" role="alert">{error ?? state.error}</Typography>}
      {state.proposeAttempts >= 2 && <Typography component="p" variant="inherit">Refresh the confirmed evidence to begin a new proposal revision.</Typography>}
      {conflict && <Typography component="p" variant="inherit" role="alert">Instructor edits changed since this comparison. They remain unchanged. Refresh the comparison before review or acceptance.</Typography>}
      <Button size="small" disabled={adapter.busy || state.stale || state.status === "accepted"} onClick={() => { adapter.compare(row.student, edit); setSelection({}); setError(null); }}>Refresh comparison with current edits</Button>
      {proposal && <>
        <MuiTable sx={{ borderCollapse: "separate", borderSpacing: "2px", width: "auto", font: "inherit" }}><MuiTableBox component="caption">Original machine, current instructor and proposed values</MuiTableBox>
          <MuiTableHead><MuiTableRow><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Apply</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Field</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Original machine</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Current instructor</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Proposed</MuiTableCell></MuiTableRow></MuiTableHead>
          <MuiTableBody>
            {proposal.proposed.rubricAreas.map((area) => <MuiTableRow key={area.area}>
              <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td"><AppCheckbox aria-label={`Apply ${area.area}`} type="checkbox" checked={selection.criteria?.includes(area.area) ?? false} onChange={(event) => choose(area.area, event.target.checked)} /></MuiTableCell>
              <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">{area.area}</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{proposal.prior.rubricAreas.find((item) => item.area === area.area)?.score}</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{edit.areas[area.area]?.score ?? row.rubricAreas.find((item) => item.area === area.area)?.score}</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{area.score}<Typography component="p" variant="inherit">{area.comment || "Missing rationale"}</Typography></MuiTableCell>
            </MuiTableRow>)}
            <MuiTableRow><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td"><AppCheckbox aria-label="Apply proposed total" type="checkbox" checked={!!selection.total} onChange={(event) => setSelection((previous) => ({ ...previous, total: event.target.checked }))} /></MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Total</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{proposal.prior.totalScore}</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{edit.total}</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{proposal.proposed.totalScore}</MuiTableCell></MuiTableRow>
            {(["strengths", "improvements", "resubmitNotice"] as FeedbackField[]).map((field) => <MuiTableRow key={field}><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td"><AppCheckbox aria-label={`Apply ${field}`} type="checkbox" checked={selection.feedback?.includes(field) ?? false} onChange={(event) => setSelection((previous) => ({ ...previous, feedback: event.target.checked ? [...(previous.feedback ?? []), field] : previous.feedback?.filter((item) => item !== field) }))} /></MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">{field}</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{proposal.prior[field]}</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{edit[field]}</MuiTableCell><MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{proposal.proposed[field]}</MuiTableCell></MuiTableRow>)}
          </MuiTableBody>
        </MuiTable>
        <Button size="small" disabled={adapter.busy || !state.entryDigest || conflict || state.stale || state.reviewAttempts >= 2 || state.review?.status === "completed" || state.status === "accepted"} onClick={() => void adapter.review(row.student, edit)}>Run independent review</Button>
        {state.review && <Box><Typography component="p" variant="inherit">Independent review: {state.review.status}. A completed review does not accept changes.</Typography><List component="ul" disablePadding sx={{ listStyle: "revert" }}>{state.review.findings.map((finding, index) => <ListItem disablePadding sx={{ display: "list-item" }} key={index}>{finding.category}: {finding.explanation} ({finding.evidenceFileIds.join(", ")})</ListItem>)}</List></Box>}
        <Button size="small" disabled={adapter.busy || !state.entryDigest || conflict || state.stale || state.review?.status !== "completed" || state.status === "accepted" || (!selection.total && !selection.criteria?.length && !selection.feedback?.length)} onClick={accept}>Confirm selected fields</Button>
      </>}
      <Button size="small" disabled={adapter.busy} onClick={() => adapter.dismiss(row.student)}>Dismiss proposal details</Button>
    </>}
  </AppDisclosure>;
}
