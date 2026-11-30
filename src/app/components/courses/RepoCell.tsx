"use client";

// Codebases column cell - ported from the row-expansion "Codebases" card
// (formerly RowDetailRepos): an autocomplete add row plus a free-text
// owner/repo#branch-per-line textarea. Saving triggers the same background
// topic-extraction side effect the tile save path used (see
// useInlineFieldSave). The editor is moved verbatim; the compact display is
// new - a count plus the first repo, truncated, instead of the full list of
// links the card used to show.
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useState, type ReactNode } from "react";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import Autocomplete from "@mui/material/Autocomplete";
import type { Course } from "@/lib/supabase/courses";
import { reposToText } from "@/lib/courses-tab-helpers";
import { truncateForCell } from "@/lib/courses-table-helpers";
import styles from "../../page.module.css";
import tableStyles from "./CoursesTable.module.css";
import { TableCell as MuiTableCell } from "@mui/material";

export interface RepoCellProps {
  course: Course;
  ownedRepos: string[] | null;
  onSave: (rawValue: string) => Promise<boolean | null>;
  /** F3: the column's hamburger menu, rendered top-right of the display
   * (non-editing) cell only. Undefined renders nothing - purely additive. */
  menu?: ReactNode;
}

export default function RepoCell({ course, ownedRepos, onSave, menu }: RepoCellProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [addSel, setAddSel] = useState("");
  const [addBranch, setAddBranch] = useState("");
  const [saving, setSaving] = useState(false);

  const startEdit = () => {
    setDraft(reposToText(course));
    setAddSel("");
    setAddBranch("");
    setEditing(true);
  };

  const commit = async () => {
    setSaving(true);
    const ok = await onSave(draft);
    setSaving(false);
    if (ok !== false && ok !== null) setEditing(false);
  };

  if (editing) {
    return (
      <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" data-cell-editing="true" style={{ minWidth: 260 }}>
        <Box className={styles.tileEditor}>
          <Autocomplete
            freeSolo
            options={ownedRepos ?? []}
            value={addSel}
            onInputChange={(_, v) => setAddSel(v)}
            sx={{ width: "100%" }}
            renderInput={(params) => <TextField {...params} size="small" label="Add repository" placeholder="owner/name" />}
          />
          <Box className={`${tableStyles.rowSm} ${tableStyles.mt1}`}>
            <TextField
              size="small"
              label="Branch (optional)"
              placeholder="main"
              value={addBranch}
              onChange={(e) => setAddBranch(e.target.value)}
              sx={{ width: "160px" }}
            />
            <Button
              variant="outlined"
              size="small"
              disabled={!/^[^/\s]+\/[^/\s]+$/.test(addSel.trim())}
              onClick={() => {
                const newLine = `${addSel.trim()}${addBranch.trim() ? `#${addBranch.trim()}` : ""}`;
                setDraft((prev) => (prev.trim() ? `${prev}\n${newLine}` : newLine));
                setAddSel("");
                setAddBranch("");
              }}
            >
              Add
            </Button>
          </Box>
          <TextField
            size="small"
            fullWidth
            multiline
            minRows={3}
            placeholder="owner/repo#branch"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            sx={{ marginTop: 2 }}
          />
          <Typography component="p" variant="inherit" className={styles.fieldHint}>One repository per line: owner/repo or owner/repo#branch.</Typography>
          <Box className={styles.tileEditorActions}>
            <Button variant="contained" size="small" loading={saving} loadingPosition="start" disabled={saving} onClick={() => void commit()}>
              {saving ? "Saving…" : "Save"}
            </Button>
            <Button variant="text" size="small" disabled={saving} onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </Box>
        </Box>
      </MuiTableCell>
    );
  }

  return (
    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" style={{ minWidth: 220 }}>
      <Box className={styles.courseResourceHead}>
        <Box component="span" className={styles.courseResourceLabel}>Codebase{course.repos.length !== 1 ? "s" : ""}</Box>
        <Button type="button" className={styles.linkButton} onClick={startEdit}>
          Edit
        </Button>
      </Box>
      {course.repos.length > 0 ? (
        <Box component="span" className={styles.courseResourceValue}>
          {course.repos.length} codebase{course.repos.length !== 1 ? "s" : ""} - {truncateForCell(course.repos[0].repo, 40)}
        </Box>
      ) : (
        <Box component="span" className={styles.courseResourceEmpty}>Not set</Box>
      )}
      {menu && <Box component="span" className={tableStyles.cellMenu}>{menu}</Box>}
    </MuiTableCell>
  );
}
