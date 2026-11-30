"use client";

// A single click-to-edit table cell. Reuses the same TextField-based editors
// the tiles used (text/multiline/number/date), and the same save/cancel
// affordances - just laid out as a table cell instead of a card tile.
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useState, type ReactNode } from "react";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Button from "@mui/material/Button";
import styles from "../../page.module.css";
import tableStyles from "./CoursesTable.module.css";
import { TableCell as MuiTableCell } from "@mui/material";

export type EditableCellKind = "text" | "multiline" | "number" | "date" | "select";

export interface EditableCellOption {
  value: string;
  label: string;
}

export interface EditableCellProps {
  kind: EditableCellKind;
  /** The raw string used to seed the editor (e.g. "" for unset, "15" for weeks). */
  rawValue: string;
  /** What to show when not editing; falls back to rawValue text when omitted. */
  display?: React.ReactNode;
  emptyLabel?: string;
  placeholder?: string;
  /** Optional helper text shown under the editor while editing (e.g. line-format guidance). */
  hint?: string;
  /** kind "select" only: the options shown in the editor's dropdown. */
  options?: EditableCellOption[];
  onSave: (rawValue: string) => Promise<boolean | null>;
  /** F3/F4: the column's hamburger menu (CellMenu), rendered top-right of
   * the display (non-editing) cell only. Undefined renders nothing - purely
   * additive. */
  menu?: ReactNode;
  /** Rendered next to the display value (non-editing state only) - e.g. a
   * later wave's "Recommend textbooks" / "Extract from photo" text buttons.
   * Undefined renders nothing - purely additive. */
  actions?: ReactNode;
}

export default function EditableCell({
  kind,
  rawValue,
  display,
  emptyLabel = "Not set",
  placeholder,
  hint,
  options,
  onSave,
  menu,
  actions,
}: EditableCellProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(rawValue);
  const [saving, setSaving] = useState(false);

  const startEdit = () => {
    setDraft(rawValue);
    setEditing(true);
  };

  const commit = async () => {
    setSaving(true);
    const ok = await onSave(draft);
    setSaving(false);
    if (ok !== false && ok !== null) setEditing(false);
  };

  const cancel = () => setEditing(false);

  if (editing) {
    return (
      <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" data-cell-editing="true" style={{ minWidth: 180 }}>
        <Box className={styles.tileEditor}>
          <TextField
            size="small"
            fullWidth
            autoFocus
            select={kind === "select"}
            type={kind === "date" ? "date" : kind === "number" ? "number" : "text"}
            multiline={kind === "multiline"}
            minRows={kind === "multiline" ? 3 : undefined}
            placeholder={placeholder}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            slotProps={kind === "date" ? { inputLabel: { shrink: true } } : undefined}
            onKeyDown={(e) => {
              if (kind === "multiline" || kind === "select") return;
              if (e.key === "Enter") void commit();
              if (e.key === "Escape") cancel();
            }}
          >
            {kind === "select" && (options ?? []).map((opt) => (
              <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
            ))}
          </TextField>
          {hint && <Typography component="p" variant="inherit" className={styles.fieldHint}>{hint}</Typography>}
          <Box className={styles.tileEditorActions}>
            <Button variant="contained" size="small" loading={saving} loadingPosition="start" disabled={saving} onClick={() => void commit()}>
              {saving ? "Saving…" : "Save"}
            </Button>
            <Button variant="text" size="small" disabled={saving} onClick={cancel}>
              Cancel
            </Button>
          </Box>
        </Box>
      </MuiTableCell>
    );
  }

  return (
    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" onClick={startEdit} title="Click to edit" className={tableStyles.clickToEdit}>
      {display ?? (rawValue ? <Box component="span" className={styles.courseResourceValue}>{rawValue}</Box> : <Box component="span" className={styles.courseResourceEmpty}>{emptyLabel}</Box>)}
      {actions}
      {menu && <Box component="span" className={tableStyles.cellMenu}>{menu}</Box>}
    </MuiTableCell>
  );
}
