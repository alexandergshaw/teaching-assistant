import Box from "@mui/material/Box";
import { Link } from "@mui/material";
import styles from "../../page.module.css";
import { describeUnresolvedNameLabel } from "./unresolvedNameLabel";

// Extracted from GradingResults.tsx's student cell (line-budget, F-SIZE-a). Holds
// the name, the ungraded-state label, the opt-in unresolved-name flag, and the
// SpeedGrader link. The Post / Regrade buttons stay in GradingResults.tsx.
export interface StudentNameCellProps {
  readonly student: string;
  /** describeUngradedRowLabel(state), computed by the caller; null for a postable row. */
  readonly ungradedRowLabel: string | null;
  readonly speedGraderHref: string | null;
  /** True only on the chat grading mount, for an unlabelled row whose name was
   * not found. Rendered as text so it does not rely on colour alone. */
  readonly unresolved?: boolean;
}

export function StudentNameCell({ student, ungradedRowLabel, speedGraderHref, unresolved }: StudentNameCellProps) {
  return (
    <>
      <Box style={{ fontWeight: 600 }}>{student}</Box>
      {unresolved && <Box className={styles.ungradedRowLabel}>{describeUnresolvedNameLabel()}</Box>}
      {ungradedRowLabel && <Box className={styles.ungradedRowLabel}>{ungradedRowLabel}</Box>}
      {speedGraderHref && (
        <Link
          href={speedGraderHref}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.fieldHint}
          style={{ display: "inline-grid", marginTop: "var(--space-1)" }}
        >
          Open in SpeedGrader
        </Link>
      )}
    </>
  );
}
