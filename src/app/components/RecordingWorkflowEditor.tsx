"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { RecordingRecipe } from "@/lib/recording-workflow";
import RecordingQueueSettings from "./RecordingQueueSettings";

const kinds = {
  verify: "Verify page or text",
  expand: "Expand section",
  tab: "Open page tab",
  manual: "Pause for manual action",
  rubricFromReport: "Fill rubric from report",
  generateFeedback: "Generate feedback draft",
} satisfies Record<RecordingRecipe["steps"][number]["kind"], string>;

export default function RecordingWorkflowEditor({ recipe, onChange, disabled }: {
  recipe: RecordingRecipe; onChange: (recipe: RecordingRecipe) => void; disabled: boolean;
}) {
  function update(index: number, values: Partial<RecordingRecipe["steps"][number]>) {
    onChange({ ...recipe, steps: recipe.steps.map((step, i) => i === index ? { ...step, ...values } : step) });
  }
  function move(index: number, delta: number) {
    const steps = [...recipe.steps];
    const time = steps[index].timeSec;
    const otherTime = steps[index + delta].timeSec;
    [steps[index], steps[index + delta]] = [{ ...steps[index + delta], timeSec: time }, { ...steps[index], timeSec: otherTime }];
    onChange({ ...recipe, steps });
  }
  return <Box sx={{ display: "grid", gap: 2 }}>
    <TextField label="Workflow title" value={recipe.title} disabled={disabled} onChange={e => onChange({ ...recipe, title: e.target.value })} />
    <RecordingQueueSettings key={JSON.stringify(recipe)} recipe={recipe} onChange={onChange} disabled={disabled} />
    <Typography variant="body2">Review every step before replay. Moving steps keeps the recording time slots in order; update the times if needed. Manual steps pause for you. Verify targets and feedback against the current page.</Typography>
    <Box component="ol" sx={{ display: "grid", gap: 2, pl: 3, m: 0 }}>
      {recipe.steps.map((step, index) => <Box component="li" key={index}>
        <Box sx={{ display: "grid", gap: 1, p: 2, border: 1, borderColor: "divider", borderRadius: 1 }}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 9rem" }, gap: 1 }}>
            <TextField select label={`Step ${index + 1} action`} value={step.kind} disabled={disabled} onChange={e => update(index, { kind: e.target.value as typeof step.kind })}>
              {Object.entries(kinds).map(([value, label]) => <MenuItem key={value} value={value}>{value === "rubricFromReport" && recipe.queue?.assignment === "all-assignments" ? "Assess assignment rubric and submitted work" : label}</MenuItem>)}
            </TextField>
            <TextField label="Recording time (s)" type="number" value={step.timeSec} disabled={disabled} slotProps={{ htmlInput: { min: 0, step: 0.1 } }} onChange={e => update(index, { timeSec: Number(e.target.value) || 0 })} />
          </Box>
          <TextField label={`Step ${index + 1} target or instructions`} multiline minRows={2} value={step.target} disabled={disabled} onChange={e => update(index, { target: e.target.value })} />
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(7rem,1fr))", gap: 1 }}>
            <Button disabled={disabled || index === 0} aria-label={`Move step ${index + 1} up`} onClick={() => move(index, -1)}>Move up</Button>
            <Button disabled={disabled || index === recipe.steps.length - 1} aria-label={`Move step ${index + 1} down`} onClick={() => move(index, 1)}>Move down</Button>
            <Button disabled={disabled} aria-label={`Remove step ${index + 1}`} onClick={() => onChange({ ...recipe, steps: recipe.steps.filter((_, i) => i !== index) })}>Remove</Button>
          </Box>
        </Box>
      </Box>)}
    </Box>
    <Button disabled={disabled || recipe.steps.length >= 40} onClick={() => onChange({ ...recipe, steps: [...recipe.steps, { kind: "manual", target: "", timeSec: recipe.steps.at(-1)?.timeSec ?? 0 }] })}>Add manual step</Button>
  </Box>;
}
