"use client";

// Schedule of Topics (csv) and Rubric column cells - ported verbatim from the
// row-expansion cards (formerly RowDetailSchedule.tsx): single-file text
// slots with upload/preview/download/replace/remove plus From LMS/From
// import. Each cell adds a compact Set/Not set indicator with a truncated
// content preview ahead of the (unchanged) card body.
import Box from "@mui/material/Box";
import { useRef, useState, type ReactNode } from "react";
import Button from "@mui/material/Button";
import { updateCourseHubAction } from "@/app/actions";
import type { Course } from "@/lib/supabase/courses";
import { courseToInput, readFileText } from "@/lib/courses-tab-helpers";
import { truncateForCell } from "@/lib/courses-table-helpers";
import { parseGeneratedRubric } from "@/app/utils/rubric";
import styles from "../../page.module.css";
import tableStyles from "./CoursesTable.module.css";
import { TableCell as MuiTableCell } from "@mui/material";

export interface ScheduleCsvCellProps {
  course: Course;
  onCourseUpdated: (course: Course) => void;
  setError: (message: string | null) => void;
  onPreviewCsv: (course: Course, name: string, csv: string) => void;
  canLms: boolean;
  canImport: boolean;
  csvBusy: boolean;
  onCsvFromLms: (course: Course) => void;
  onCsvFromImport: (course: Course) => void;
  /** F3: the column's hamburger menu, rendered top-right of the display
   * (non-editing) cell only. Undefined renders nothing - purely additive. */
  menu?: ReactNode;
}

export function ScheduleCsvCell({
  course,
  onCourseUpdated,
  setError,
  onPreviewCsv,
  canLms,
  canImport,
  csvBusy,
  onCsvFromLms,
  onCsvFromImport,
  menu,
}: ScheduleCsvCellProps) {
  const csvUploadRef = useRef<HTMLInputElement>(null);
  const [uploadingCsv, setUploadingCsv] = useState(false);
  const [csvRemoveConfirm, setCsvRemoveConfirm] = useState(false);

  const handleCsvUpload = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      setError("CSV is too large (max 2 MB).");
      return;
    }
    setUploadingCsv(true);
    setError(null);
    try {
      const text = await readFileText(file);
      const r = await updateCourseHubAction(course.id, { ...courseToInput(course), csvName: file.name, csvData: text });
      if ("error" in r) {
        setError(r.error);
        return;
      }
      onCourseUpdated(r.course);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the CSV file.");
    } finally {
      setUploadingCsv(false);
    }
  };

  const removeCsv = async () => {
    const r = await updateCourseHubAction(course.id, { ...courseToInput(course), csvName: null, csvData: null });
    if ("error" in r) {
      setError(r.error);
      return;
    }
    onCourseUpdated(r.course);
    setCsvRemoveConfirm(false);
  };

  return (
    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" style={{ minWidth: 220 }}>
      <Box className={styles.courseResourceHead}>
        <Box component="span" className={styles.courseResourceLabel}>Schedule of Topics</Box>
        <Box component="span"
          className={course.csvData && course.csvData.trim() ? styles.courseResourceValue : styles.courseResourceEmpty}
          style={{ marginLeft: "var(--space-2)", fontSize: "var(--font-size-xs)" }}
        >
          {course.csvData && course.csvData.trim() ? "Set" : "Not set"}
        </Box>
        {course.csvData && course.csvData.trim() && (
          <Box component="span" className={`${styles.navBadge} ${tableStyles.notifBadgeInline}`}>
            {(() => {
              const lines = course.csvData.split("\n").map((l) => l.trim()).filter(Boolean);
              const count = lines.length > 1 ? lines.length - 1 : lines.length;
              return `${count} row${count !== 1 ? "s" : ""}`;
            })()}
          </Box>
        )}
      </Box>
      {!course.csvData ? (
        <>
          <Box component="span" className={styles.courseResourceEmpty}>No schedule saved yet - Course Refresh saves one here, or upload a CSV.</Box>
          <Box className={styles.courseResourceActions}>
            <Button variant="outlined" size="small" loading={uploadingCsv} loadingPosition="start" disabled={uploadingCsv} onClick={() => csvUploadRef.current?.click()}>
              {uploadingCsv ? "Uploading…" : "Upload CSV"}
            </Button>
            {canLms && (
              <Button type="button" className={styles.linkButton} loading={csvBusy} loadingPosition="start" disabled={csvBusy} onClick={() => onCsvFromLms(course)}>
                {csvBusy ? "Loading…" : "From LMS"}
              </Button>
            )}
            {canImport && (
              <Button type="button" className={styles.linkButton} loading={csvBusy} loadingPosition="start" disabled={csvBusy} onClick={() => onCsvFromImport(course)}>
                {csvBusy ? "Loading…" : "From import"}
              </Button>
            )}
          </Box>
          <input
            ref={csvUploadRef}
            type="file"
            accept=".csv,text/csv"
            className={tableStyles.hiddenInput}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleCsvUpload(f);
              e.target.value = "";
            }}
          />
        </>
      ) : (
        <>
          <Box component="span" className={styles.courseResourceValue}>{course.csvName || "course.csv"}</Box>
          <Box component="span" className={styles.courseResourceValue} style={{ display: "block", color: "var(--text-secondary)" }}>
            {truncateForCell(course.csvData, 80)}
          </Box>
          <Box className={styles.courseResourceActions}>
            <Button type="button" className={styles.linkButton} onClick={() => onPreviewCsv(course, course.csvName || "course.csv", course.csvData ?? "")}>
              Preview
            </Button>
            <Button
              type="button"
              className={styles.linkButton}
              onClick={() => {
                const blob = new Blob([course.csvData ?? ""], { type: "text/csv;charset=utf-8" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = course.csvName || "course.csv";
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
              }}
            >
              Download
            </Button>
            <Button type="button" className={styles.linkButton} loading={uploadingCsv} loadingPosition="start" disabled={uploadingCsv} onClick={() => csvUploadRef.current?.click()}>
              {uploadingCsv ? "Uploading…" : "Replace"}
            </Button>
            <Button type="button" className={`${styles.linkButton} ${tableStyles.dangerLink}`} onClick={() => setCsvRemoveConfirm((v) => !v)}>
              {csvRemoveConfirm ? "Confirm" : "Remove"}
            </Button>
            {canLms && (
              <Button type="button" className={styles.linkButton} loading={csvBusy} loadingPosition="start" disabled={csvBusy} onClick={() => onCsvFromLms(course)}>
                {csvBusy ? "Loading…" : "From LMS"}
              </Button>
            )}
            {canImport && (
              <Button type="button" className={styles.linkButton} loading={csvBusy} loadingPosition="start" disabled={csvBusy} onClick={() => onCsvFromImport(course)}>
                {csvBusy ? "Loading…" : "From import"}
              </Button>
            )}
          </Box>
          {csvRemoveConfirm && (
            <Box className={tableStyles.mt2}>
              <Button variant="outlined" size="small" color="error" onClick={() => void removeCsv()}>
                Delete CSV
              </Button>
              <Button variant="text" size="small" onClick={() => setCsvRemoveConfirm(false)}>
                Cancel
              </Button>
            </Box>
          )}
          <input
            ref={csvUploadRef}
            type="file"
            accept=".csv,text/csv"
            className={tableStyles.hiddenInput}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleCsvUpload(f);
              e.target.value = "";
            }}
          />
        </>
      )}
      {menu && <Box component="span" className={tableStyles.cellMenu}>{menu}</Box>}
    </MuiTableCell>
  );
}

export interface RubricCellProps {
  course: Course;
  onCourseUpdated: (course: Course) => void;
  setError: (message: string | null) => void;
  onPreviewRubric: (course: Course, name: string, rubric: string) => void;
  canLms: boolean;
  canImport: boolean;
  rubricBusy: boolean;
  onRubricFromLms: (course: Course) => void;
  onRubricFromImport: (course: Course) => void;
  /** F3: the column's hamburger menu, rendered top-right of the display
   * (non-editing) cell only. Undefined renders nothing - purely additive. */
  menu?: ReactNode;
}

export function RubricCell({
  course,
  onCourseUpdated,
  setError,
  onPreviewRubric,
  canLms,
  canImport,
  rubricBusy,
  onRubricFromLms,
  onRubricFromImport,
  menu,
}: RubricCellProps) {
  const [uploadingRubric, setUploadingRubric] = useState(false);
  const [rubricRemoveConfirm, setRubricRemoveConfirm] = useState(false);

  const handleRubricUpload = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      setError("Rubric file is too large (max 2 MB).");
      return;
    }
    setUploadingRubric(true);
    setError(null);
    try {
      const text = await readFileText(file);
      const r = await updateCourseHubAction(course.id, { ...courseToInput(course), rubricName: file.name, rubricData: text });
      if ("error" in r) {
        setError(r.error);
        return;
      }
      onCourseUpdated(r.course);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the rubric file.");
    } finally {
      setUploadingRubric(false);
    }
  };

  const openRubricPicker = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".md,.markdown,.txt,text/plain,text/markdown";
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) void handleRubricUpload(f);
    };
    input.click();
  };

  const removeRubric = async () => {
    const r = await updateCourseHubAction(course.id, { ...courseToInput(course), rubricName: null, rubricData: null });
    if ("error" in r) {
      setError(r.error);
      return;
    }
    onCourseUpdated(r.course);
    setRubricRemoveConfirm(false);
  };

  return (
    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" style={{ minWidth: 220 }}>
      <Box className={styles.courseResourceHead}>
        <Box component="span" className={styles.courseResourceLabel}>Rubric</Box>
        <Box component="span"
          className={course.rubricData && course.rubricData.trim() ? styles.courseResourceValue : styles.courseResourceEmpty}
          style={{ marginLeft: "var(--space-2)", fontSize: "var(--font-size-xs)" }}
        >
          {course.rubricData && course.rubricData.trim() ? "Set" : "Not set"}
        </Box>
        {course.rubricData && course.rubricData.trim() && (
          <Box component="span" className={`${styles.navBadge} ${tableStyles.notifBadgeInline}`}>
            {(() => {
              const rows = parseGeneratedRubric(course.rubricData ?? "");
              const count = rows?.length ?? 0;
              return `${count} criteri${count === 1 ? "on" : "a"}`;
            })()}
          </Box>
        )}
      </Box>
      {!course.rubricData ? (
        <>
          <Box component="span" className={styles.courseResourceEmpty}>No rubric yet - Course Refresh generates one here, or upload a rubric.</Box>
          <Box className={styles.courseResourceActions}>
            <Button variant="outlined" size="small" loading={uploadingRubric} loadingPosition="start" disabled={uploadingRubric} onClick={openRubricPicker}>
              {uploadingRubric ? "Uploading…" : "Upload rubric"}
            </Button>
            {canLms && (
              <Button type="button" className={styles.linkButton} loading={rubricBusy} loadingPosition="start" disabled={rubricBusy} onClick={() => onRubricFromLms(course)}>
                {rubricBusy ? "Loading…" : "From LMS"}
              </Button>
            )}
            {canImport && (
              <Button type="button" className={styles.linkButton} loading={rubricBusy} loadingPosition="start" disabled={rubricBusy} onClick={() => onRubricFromImport(course)}>
                {rubricBusy ? "Loading…" : "From import"}
              </Button>
            )}
          </Box>
        </>
      ) : (
        <>
          <Box component="span" className={styles.courseResourceValue}>{course.rubricName || "rubric.md"}</Box>
          <Box component="span" className={styles.courseResourceValue} style={{ display: "block", color: "var(--text-secondary)" }}>
            {truncateForCell(course.rubricData, 80)}
          </Box>
          <Box className={styles.courseResourceActions}>
            <Button type="button" className={styles.linkButton} onClick={() => onPreviewRubric(course, course.rubricName || "rubric.md", course.rubricData ?? "")}>
              Preview
            </Button>
            <Button
              type="button"
              className={styles.linkButton}
              onClick={() => {
                const blob = new Blob([course.rubricData ?? ""], { type: "text/markdown;charset=utf-8" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = course.rubricName || "rubric.md";
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
              }}
            >
              Download
            </Button>
            <Button type="button" className={styles.linkButton} loading={uploadingRubric} loadingPosition="start" disabled={uploadingRubric} onClick={openRubricPicker}>
              {uploadingRubric ? "Uploading…" : "Replace"}
            </Button>
            <Button type="button" className={`${styles.linkButton} ${tableStyles.dangerLink}`} onClick={() => setRubricRemoveConfirm((v) => !v)}>
              {rubricRemoveConfirm ? "Confirm" : "Remove"}
            </Button>
            {canLms && (
              <Button type="button" className={styles.linkButton} loading={rubricBusy} loadingPosition="start" disabled={rubricBusy} onClick={() => onRubricFromLms(course)}>
                {rubricBusy ? "Loading…" : "From LMS"}
              </Button>
            )}
            {canImport && (
              <Button type="button" className={styles.linkButton} loading={rubricBusy} loadingPosition="start" disabled={rubricBusy} onClick={() => onRubricFromImport(course)}>
                {rubricBusy ? "Loading…" : "From import"}
              </Button>
            )}
          </Box>
          {rubricRemoveConfirm && (
            <Box className={tableStyles.mt2}>
              <Button variant="outlined" size="small" color="error" onClick={() => void removeRubric()}>
                Delete rubric
              </Button>
              <Button variant="text" size="small" onClick={() => setRubricRemoveConfirm(false)}>
                Cancel
              </Button>
            </Box>
          )}
        </>
      )}
      {menu && <Box component="span" className={tableStyles.cellMenu}>{menu}</Box>}
    </MuiTableCell>
  );
}
