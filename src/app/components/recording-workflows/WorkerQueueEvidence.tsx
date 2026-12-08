import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import type { WorkerSnapshot } from "./companion-client";
import { workerQueueEvidence } from "./worker-queue-evidence";

export default function WorkerQueueEvidence({ worker, workflow, ownerId }: { worker?: WorkerSnapshot; workflow: ManagedWorkflow; ownerId: string }) {
  const evidence = workerQueueEvidence(worker, workflow, ownerId);
  if (!evidence) return null;
  return <Box component="section" aria-label="Verified queue evidence" sx={{ display: "grid", gap: 0.5, minWidth: 0, mt: 1 }}>
    <Typography component="h4" variant="subtitle2">Queue evidence</Typography>
    {evidence.sections.length > 0 ? <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>Last verified FAC sections: {evidence.sections.join(", ")}</Typography>
      : <Typography variant="caption">Native FAC section verification is not available yet.</Typography>}
    {evidence.reasons.length > 0 && <Box component="ul" aria-label="Draft and review summary" sx={{ display: "grid", gap: 0.25, m: 0, pl: 2.5 }}>
      {evidence.reasons.map(reason => <Typography component="li" variant="body2" key={reason.code}>{reason.count} — {reason.label}</Typography>)}
    </Box>}
    {evidence.authorization && <Typography variant="caption">Last account check: {evidence.authorization}.</Typography>}
  </Box>;
}
