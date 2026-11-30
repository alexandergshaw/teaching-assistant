"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { useMemo, type RefObject } from "react";
import { parseCsvRows } from "@/lib/csv";
import styles from "../page.module.css";
import { ModalShell } from "./ui/ModalShell";
import { Table as MuiTable, TableHead as MuiTableHead, TableRow as MuiTableRow, TableCell as MuiTableCell, TableBody as MuiTableBody } from "@mui/material";

// Cap on rendered body rows so a large upload cannot mount an unbounded table.
const MAX_BODY_ROWS = 500;

export default function CsvPreviewModal({
  name,
  csv,
  onEditDocument,
  onClose,
  restoreFocusRef,
  fallbackFocusRefs,
}: {
  name: string;
  csv: string;
  /** Opens the shared document window on this text (edit + ask-AI). */
  onEditDocument?: () => void;
  onClose: () => void;
  /** The opener to return focus to on close, forwarded to ModalShell. */
  restoreFocusRef?: RefObject<HTMLElement | null>;
  /** Ordered fallbacks tried after `restoreFocusRef`. */
  fallbackFocusRefs?: readonly RefObject<HTMLElement | null>[];
}) {
  const nonEmptyRows = useMemo(
    () => parseCsvRows(csv).filter((row) => row.some((cell) => cell.trim())),
    [csv]
  );
  const dataRowCount = Math.max(0, nonEmptyRows.length - 1);
  const bodyRows = nonEmptyRows.slice(1, MAX_BODY_ROWS + 1);
  const truncated = dataRowCount > MAX_BODY_ROWS;

  return (
    <ModalShell
      label={`Preview of ${name}`}
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      fallbackFocusRefs={fallbackFocusRefs}
    >
        <Box className={styles.previewHeader}>
          <Box>
            <Typography component="h3" variant="h6">{name}</Typography>
            <Typography component="p" variant="inherit" className={styles.previewMeta}>
              {dataRowCount} row{dataRowCount !== 1 ? "s" : ""}
              {truncated ? ` - showing the first ${MAX_BODY_ROWS}` : ""}
            </Typography>
          </Box>
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)" }}>
            {onEditDocument && (
              <Button type="button" className={styles.previewCloseButton} onClick={onEditDocument}>
                Edit with AI
              </Button>
            )}
            <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
              Close
            </Button>
          </Box>
        </Box>
        <Box className={styles.previewContent} style={{ overflow: "auto" }}>
          {nonEmptyRows.length === 0 ? (
            <Typography component="p" variant="inherit" className={styles.previewMeta}>This schedule is empty.</Typography>
          ) : (
            // fontSize left as 0.85em (AM14): this table sits inside .previewContent,
            // already --font-size-sm (13px, below the --font-size-md default), so an
            // em-relative size here is not eligible for the auto nearest-token
            // conversion - reported per AM14 rather than guessed.
            <MuiTable sx={{ borderCollapse: "separate", borderSpacing: "2px", width: "auto", font: "inherit" }} style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85em" }}>
              <MuiTableHead>
                <MuiTableRow style={{ borderBottom: "1px solid var(--border-soft)" }}>
                  {nonEmptyRows[0].map((cell, j) => (
                    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th"
                      key={j}
                      style={{
                        padding: "var(--space-2)",
                        textAlign: "left",
                        fontWeight: 600,
                        backgroundColor: "var(--surface-subtle)",
                      }}
                    >
                      {cell.trim()}
                    </MuiTableCell>
                  ))}
                </MuiTableRow>
              </MuiTableHead>
              <MuiTableBody>
                {bodyRows.map((row, i) => (
                  <MuiTableRow key={i} style={{ borderBottom: "1px solid var(--border-soft)" }}>
                    {row.map((cell, j) => (
                      <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" key={j} style={{ padding: "var(--space-2)", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {cell.trim()}
                      </MuiTableCell>
                    ))}
                  </MuiTableRow>
                ))}
              </MuiTableBody>
            </MuiTable>
          )}
        </Box>
    </ModalShell>
  );
}
