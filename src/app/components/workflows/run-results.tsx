"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { Button } from "@mui/material";
import { splitDetailSections } from "@/lib/workflows/detail-sections";
import type { StepRunSummary } from "@/lib/workflows/registry";
import { gradeIssue } from "./run-input-table-stats";
import styles from "../../page.module.css";
import { Table as MuiTable, TableHead as MuiTableHead, TableRow as MuiTableRow, TableCell as MuiTableCell, TableBody as MuiTableBody } from "@mui/material";

// Summary renderer for a finished step. A separate component so `summary` is a
// const parameter: the `summary.kind` narrowing then persists into the CSV
// button closures, which TypeScript does not allow on state property chains.
export function SummaryView({ summary }: { summary: StepRunSummary }) {
  if (summary.kind === "schedule") {
    return (
      <Box style={{ overflowX: "auto" }}>
        <MuiTable sx={{ borderCollapse: "separate", borderSpacing: "2px", width: "auto", font: "inherit" }}
          style={{
            width: "100%",
            borderCollapse: "collapse",
            fontSize: "var(--font-size-sm)",
          }}
        >
          <MuiTableHead>
            <MuiTableRow>
              <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th"
                scope="col"
                style={{
                  padding: "var(--space-1) var(--space-2)",
                  borderBottom: "1px solid var(--field-border)",
                  textAlign: "left",
                  fontWeight: 600,
                }}
              >
                Week
              </MuiTableCell>
              <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th"
                scope="col"
                style={{
                  padding: "var(--space-1) var(--space-2)",
                  borderBottom: "1px solid var(--field-border)",
                  textAlign: "left",
                  fontWeight: 600,
                }}
              >
                Topic
              </MuiTableCell>
              <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th"
                scope="col"
                style={{
                  padding: "var(--space-1) var(--space-2)",
                  borderBottom: "1px solid var(--field-border)",
                  textAlign: "left",
                  fontWeight: 600,
                }}
              >
                Summary
              </MuiTableCell>
              <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th"
                scope="col"
                style={{
                  padding: "var(--space-1) var(--space-2)",
                  borderBottom: "1px solid var(--field-border)",
                  textAlign: "left",
                  fontWeight: 600,
                }}
              >
                Assignment
              </MuiTableCell>
              <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th"
                scope="col"
                style={{
                  padding: "var(--space-1) var(--space-2)",
                  borderBottom: "1px solid var(--field-border)",
                  textAlign: "left",
                  fontWeight: 600,
                }}
              >
                Test
              </MuiTableCell>
            </MuiTableRow>
          </MuiTableHead>
          <MuiTableBody>
            {summary.schedule.map((week) => (
              <MuiTableRow key={week.week}>
                <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td"
                  style={{
                    padding: "var(--space-1) var(--space-2)",
                    borderBottom: "1px solid var(--field-border)",
                  }}
                >
                  {week.week}
                </MuiTableCell>
                <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td"
                  style={{
                    padding: "var(--space-1) var(--space-2)",
                    borderBottom: "1px solid var(--field-border)",
                  }}
                >
                  {week.topic}
                </MuiTableCell>
                <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td"
                  style={{
                    padding: "var(--space-1) var(--space-2)",
                    borderBottom: "1px solid var(--field-border)",
                  }}
                >
                  {week.summary}
                </MuiTableCell>
                <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td"
                  style={{
                    padding: "var(--space-1) var(--space-2)",
                    borderBottom: "1px solid var(--field-border)",
                  }}
                >
                  {week.assignmentTitle}
                </MuiTableCell>
                <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td"
                  style={{
                    padding: "var(--space-1) var(--space-2)",
                    borderBottom: "1px solid var(--field-border)",
                  }}
                >
                  {week.testName}
                </MuiTableCell>
              </MuiTableRow>
            ))}
          </MuiTableBody>
        </MuiTable>
        <Box
          style={{
            display: "grid",
            gap: "var(--space-2)",
            marginTop: "var(--space-3)",
            gridAutoFlow: "row",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))",
            justifyContent: "start",
          }}
        >
          <Button
            size="small"
            variant="outlined"
            onClick={() => {
              const blob = new Blob([summary.csv], { type: "text/csv" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              const sanitized =
                summary.courseTitle.replace(/\s+/g, "-").toLowerCase() ||
                "schedule";
              a.download = `${sanitized}.csv`;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              URL.revokeObjectURL(url);
            }}
          >
            Download CSV
          </Button>
          <Button
            size="small"
            variant="outlined"
            onClick={() => {
              navigator.clipboard.writeText(summary.csv).catch(() => {});
            }}
          >
            Copy CSV
          </Button>
        </Box>
        {summary.notes && (
          <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginTop: "var(--space-2)" }}>
            {summary.notes}
          </Typography>
        )}
      </Box>
    );
  }

  if (summary.kind === "link") {
    return (
      <Link
        className={styles.linkButton}
        href={summary.url}
        target="_blank"
        rel="noreferrer"
      >
        {summary.label}
      </Link>
    );
  }

  if (summary.kind === "list") {
    return (
      <>
        <Typography component="p" variant="inherit" style={{ fontWeight: 600, marginBottom: "var(--space-1)" }}>{summary.label}</Typography>
        <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.fieldHint} style={{ margin: "var(--space-1) 0 0 var(--space-4)" }}>
          {summary.items.map((item, idx) => (
            <ListItem disablePadding sx={{ display: "list-item" }} key={idx}>{item}</ListItem>
          ))}
        </List>
      </>
    );
  }

  return <Typography component="p" variant="inherit" className={styles.fieldHint}>{summary.text}</Typography>;
}

// Numeric-aware comparison for review-table sorting: numbers sort numerically
// and before non-numbers; everything else sorts lexicographically.
export function compareTableValues(a: string, b: string): number {
  const na = parseFloat(a);
  const nb = parseFloat(b);
  const aNum = a.trim() !== "" && Number.isFinite(na);
  const bNum = b.trim() !== "" && Number.isFinite(nb);
  if (aNum && bNum) return na - nb;
  if (aNum) return -1;
  if (bNum) return 1;
  return a.localeCompare(b);
}

export function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

// Validity of a review-table grade cell (tables with grade/outOf columns):
// null when fine, else a short problem description. An EMPTY grade is valid -
// post-grades deliberately supports comment-only posting with no score.
// Delegates to run-input-table-stats.ts's gradeIssue, the single canonical
// definition of the invalid-grade rule (also used by computeGradeDistribution
// there) so this file and that one cannot drift out of sync again.
export function tableGradeIssue(row: Record<string, string>): string | null {
  return gradeIssue(row);
}

export type GradeBand = "success" | "accent" | "warning" | "danger" | "neutral";

// Visual banding for the Grade badge/distribution bar: percentage bands when
// grade/outOf are both usable numbers, else a neutral "unbanded" pill (empty,
// invalid, or no outOf to compute a percentage against).
export function tableGradeBand(row: Record<string, string>): { band: GradeBand; pct: number | null } {
  const raw = (row.grade ?? "").trim();
  if (raw === "" || tableGradeIssue(row) !== null) return { band: "neutral", pct: null };
  const outOf = parseFloat((row.outOf ?? "").trim());
  if (!Number.isFinite(outOf) || outOf <= 0) return { band: "neutral", pct: null };
  const pct = (parseFloat(raw) / outOf) * 100;
  const band: GradeBand =
    pct >= 90 ? "success" : pct >= 80 ? "accent" : pct >= 70 ? "warning" : "danger";
  return { band, pct };
}

const GRADE_BAND_BADGE_CLASS: Record<GradeBand, string> = {
  success: styles.ghBadgeSuccess,
  accent: styles.ghBadgeAccent,
  warning: styles.ghBadgeWarning,
  danger: styles.ghBadgeDanger,
  neutral: styles.ghBadgeNeutral,
};

// Compact read-out beside the editable Grade cell - a visual summary only,
// the TextField above it stays the actual (and only) way to edit the value.
export function GradeBadge({ row }: { row: Record<string, string> }) {
  const raw = (row.grade ?? "").trim();
  if (raw === "") {
    return (
      <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeNeutral}`}>No grade</Box>
    );
  }
  const { band, pct } = tableGradeBand(row);
  const label = pct !== null ? `${Math.round(pct)}%` : raw;
  return (
    <Box component="span" className={`${styles.ghBadge} ${GRADE_BAND_BADGE_CLASS[band]}`}>{label}</Box>
  );
}

// Presentation for a row-detail text blob: headed sections when the
// registry's rowDetail text has recognizable section labels ("Rubric
// breakdown:", "AI feedback:", ...), otherwise the original single
// pre-wrap block untouched (no headers to show, so no dividers either).
export function DetailSectionsView({ text }: { text: string }) {
  const sections = splitDetailSections(text);
  const hasHeaders = sections.some((s) => s.header !== null);
  if (!hasHeaders) {
    return <Box style={{ whiteSpace: "pre-wrap" }}>{text}</Box>;
  }
  return (
    <>
      {sections.map((section, idx) => (
        <Box key={idx} className={idx > 0 ? styles.workflowDetailSectionDivider : undefined}>
          {section.header && (
            <Box className={styles.workflowDetailSectionHeader}>{section.header}</Box>
          )}
          {section.body && <Box style={{ whiteSpace: "pre-wrap" }}>{section.body}</Box>}
        </Box>
      ))}
    </>
  );
}
