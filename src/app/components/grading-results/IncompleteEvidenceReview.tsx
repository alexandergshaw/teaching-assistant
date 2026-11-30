"use client";

import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import type { GradeResult } from "../../../lib/grade/types";
import { incompleteEvidenceReason } from "../../../lib/grade/evidence-review";

export function IncompleteEvidenceReview({ row, reviewed, onChange }: {
  row: GradeResult; reviewed: boolean; onChange: (value: boolean) => void;
}) {
  const reason = incompleteEvidenceReason(row);
  if (!reason) return null;
  return <Box><Box component="span">{reason}</Box><FormControlLabel control={<Checkbox checked={reviewed} onChange={(_, value) => onChange(value)} />} label="I reviewed this incomplete evidence" /></Box>;
}
