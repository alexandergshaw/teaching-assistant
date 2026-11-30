import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import FormLabel from "@mui/material/FormLabel";
import { useState } from "react";
import Button from "@mui/material/Button";
import type { RepositoryEvidenceState } from "./chatRepositoryBatch";
import type { RepositorySessionStudent } from "./continuousRepositoryAdapter";
import { stagedItemId, studentKeyId } from "./chatRepositoryProposals";
import type { useChatRepositoryProposals } from "./useChatRepositoryProposals";
import { AppInput, AppSelect } from "@/app/components/ui/AppFormField";

export function ChatRepositoryMappings({ evidence, students, proposals }: {
  evidence: RepositoryEvidenceState; students: readonly RepositorySessionStudent[];
  proposals: ReturnType<typeof useChatRepositoryProposals>;
}) {
  const [choices, setChoices] = useState<Record<string, { studentId: string; ref: string; path: string }>>({});
  const [error, setError] = useState<string | null>(null);
  const accepted = evidence.lines.filter((line) => line.status === "accepted");
  if (!accepted.length) return null;
  const choiceFor = (line: typeof accepted[number]) => {
    const id = stagedItemId(line), confirmed = proposals.mappings.find((mapping) => mapping.stagedItemId === id);
    return choices[id] ?? { studentId: confirmed ? studentKeyId(confirmed.studentKey) : "", ref: confirmed?.scope.requestedRef ?? line.requested?.ref ?? "", path: confirmed?.scope.requestedPath ?? line.requested?.subpath ?? "" };
  };
  const confirm = () => {
    const selected = accepted.map((line) => ({ id: stagedItemId(line), ...choiceFor(line) }));
    setError(proposals.confirm(selected) ? null : "Select existing students and confirm the exact ref/path split. No evidence was fetched.");
  };
  return <Box component="section" aria-label="Confirm repository sources">
    <Typography component="p" variant="inherit">Choose each existing session student and source scope, then confirm the selected mappings together. Confirmation does not fetch or grade. Each fetch handles one student and at most three sources.</Typography>
    <Typography component="p" variant="inherit">Repository links use the current default branch. Commit links use the exact commit snapshot. Assignment-era submission timing is unknown.</Typography>
    <List component="ol" disablePadding sx={{ listStyle: "revert" }} style={{ maxHeight: "22rem", overflowY: "auto", overflowWrap: "anywhere" }}>
      {accepted.map((line) => {
        const id = stagedItemId(line);
        const choice = choiceFor(line);
        const update = (patch: Partial<typeof choice>) => setChoices((previous) => ({
          ...Object.fromEntries(Object.entries(previous).filter(([key]) => accepted.some((item) => stagedItemId(item) === key))),
          [id]: { ...choice, ...patch },
        }));
        const confirmed = proposals.mappings.find((mapping) => mapping.stagedItemId === id);
        return <ListItem disablePadding sx={{ display: "list-item" }} key={id}>
          <Typography component="p" variant="inherit"><Box component="code">{line.original}</Box> ({line.scope})</Typography>
          <FormLabel>Existing session student <AppSelect value={choice.studentId} onChange={(event) => {
            update({ studentId: event.target.value });
            if (!event.target.value) proposals.confirm([{ id, studentId: "" }]);
          }}>
            <option value="">Unresolved; no fetch</option>
            {students.map((student) => <option key={studentKeyId(student.key)} value={studentKeyId(student.key)}>
              {student.label} / source {student.key.sourceIndex + 1}: {student.sourceCue}
            </option>)}
          </AppSelect></FormLabel>
          {(line.scope === "tree" || line.scope === "blob") && <>
            <FormLabel>Confirmed full branch, tag or SHA <AppInput value={choice.ref} disabled={proposals.busy} onChange={(event) => update({ ref: event.target.value })} /></FormLabel>
            <FormLabel>Confirmed path within that ref <AppInput value={choice.path} disabled={proposals.busy} onChange={(event) => update({ path: event.target.value })} /></FormLabel>
            <Typography component="p" variant="inherit">The ref and path together must reproduce the original URL suffix, including slash-containing branches.</Typography>
          </>}
          {confirmed && <Typography component="p" variant="inherit">Confirmed for {students.find((student) => studentKeyId(student.key) === studentKeyId(confirmed.studentKey))?.label}; ref {confirmed.scope.requestedRef ?? "current default"}; path {confirmed.scope.requestedPath || "whole repository"}.</Typography>}
        </ListItem>;
      })}
    </List>
    <Button size="small" disabled={!students.length} onClick={confirm}>Confirm selected student and source mappings</Button>
    <Button size="small" disabled={proposals.busy || !proposals.nextBatch.length} onClick={() => void proposals.collectAll()}>Read next {proposals.nextBatch.length} confirmed students</Button>
    <Typography component="p" variant="inherit">Next read: {proposals.nextBatch.map((id) => students.find((student) => studentKeyId(student.key) === id)?.label).join(", ") || "none"}. {proposals.remainingAfterBatch} additional students remain after this batch.</Typography>
    <Typography component="p" variant="inherit">The batch reads one student at a time, with separate success or failure below. No grading starts.</Typography>
    {error && <Typography component="p" variant="inherit" role="alert">{error}</Typography>}
    {students.filter((student) => proposals.mappings.some((mapping) => studentKeyId(mapping.studentKey) === studentKeyId(student.key))).map((student) => {
      const id = studentKeyId(student.key);
      const collection = proposals.collections.get(id);
      const count = proposals.mappings.filter((mapping) => studentKeyId(mapping.studentKey) === id).length;
      return <Box key={id}>
        <Typography component="p" variant="inherit">{student.label}: {count} confirmed sources. Original submission: {student.sourceCue}</Typography>
        <Button size="small" disabled={proposals.busy || count > 3 || collection?.status === "collected" || proposals.exhausted.has(id)} onClick={() => void proposals.collect(id)}>Fetch confirmed evidence for {student.label}</Button>
        {(collection?.status === "collected" || collection?.status === "failed") && <Button size="small" disabled={proposals.busy} onClick={() => void proposals.collect(id, true)}>Start new evidence revision and fetch</Button>}
        {proposals.exhausted.has(id) && <Typography component="p" variant="inherit" role="status">{proposals.exhausted.get(id)}</Typography>}
        {collection?.status === "needs_collection" && <Typography component="p" variant="inherit" role="status">Sources changed. Read the newly confirmed sources; any previous evidence remains below until replacement succeeds.</Typography>}
        {collection?.status === "pending" && <Typography component="p" variant="inherit" role="status">Fetching confirmed immutable evidence.</Typography>}
        {collection?.status === "failed" && <Typography component="p" variant="inherit" role="alert">{collection.error}</Typography>}
        {collection?.response?.evidence.map(({ manifest }) => <Box key={manifest.originalUrl}>
          <Typography component="p" variant="inherit"><Box component="code">{manifest.originalUrl}</Box>: immutable commit <Box component="code">{manifest.commitSha}</Box>; {manifest.files.length} included files; {manifest.coverage.omitted.length} listed omissions.</Typography>
          <Typography component="p" variant="inherit">Collected at: <time dateTime={manifest.collectedAt}>{manifest.collectedAt}</time>.</Typography>
          <List component="ul" disablePadding sx={{ listStyle: "revert" }}>{manifest.files.map((file) => <ListItem disablePadding sx={{ display: "list-item" }} key={file.id}><Box component="code">{file.path}</Box>: {file.bytes} bytes; truncated: {String(file.truncated)}.</ListItem>)}</List>
          <Typography component="p" variant="inherit">Coverage: {manifest.coverage.complete ? "complete for confirmed scope" : "partial"}; tree truncated: {String(manifest.coverage.treeTruncated)}; unenumerated material: {String(manifest.coverage.unenumerated)}. Submission timing unknown.</Typography>
          <List component="ul" disablePadding sx={{ listStyle: "revert" }}>{manifest.coverage.omitted.map((omission, index) => <ListItem disablePadding sx={{ display: "list-item" }} key={index}>{omission.path}: {omission.reason}</ListItem>)}</List>
        </Box>)}
      </Box>;
    })}
    <Typography component="p" variant="inherit">Evidence collection preserves existing grades and edits. Open Repository grade proposal in the matching result row to propose, independently review and explicitly accept selected fields.</Typography>
  </Box>;
}
