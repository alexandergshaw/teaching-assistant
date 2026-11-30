"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { useMemo, type RefObject } from "react";
import { parseGeneratedRubric } from "@/app/utils/rubric";
import styles from "../page.module.css";
import { ModalShell } from "./ui/ModalShell";
import { Table as MuiTable, TableHead as MuiTableHead, TableRow as MuiTableRow, TableCell as MuiTableCell, TableBody as MuiTableBody } from "@mui/material";

export default function RubricPreviewModal({
  name,
  rubric,
  onEditDocument,
  onClose,
  restoreFocusRef,
  fallbackFocusRefs,
}: {
  name: string;
  rubric: string;
  /** Opens the shared document window on this text (edit + ask-AI). */
  onEditDocument?: () => void;
  onClose: () => void;
  /** The opener to return focus to on close, forwarded to ModalShell. */
  restoreFocusRef?: RefObject<HTMLElement | null>;
  /** Ordered fallbacks tried after `restoreFocusRef`. */
  fallbackFocusRefs?: readonly RefObject<HTMLElement | null>[];
}) {
  const rows = useMemo(() => parseGeneratedRubric(rubric), [rubric]);

  const criteriaCount = rows?.length ?? 0;
  const metaLabel =
    criteriaCount === 0
      ? "Rubric"
      : criteriaCount === 1
        ? "1 criterion"
        : `${criteriaCount} criteria`;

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
            <Typography component="p" variant="inherit" className={styles.previewMeta}>{metaLabel}</Typography>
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
          {rows && rows.length > 0 ? (
            // fontSize left as 0.85em / 0.9em below (AM14): this table sits inside
            // .previewContent, already --font-size-sm (13px, below the
            // --font-size-md default), so an em-relative size here is not
            // eligible for the auto nearest-token conversion - reported per
            // AM14 rather than guessed.
            <MuiTable sx={{ borderCollapse: "separate", borderSpacing: "2px", width: "auto", font: "inherit" }} style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85em" }}>
              <MuiTableHead>
                <MuiTableRow style={{ borderBottom: "1px solid var(--border-soft)" }}>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "start", fontWeight: "bold" }} component="th"
                    style={{
                      padding: "var(--space-2)",
                      textAlign: "start",
                      fontWeight: 600,
                      backgroundColor: "var(--surface-subtle)",
                    }}
                  >
                    Criterion
                  </MuiTableCell>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "start", fontWeight: "bold" }} component="th"
                    style={{
                      padding: "var(--space-2)",
                      textAlign: "end",
                      fontWeight: 600,
                      backgroundColor: "var(--surface-subtle)",
                    }}
                  >
                    Weight
                  </MuiTableCell>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "start", fontWeight: "bold" }} component="th"
                    style={{
                      padding: "var(--space-2)",
                      textAlign: "start",
                      fontWeight: 600,
                      backgroundColor: "var(--surface-subtle)",
                    }}
                  >
                    Description
                  </MuiTableCell>
                </MuiTableRow>
              </MuiTableHead>
              <MuiTableBody>
                {rows.map((row, i) => (
                  <MuiTableRow key={i} style={{ borderBottom: "1px solid var(--border-soft)" }}>
                    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" style={{ padding: "var(--space-2)", fontWeight: 500 }}>{row.area}</MuiTableCell>
                    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" style={{ padding: "var(--space-2)", textAlign: "end", fontVariantNumeric: "tabular-nums" }}>{row.weight}</MuiTableCell>
                    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" style={{ padding: "var(--space-2)" }}>
                      <Box>{row.description}</Box>
                      {row.subcategories && row.subcategories.length > 0 && (
                        <List component="ul" disablePadding sx={{ listStyle: "revert" }} style={{ margin: "var(--space-1) 0 0 0", paddingLeft: "var(--space-5)", fontSize: "0.9em" }}>
                          {row.subcategories.map((sub, j) => (
                            <ListItem disablePadding sx={{ display: "list-item" }} key={j}>
                              <strong>{sub.label}:</strong> {sub.description}
                            </ListItem>
                          ))}
                        </List>
                      )}
                    </MuiTableCell>
                  </MuiTableRow>
                ))}
              </MuiTableBody>
            </MuiTable>
          ) : (
            <Box component="pre" style={{ whiteSpace: "pre-wrap", wordWrap: "break-word" }}>
              {rubric}
            </Box>
          )}
        </Box>
    </ModalShell>
  );
}
