import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { useId, useRef, useState } from "react";
import { reviewRepoGradePreparationPolicy, type PolicyReviewResult } from "./repoGradesProfileClient";
import styles from "./repo-grades-dashboard.module.css";

const STATUS_TEXT = {
  "not-configured": "This folder has no active generated rubric preparation policy to update.",
  current: "The pinned policy already matches the deployed settings.",
  updated: "Rubric preparation policy updated for future work in this folder.",
  conflict: "The profile or policy changed. Review the update again.",
  busy: "Grading or rubric preparation is in progress for this folder. Review the update again when it finishes.",
  "course-kind-required": "Set the course kind before reviewing the policy.",
  "grader-changed": "The saved grader differs from the deployed grader. Reload and save the folder profile first.",
  "generator-unavailable": "The deployed rubric generator is unavailable.",
  "invalid-scope": "Reload the folder profile and try again.",
  "storage-unavailable": "Policy storage is unavailable. Review the policy again to check the current pin.",
  "request-failed": "The request could not be confirmed. Review the policy again to check the current pin.",
};

export default function RepoGradePreparationPolicySettings({ courseId, folder }: { courseId: string; folder: string }) {
  const headingId = useId();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<PolicyReviewResult | null>(null);
  const inFlight = useRef(false);
  const preview = result?.status === "preview" ? result : null;

  async function request(expectedPreview?: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    const next = await reviewRepoGradePreparationPolicy(courseId, folder, expectedPreview);
    setResult(next);
    setPending(false);
    inFlight.current = false;
  }

  return <Box component="section" className={styles.dashboard} aria-labelledby={headingId}>
    <Typography component="h4" variant="subtitle1" id={headingId}>Rubric preparation policy for <Box component="code">{folder}</Box></Typography>
    <Typography component="p" variant="inherit">The policy pins how automatic grading generates rubrics. Updates apply to future work in this folder.</Typography>
    <Button type="button" disabled={pending} onClick={() => void request()}>Review policy update</Button>
    <Typography component="p" variant="inherit" role="status">{pending ? "Checking policy." : result && result.status !== "preview" ? STATUS_TEXT[result.status] : ""}</Typography>
    {preview && <Box>
      <Typography component="p" variant="inherit">Review the current pin and the deployed replacement before applying.</Typography>
      <Box component="dl">
        <Box component="dt">Current policy</Box>
        <Box component="dd">{policyLabel(preview.current)}</Box>
        <Box component="dt">Replacement policy</Box>
        <Box component="dd">{policyLabel(preview.replacement)}</Box>
      </Box>
      <Button type="button" disabled={pending} onClick={() => void request(preview.preview)}>Apply policy update</Button>
    </Box>}
  </Box>;
}

function policyLabel({ courseKind, version }: { courseKind: "coding" | "applied"; version: string }) {
  const [parser, generation, basis] = version.split(":");
  return <>
    {courseKind === "coding" ? "Programming" : "Applied"} · <Box component="code">{parser}</Box>
    {generation && <> · Generation <Box component="code" title={generation}>{generation.slice(0, 12)}</Box></>}
    {basis && <> · Course settings <Box component="code" title={basis}>{basis.slice(0, 12)}</Box></>}
  </>;
}
