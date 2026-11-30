"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { Autocomplete, Button, TextField } from "@mui/material";
import styles from "../../page.module.css";

type LessonPlanPreviewFooterProps = {
  onDownload: () => Promise<void>;
  onClose: () => void;
  attachCourses?: Array<{ id: string; name: string }> | null;
  attachBusy?: boolean;
  attachNote?: { kind: "success" | "error"; text: string } | null;
  selectedCourse: { id: string; name: string } | null;
  onAttach?: (courseId: string) => void;
  onSelectedCourseChange: (course: { id: string; name: string } | null) => void;
};

export default function LessonPlanPreviewFooter({
  onDownload,
  onClose,
  attachCourses,
  attachBusy,
  attachNote,
  selectedCourse,
  onAttach,
  onSelectedCourseChange,
}: LessonPlanPreviewFooterProps) {
  return (
    <Box className={styles.lessonPreviewFooter}>
      <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "flex-start", alignContent: "start" }}>
        <Button
          variant="contained"
          size="small"
          onClick={onDownload}
        >
          Download ZIP
        </Button>
        {onAttach && attachCourses && (
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)", alignItems: "center" }}>
            <Autocomplete
              options={attachCourses ?? []}
              value={selectedCourse}
              onChange={(_, newValue) => onSelectedCourseChange(newValue)}
              getOptionLabel={(option) => option.name}
              isOptionEqualToValue={(option, value) => option.id === value?.id}
              size="small"
              sx={{ width: 200 }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  placeholder={attachCourses === null ? "Loading…" : "Attach to course…"}
                  disabled={attachCourses === null || attachBusy}
                />
              )}
            />
            <Button
              variant="contained"
              size="small"
              disabled={!selectedCourse || attachBusy}
              onClick={() => {
                if (selectedCourse) onAttach(selectedCourse.id);
              }}
            >
              {attachBusy ? "Attaching…" : "Attach zip"}
            </Button>
          </Box>
        )}
        <Button
          variant="outlined"
          size="small"
          onClick={onClose}
        >
          Close
        </Button>
      </Box>
      {attachNote && (
        <Typography component="p" variant="inherit" style={{ margin: "var(--space-2) 0 0 0", fontSize: "var(--font-size-md)", color: attachNote.kind === "error" ? "var(--danger)" : "var(--success-ink)" }}>
          {attachNote.text}
        </Typography>
      )}
    </Box>
  );
}
