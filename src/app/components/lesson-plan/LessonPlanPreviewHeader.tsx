"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { Button, IconButton, TextField } from "@mui/material";
import type { GenerateLessonPlanResult } from "../../actions";
import styles from "../../page.module.css";
import type { LessonPlanPreviewIcons, PreviewTab } from "./types";

type LessonPlanPreviewHeaderProps = {
  lessonPlanPreview: GenerateLessonPlanResult;
  previewTab: PreviewTab;
  editingLessonField: string | null;
  lessonFieldDraft: string;
  onClose: () => void;
  onStartEdit: (key: string, value: string) => void;
  onCancelEdit: () => void;
  onSaveEdit: (key: string) => void;
  onFieldDraftChange: (value: string) => void;
  icons: LessonPlanPreviewIcons;
};

export default function LessonPlanPreviewHeader({
  lessonPlanPreview,
  previewTab,
  editingLessonField,
  lessonFieldDraft,
  onClose,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onFieldDraftChange,
  icons,
}: LessonPlanPreviewHeaderProps) {
  const { PencilIcon } = icons;

  return (
    <Box className={styles.previewHeader}>
      <Box style={{ flex: 1, minWidth: 0 }}>
        {editingLessonField === "lesson-title" ? (
          <Box className={styles.fieldEditWrap}>
            <TextField
              fullWidth
              size="small"
              value={lessonFieldDraft}
              onChange={(event) => onFieldDraftChange(event.target.value)}
              autoFocus
              sx={{
                fontSize: "var(--font-size-lg)",
                fontWeight: 700,
              }}
            />
            <Box className={styles.fieldEditActions}>
              <Button
                variant="contained"
                size="small"
                onClick={() => onSaveEdit("lesson-title")}
              >
                Save
              </Button>
              <Button
                variant="outlined"
                size="small"
                onClick={onCancelEdit}
              >
                Cancel
              </Button>
            </Box>
          </Box>
        ) : (
          <Box className={styles.fieldLabelRow}>
            <Typography component="h3" variant="h6" style={{ margin: 0 }}>{lessonPlanPreview.presentationTitle}</Typography>
            <IconButton
              size="small"
              title="Edit title"
              aria-label="Edit presentation title"
              onClick={() =>
                onStartEdit(
                  "lesson-title",
                  lessonPlanPreview.presentationTitle
                )
              }
            >
              <PencilIcon />
            </IconButton>
          </Box>
        )}
        <Typography component="p" variant="inherit" className={styles.previewMeta}>
          {previewTab === "intro"
            ? "Module Introduction"
            : previewTab === "slides"
              ? `${lessonPlanPreview.slides.length} slides`
              : previewTab === "assignment"
                ? "Assignment"
                : previewTab === "examples"
                  ? "In-Class Examples"
                  : "Grading Rubric"}
        </Typography>
      </Box>
      <Button
        type="button"
        className={styles.previewCloseButton}
        onClick={onClose}
      >
        Close
      </Button>
    </Box>
  );
}
