"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import WorkflowActionIcon from "./recording-workflows/WorkflowActionIcon";
import { parseRecordingRecipe, parseRecordingSectionInput, recordingSectionScope, type RecordingRecipe, type RecordingQueueConfig } from "@/lib/recording-workflow";

/** Explicit scope selection; no course or scope is inferred by the editor. */
export default function RecordingQueueSettings({ recipe, onChange, disabled, applyLabel = "Apply queue to workflow" }: {
  recipe: RecordingRecipe; onChange: (recipe: RecordingRecipe) => void; disabled: boolean; applyLabel?: string;
}) {
  const queue = recipe.queue;
  const [courseCode, setCourseCode] = useState(queue?.courseCode ?? "");
  const [sectionMode, setSectionMode] = useState(queue?.sections && queue.sections !== "all" ? "selected" : "all");
  const [sectionNumbers, setSectionNumbers] = useState(queue?.sections && queue.sections !== "all" ? queue.sections.join(", ") : "");
  const [weeks, setWeeks] = useState(queue?.weeks.join(", ") ?? "");
  const [assignment, setAssignment] = useState<RecordingQueueConfig["assignment"]>(queue?.assignment ?? "all-assignments");
  const [policy, setPolicy] = useState<RecordingQueueConfig["policy"]>(queue?.policy ?? "existing-and-new");
  const [error, setError] = useState("");
  const supported = recipe.steps.length === 2 && recipe.steps[0].kind === "rubricFromReport" && recipe.steps[1].kind === "generateFeedback";
  function apply() {
    try {
      if (weeks.trim() && !/^\d+(?:\s*,\s*\d+)*$/.test(weeks.trim())) throw new Error("Enter weeks as numbers separated by commas.");
      const sections = sectionMode === "all" ? "all" : parseRecordingSectionInput(sectionNumbers);
      onChange(parseRecordingRecipe({ ...recipe, queue: { source: "strayer-needs-grading", courseCode, sections,
        assignment, weeks: weeks.trim() ? weeks.split(",").map(Number) : [], policy } }));
      setError("");
    } catch (error) { setError(error instanceof Error ? error.message : "Review queue settings."); }
  }
  return <Box component="section" aria-label="Strayer queue settings" sx={{ display: "grid", gap: 1, p: 2, border: 1, borderColor: "divider", borderRadius: 1 }}>
    <Typography variant="subtitle2">Strayer Needs Grading queue</Typography>
    <Typography variant="body2">{queue ? `Configured: ${queue.courseCode}, ${recordingSectionScope(queue.sections)}, ${queue.assignment === "all-assignments" ? "all assignments" : "weekly extra-credit quizzes"}; ${queue.weeks.length ? `weeks ${queue.weeks.join(", ")}` : "all weeks"}; ${queue.policy === "existing-and-new" ? "existing and new submissions" : "one new submission"}.` : "Optional: configure a queue for this rubric and feedback workflow."}</Typography>
    <Typography variant="body2">All assignments use each assignment&apos;s own rubric and submitted work. Recognized weekly extra-credit quizzes use their course report when applicable. Missing or unsupported evidence pauses for your review.</Typography>
    <Typography variant="body2">Each eligible attempt ends with an unposted feedback draft. Queue changes apply on a new run; active runs with older settings pause automatically.</Typography>
    <Typography variant="body2">If the workflow has no saved URL, its dedicated window opens Strayer Needs Grading.</Typography>
    {!supported && <Typography variant="body2">Queue settings require the rubric assessment step followed by Generate feedback draft. Review the steps first.</Typography>}
    <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
      <TextField label="Course code" value={courseCode} disabled={disabled || !supported} placeholder="CIS376" onChange={e => setCourseCode(e.target.value)} />
      <TextField select label="Sections" value={sectionMode} disabled={disabled || !supported} onChange={e => setSectionMode(e.target.value)}>
        <MenuItem value="all">All sections</MenuItem>
        <MenuItem value="selected">Selected sections</MenuItem>
      </TextField>
      {sectionMode === "selected" && <TextField label="Section numbers" value={sectionNumbers} disabled={disabled || !supported} helperText="Enter section numbers separated by commas, such as 30, 33. Saved as 030, 033. Each must identify one current course section; ambiguous terms pause for review." onChange={e => setSectionNumbers(e.target.value)} />}
      <TextField select label="Assignment type" value={assignment} disabled={disabled || !supported} onChange={e => setAssignment(e.target.value as typeof assignment)}>
        <MenuItem value="all-assignments">All assignments</MenuItem>
        <MenuItem value="weekly-extra-credit-quiz">Weekly extra-credit quiz only</MenuItem>
      </TextField>
      <TextField label="Weeks (optional)" value={weeks} disabled={disabled || !supported} helperText="Leave empty for all weeks. Enter weeks 1–99 separated by commas to include only assignments with an identifiable Week n label." onChange={e => setWeeks(e.target.value)} />
      <TextField select label="Startup policy" value={policy} disabled={disabled || !supported} onChange={e => setPolicy(e.target.value as typeof policy)}>
        <MenuItem value="existing-and-new">Process existing and watch for new submissions</MenuItem>
        <MenuItem value="one-new">Wait for one new submission</MenuItem>
      </TextField>
    </Box>
    {error && <Typography role="alert" color="error" variant="body2">{error}</Typography>}
    <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: "repeat(auto-fit,minmax(10rem,max-content))" }}>
      <Button startIcon={<WorkflowActionIcon kind="save" />} disabled={disabled || !supported} onClick={apply}>{applyLabel}</Button>
      {queue && <Button startIcon={<WorkflowActionIcon kind="remove" />} disabled={disabled} onClick={() => { const { queue: removed, ...base } = recipe; void removed; onChange(base); }}>Remove queue configuration</Button>}
    </Box>
    <Typography variant="caption">Apply settings before saving to your account or exporting workflow JSON.</Typography>
  </Box>;
}
