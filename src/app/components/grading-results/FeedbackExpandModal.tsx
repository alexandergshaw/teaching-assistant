"use client";

// The per-box "expand feedback" modal - moved out of GradingResults.tsx
// (originally the `expandedBox &&` IIFE block at :823-856) as its own
// component. Pure MOVE, not a rewrite: same ModalShell, same header layout,
// same multiline TextField, same aria-labels. One modal, parameterized by
// which of the three feedback boxes (`field`) is currently expanded - not
// three separate modal components - matching the pre-move code, which had
// exactly one `expandedBox` state slot and one render block for it.
//
// `edit` is resolved by the CALLER (GradingResults.tsx), not looked up here,
// so this component stays a plain function of its props with no knowledge of
// the `edits` map's shape or fallback rules - the caller already has that
// logic (`edits[student] ?? blankRowEdit()`) for its own other renders.
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import type { RefObject } from "react";
import { ModalShell } from "../ui/ModalShell";
import styles from "../../page.module.css";
import { FEEDBACK_FIELD_META, OVERALL_FEEDBACK_META, type FeedbackBoxesEdit, type FeedbackField } from "./gradingResultsHelpers";

export interface FeedbackExpandModalProps<Field extends keyof FeedbackBoxesEdit = FeedbackField> {
  student: string;
  field: Field;
  edit: FeedbackBoxesEdit;
  onChange: (field: Field, value: string) => void;
  onClose: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
  /** Same as RowFeedbackBoxes.tsx's own `namePrefix` prop - see that file's
   * doc comment. Repo Grades passes the folder column name here so this
   * modal's own label/aria-label stay consistent with the inline boxes'
   * naming even though only one instance of this modal is ever open at a
   * time. */
  namePrefix?: string;
}

export function FeedbackExpandModal<Field extends keyof FeedbackBoxesEdit>({
  student, field, edit, onChange, onClose, namePrefix, restoreFocusRef,
}: FeedbackExpandModalProps<Field>) {
  const meta = field === "overall" ? OVERALL_FEEDBACK_META : FEEDBACK_FIELD_META[field as FeedbackField];
  const label = namePrefix ? `${namePrefix} ${meta.descriptorLower} for ${student}` : `${meta.descriptorCapitalized} for ${student}`;
  return (
    <ModalShell label={label} onDismiss={onClose} restoreFocusRef={restoreFocusRef}>
      <Box className={styles.previewHeader}>
        <Box>
          <Typography component="p" variant="inherit" className={styles.previewMeta}>Student: {student}</Typography>
          <Typography component="h3" variant="h6">{meta.fieldLabel}</Typography>
        </Box>
        <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
          Close
        </Button>
      </Box>
      <TextField
        multiline
        value={edit[field]}
        onChange={(event) => onChange(field, event.target.value)}
        slotProps={{ htmlInput: { "aria-label": `${label} (expanded)` } }}
        fullWidth
        size="small"
        minRows={12}
      />
    </ModalShell>
  );
}

export default FeedbackExpandModal;
