import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import FormLabel from "@mui/material/FormLabel";
import Button from "@mui/material/Button";
import type { useChatFileRoles } from "./useChatFileRoles";
import type { ChatFileRole } from "./chatFileRoles";
import { AppSelect, AppTextarea } from "@/app/components/ui/AppFormField";
const roles: readonly [ChatFileRole, string][] = [["unassigned", "Unassigned"], ["instructions", "Assignment instructions"], ["rubric", "Rubric"], ["combined", "Assignment and rubric"], ["submission", "Student submission / class ZIP"], ["exclude", "Exclude"]];
export function ChatFileRolePreview({ intake }: { intake: ReturnType<typeof useChatFileRoles> }) {
  if (!intake.pending) return intake.error ? <Typography component="p" variant="inherit" role="alert">{intake.error}</Typography> : null;
  const submissions = intake.rows.some((row) => row.role === "submission" && row.file);
  return <Box component="section" aria-label="Review file roles" aria-busy={intake.busy}>
    <Typography component="h3" variant="h6">Review file roles before grading</Typography>
    <Typography component="p" variant="inherit">Every file starts unassigned. Setup files stay out of student grading. No upload, extraction or grading starts until you confirm.</Typography>
    {intake.locked && <Typography component="p" variant="inherit">Current session setup will be reused. Start a New session to use different instructions or a rubric.</Typography>}
    <List component="ol" disablePadding sx={{ listStyle: "revert" }}>{intake.rows.map((row) => <ListItem disablePadding sx={{ display: "list-item" }} key={row.id}>
      <Typography component="p" variant="inherit">{row.name} ({row.size} bytes): {row.status}</Typography>
      <FormLabel>Role for file {row.id}: {row.name} <AppSelect value={row.role} aria-describedby={row.error ? `file-role-error-${row.id}` : undefined} disabled={!row.file || (intake.busy && intake.phase !== "reading")} onChange={(event) => void intake.assign(row.id, event.target.value as ChatFileRole)}>
        {roles.map(([role, text]) => <option key={role} value={role} disabled={intake.locked && (role === "instructions" || role === "rubric" || role === "combined")}>{text}</option>)}
      </AppSelect></FormLabel>
      {row.error && <Typography component="p" variant="inherit" id={`file-role-error-${row.id}`} role="alert">{row.error}</Typography>}
    </ListItem>)}</List>
    {(["instructions", "rubric"] as const).map((field) => {
      const source = intake.resolved.sources[field];
      return <Box key={field}><Typography component="p" variant="inherit">{field === "instructions" ? "Assignment instructions" : "Rubric"} source: {source?.text !== undefined && intake.resolved.effective[field] === source.text ? source.name : "current draft / session"}</Typography>
        {source?.text !== undefined && <FormLabel>Use for {field} <AppSelect value={intake.choices[field]} disabled={intake.busy} onChange={(event) => intake.choose(field, event.target.value as "draft" | "file")}>
          <option value="draft">Keep current draft when present</option><option value="file">Replace with complete file text</option>
        </AppSelect></FormLabel>}
        <FormLabel>Resulting {field}<AppTextarea readOnly value={intake.resolved.effective[field]} rows={3} /></FormLabel>
      </Box>;
    })}
    {intake.resolved.generationNotice && <Typography component="p" variant="inherit">A blank rubric asks the existing grading service to generate one after confirmation.</Typography>}
    {intake.resolved.errors.map((message, index) => <Typography component="p" variant="inherit" role="alert" key={index}>{message}</Typography>)}
    {intake.error && <Typography component="p" variant="inherit" role="alert">{intake.error}</Typography>}
    <Typography component="p" variant="inherit" role="status" aria-live="polite">File intake: {intake.phase}. Accepted or partial files will not be sent again on retry.</Typography>
    <Button size="small" disabled={intake.busy || intake.resolved.errors.length > 0 || !submissions} onClick={() => void intake.confirm()}>Confirm roles and grade</Button>
    <Button size="small" disabled={intake.busy || intake.resolved.errors.length > 0 || submissions || intake.locked} onClick={() => void intake.confirm(true)}>Use setup</Button>
    <Button size="small" onClick={intake.cancel}>Cancel file preview</Button>
  </Box>;
}
