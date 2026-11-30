"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { Button, IconButton, TextField } from "@mui/material";
import styles from "../../page.module.css";
import { parseGeneratedRubric } from "../../utils/rubric";
import type { LessonPlanPreviewIcons } from "./types";
import { Table as MuiTable, TableHead as MuiTableHead, TableRow as MuiTableRow, TableCell as MuiTableCell, TableBody as MuiTableBody } from "@mui/material";

type LessonPlanPreviewRubricTabProps = {
  rubricPreview: string | null;
  copiedKey: string | null;
  editingLessonField: string | null;
  lessonFieldDraft: string;
  lockedLessonFields: Set<string>;
  onCopy: (key: string, value: string) => Promise<void>;
  onStartEdit: (key: string, value: string) => void;
  onCancelEdit: () => void;
  onSaveEdit: (key: string) => void;
  onFieldDraftChange: (value: string) => void;
  onToggleLock: (key: string) => void;
  icons: LessonPlanPreviewIcons;
};

export default function LessonPlanPreviewRubricTab({
  rubricPreview,
  copiedKey,
  editingLessonField,
  lessonFieldDraft,
  lockedLessonFields,
  onCopy,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onFieldDraftChange,
  onToggleLock,
  icons,
}: LessonPlanPreviewRubricTabProps) {
  const { CopyIcon, LockClosedIcon, LockOpenIcon, PencilIcon } = icons;

  return (
    <Box className={styles.assignmentContent}>
      {rubricPreview ? (
        <>
          <Box className={styles.fieldLabelRow}>
            <Typography component="p" variant="inherit" className={styles.assignmentSectionLabel}>Grading Rubric</Typography>
            <Box className={styles.syllabusSectionActions}>
              <IconButton
                size="small"
                title={copiedKey === "rubric" ? "Copied" : "Copy"}
                aria-label={copiedKey === "rubric" ? "Copied" : "Copy rubric"}
                onClick={() => onCopy("rubric", rubricPreview)}
              >
                <CopyIcon />
              </IconButton>
              <IconButton
                size="small"
                title={lockedLessonFields.has("rubric") ? "Locked" : "Lock"}
                aria-label={
                  lockedLessonFields.has("rubric")
                    ? "Unlock rubric"
                    : "Lock rubric"
                }
                onClick={() => onToggleLock("rubric")}
                className={lockedLessonFields.has("rubric") ? styles.syllabusSectionActionButtonActive : ""}
              >
                {lockedLessonFields.has("rubric") ? (
                  <LockClosedIcon />
                ) : (
                  <LockOpenIcon />
                )}
              </IconButton>
              <IconButton
                size="small"
                title="Edit"
                aria-label="Edit rubric"
                onClick={() =>
                  editingLessonField === "rubric"
                    ? onCancelEdit()
                    : onStartEdit("rubric", rubricPreview)
                }
                className={editingLessonField === "rubric" ? styles.syllabusSectionActionButtonActive : ""}
              >
                <PencilIcon />
              </IconButton>
            </Box>
          </Box>
          {editingLessonField === "rubric" ? (
            <Box className={styles.fieldEditWrap}>
              <TextField
                fullWidth
                multiline
                minRows={Math.max(8, lessonFieldDraft.split("\n").length + 2)}
                size="small"
                value={lessonFieldDraft}
                onChange={(event) => onFieldDraftChange(event.target.value)}
                autoFocus
              />
              <Box className={styles.fieldEditActions}>
                <Button
                  variant="contained"
                  size="small"
                  onClick={() => onSaveEdit("rubric")}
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
          ) : (() => {
            const rows = parseGeneratedRubric(rubricPreview);
            return rows ? (
              <MuiTable sx={{ borderCollapse: "separate", borderSpacing: "2px", width: "auto", font: "inherit" }} className={styles.generatedRubricTable}>
                <MuiTableHead>
                  <MuiTableRow>
                    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Area</MuiTableCell>
                    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Weight</MuiTableCell>
                    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Performance Levels</MuiTableCell>
                  </MuiTableRow>
                </MuiTableHead>
                <MuiTableBody>
                  {rows.map((row: typeof rows[0], index: number) => (
                    <MuiTableRow key={index}>
                      <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{row.area}</MuiTableCell>
                      <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">
                        {row.weight.endsWith("%")
                          ? row.weight
                          : `${row.weight}%`}
                      </MuiTableCell>
                      <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">
                        {row.subcategories.length > 0 ? (
                          <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.rubricSubcategoryList}>
                            {row.subcategories.map((subcategory: typeof row.subcategories[0]) => (
                              <ListItem disablePadding sx={{ display: "list-item" }} key={subcategory.label}>
                                <strong>{subcategory.label}:</strong>{" "}
                                {subcategory.description}
                              </ListItem>
                            ))}
                          </List>
                        ) : (
                          row.description
                        )}
                      </MuiTableCell>
                    </MuiTableRow>
                  ))}
                </MuiTableBody>
              </MuiTable>
            ) : (
              <Box component="pre" className={styles.generatedRubricBody}>{rubricPreview}</Box>
            );
          })()}
        </>
      ) : (
        <Typography component="p" variant="inherit" className={styles.emptyState}>
          Rubric generation failed — try regenerating.
        </Typography>
      )}
    </Box>
  );
}
