"use client";

import { useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Typography from "@mui/material/Typography";
import { recordingSectionScope } from "@/lib/recording-workflow";
import WorkflowActionIcon from "./WorkflowActionIcon";
import WorkflowName from "./WorkflowName";
import { QuickStartWorkers, quickStartTargets, type QuickStartOutcome } from "./quick-start-workers";
import type { useWorkflowManager } from "./useWorkflowManager";
import type { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";

export default function WorkflowQuickStart({ manager, instanceWindows }: {
  manager: ReturnType<typeof useWorkflowManager>; instanceWindows: ReturnType<typeof useWorkflowWindowPreviews>;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [outcomes, setOutcomes] = useState<Record<string, QuickStartOutcome>>({});
  const [starting, setStarting] = useState(false);
  const controller = useRef(new QuickStartWorkers());
  const targets = quickStartTargets(manager);
  const unavailable = (id: string) => targets.find(item => item.instance.id === id)?.unavailable ||
    (outcomes[id]?.state === "started" ? outcomes[id].reason : "");
  const selectedIds = selected.filter(id => targets.some(item => item.instance.id === id) && !unavailable(id));
  const start = (ids: string[]) => {
    if (starting || manager.busy || !ids.length) return;
    void manager.perform(async () => {
      setStarting(true);
      try {
        await controller.current.start(ids, targets, manager, instanceWindows,
          (id, outcome) => setOutcomes(previous => ({ ...previous, [id]: outcome })));
      } finally { if (manager.current()) setStarting(false); }
    });
  };
  if (!targets.length) return null;
  return <Box component="section" aria-label="Quick start workflows" sx={{ display: "grid", gap: 1, border: 1, borderColor: "divider", borderRadius: 1, p: 1.5, m: 2 }}>
    <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", alignItems: "center", gap: 1 }}>
      <Typography component="h3" variant="subtitle1">Quick start</Typography>
      <Button startIcon={<WorkflowActionIcon kind="play" />} disabled={manager.busy || starting || !selectedIds.length}
        onClick={() => start(selectedIds)}>Start selected ({selectedIds.length})</Button>
    </Box>
    <Typography variant="caption">Start one instance, or select exactly which instances to start together. Each runs independently in its own window. Feedback stays unposted.</Typography>
    {targets.some(item => item.workflow.recipe.queue?.assignment === "all-assignments") && <Typography variant="caption">Starting sends submission text or document pages and the assignment’s rubric to Teaching Assistant’s Gemini integration for suggested ratings. Generate Feedback prepares an unposted draft.</Typography>}
    {targets.map(({ instance, workflow, institution, unavailable: reason }) => {
      const saved = workflow.recipe.queue;
      const disabled = manager.busy || starting || !!unavailable(instance.id);
      const status = outcomes[instance.id];
      return <Box key={instance.id} sx={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr) auto", alignItems: "center", gap: 1 }}>
        <Checkbox checked={selected.includes(instance.id)} disabled={disabled}
          slotProps={{ input: { "aria-label": `Select ${instance.name} to start` } }} onChange={event => {
            const checked = event.target.checked;
            setSelected(previous => checked ? [...new Set([...previous, instance.id])] : previous.filter(id => id !== instance.id));
          }} />
        <Box sx={{ display: "grid", minWidth: 0 }}>
          <WorkflowName name={instance.name} workflowId={workflow.id} instanceId={instance.id} manager={manager} />
          <Typography variant="caption">{institution}</Typography>
          <Typography variant="caption">{workflow.title} · {saved ? `${saved.courseCode} · ${recordingSectionScope(saved.sections)} · ${saved.assignment === "all-assignments" ? "all assignments" : "weekly extra-credit quizzes"} · ${saved.weeks.length ? `weeks ${saved.weeks.join(", ")}` : "all weeks"} · ${saved.policy === "one-new" ? "one new submission" : "existing submissions, then watch"}` : "CIS376 · all sections · weekly extra-credit quizzes · existing submissions, then watch"}</Typography>
          <Typography variant="caption" role="status">{status?.state === "started" ? reason || status.reason : status?.reason || reason || "Ready to start"}</Typography>
        </Box>
        <Button aria-label={`Start ${instance.name}`} startIcon={<WorkflowActionIcon kind="play" />} disabled={disabled}
          onClick={() => start([instance.id])}>Start {instance.name}</Button>
      </Box>;
    })}
  </Box>;
}
