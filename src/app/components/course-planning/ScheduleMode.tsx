"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import styles from "../../page.module.css";
import { triggerFileDownload } from "./utils";
import { LS_KEYS } from "./types";
import { Table as MuiTable, TableHead as MuiTableHead, TableRow as MuiTableRow, TableCell as MuiTableCell, TableBody as MuiTableBody } from "@mui/material";

interface ScheduleModeProps {
  courseDescription: string;
  onCourseDescriptionChange: (value: string) => void;
  scheduleTerm: string;
  onScheduleTermChange: (value: string) => void;
  scheduleStartDate: string;
  onScheduleStartDateChange: (value: string) => void;
  scheduleWeeks: string;
  onScheduleWeeksChange: (value: string) => void;
  scheduleTests: string;
  onScheduleTestsChange: (value: string) => void;
  scheduleRows: Array<{ week: number; dates: string; topics: string; assignment: string }>;
  scheduleTopics: string[] | null;
  isGeneratingSchedule: boolean;
  scheduleError: string | null;
  scheduleGenerated: boolean;
  isGeneratingProjectPrompt: boolean;
  onGenerateSchedule: () => Promise<void>;
  onResetSchedule: () => void;
  onExportScheduleCsv: () => void;
  onUseScheduleForProject: () => void;
}

export default function ScheduleMode({
  courseDescription,
  onCourseDescriptionChange,
  scheduleTerm,
  onScheduleTermChange,
  scheduleStartDate,
  onScheduleStartDateChange,
  scheduleWeeks,
  onScheduleWeeksChange,
  scheduleTests,
  onScheduleTestsChange,
  scheduleRows,
  scheduleTopics,
  isGeneratingSchedule,
  scheduleError,
  scheduleGenerated,
  isGeneratingProjectPrompt,
  onGenerateSchedule,
  onResetSchedule,
  onExportScheduleCsv,
  onUseScheduleForProject,
}: ScheduleModeProps) {
  if (!scheduleGenerated) {
    return (
      <>
        <Box className={styles.field}>
          <TextField
            id="courseDescription"
            label="Course Description"
            multiline
            minRows={4}
            size="small"
            fullWidth
            placeholder="Describe the course — its topics, goals, and audience."
            value={courseDescription}
            onChange={(e) => {
              onCourseDescriptionChange(e.target.value);
              localStorage.setItem(LS_KEYS.courseDescription, e.target.value);
            }}
          />
        </Box>
        <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)", marginTop: "calc(var(--space-2) * -1)", marginBottom: "var(--space-4)" }}>
          Leave term, start date, weeks, and tests empty to get just an ordered topic list.
        </Typography>
        <Box className={styles.field}>
          <TextField
            id="scheduleTerm"
            label="Term (optional)"
            type="text"
            size="small"
            fullWidth
            placeholder="e.g. Fall 2026"
            value={scheduleTerm}
            onChange={(e) => {
              onScheduleTermChange(e.target.value);
              localStorage.setItem(LS_KEYS.scheduleTerm, e.target.value);
            }}
          />
        </Box>
        <Box className={styles.field}>
          <TextField
            id="scheduleStartDate"
            label="Course Start Date (optional)"
            type="date"
            size="small"
            fullWidth
            value={scheduleStartDate}
            onChange={(e) => {
              onScheduleStartDateChange(e.target.value);
              localStorage.setItem(LS_KEYS.scheduleStartDate, e.target.value);
            }}
            slotProps={{ inputLabel: { shrink: true } }}
          />
        </Box>
        <Box className={styles.field}>
          <TextField
            id="scheduleWeeks"
            label="Number of Weeks (optional)"
            type="number"
            size="small"
            fullWidth
            placeholder="e.g. 15"
            slotProps={{ htmlInput: { min: 1, max: 52 } }}
            value={scheduleWeeks}
            onChange={(e) => {
              onScheduleWeeksChange(e.target.value);
              localStorage.setItem(LS_KEYS.scheduleWeeks, e.target.value);
            }}
          />
        </Box>
        <Box className={styles.field}>
          <TextField
            id="scheduleTests"
            label="Number of Tests (optional)"
            type="number"
            size="small"
            fullWidth
            placeholder="e.g. 3"
            slotProps={{ htmlInput: { min: 0 } }}
            value={scheduleTests}
            onChange={(e) => {
              onScheduleTestsChange(e.target.value);
              localStorage.setItem(LS_KEYS.scheduleTests, e.target.value);
            }}
          />
        </Box>
        {scheduleError && <Typography component="p" variant="inherit" className={styles.error}>{scheduleError}</Typography>}
        <Button
          variant="contained"
          size="small"
          onClick={onGenerateSchedule}
          loading={isGeneratingSchedule}
          loadingPosition="start"
          disabled={isGeneratingSchedule || !courseDescription.trim()}
        >
          {isGeneratingSchedule ? "Generating schedule…" : "Generate Schedule"}
        </Button>
      </>
    );
  }

  // Results view
  return (
    <>
      {scheduleTopics && scheduleTopics.length > 0 ? (
        <>
          <Box className={styles.field}>
            <Typography component="h3" variant="h6" style={{ marginTop: 0, marginBottom: "var(--space-2)" }}>Course Topics</Typography>
            <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)", marginBottom: "var(--space-3)" }}>
              {scheduleTopics.length} topics
            </Typography>
            <List component="ol" disablePadding sx={{ listStyle: "revert" }} style={{ paddingLeft: "var(--space-6)", lineHeight: "var(--line-normal)" }}>
              {scheduleTopics.map((topic, idx) => (
                <ListItem disablePadding sx={{ display: "list-item" }} key={idx}>{topic}</ListItem>
              ))}
            </List>
          </Box>
          <Box className={styles.scheduleActions}>
            <Button
              variant="contained"
              size="small"
              onClick={() => {
                navigator.clipboard.writeText(scheduleTopics.join("\n"));
              }}
            >
              Copy
            </Button>
            <Button
              variant="contained"
              size="small"
              onClick={() => {
                const blob = new Blob([scheduleTopics.join("\n")], { type: "text/plain;charset=utf-8" });
                triggerFileDownload(blob, "course-topics.txt");
              }}
            >
              Download .txt
            </Button>
            <Button
              variant="contained"
              size="small"
              onClick={onResetSchedule}
            >
              Edit &amp; Regenerate
            </Button>
          </Box>
        </>
      ) : (
        <>
          <Box className={styles.courseScheduleWrap}>
            <MuiTable sx={{ borderCollapse: "separate", borderSpacing: "2px", width: "auto", font: "inherit" }} className={styles.courseScheduleTable}>
              <MuiTableHead>
                <MuiTableRow>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Week</MuiTableCell>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Dates</MuiTableCell>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Topics</MuiTableCell>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Assignment</MuiTableCell>
                </MuiTableRow>
              </MuiTableHead>
              <MuiTableBody>
                {scheduleRows.map((row) => (
                  <MuiTableRow key={row.week}>
                    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{row.week}</MuiTableCell>
                    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{row.dates || "—"}</MuiTableCell>
                    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{row.topics}</MuiTableCell>
                    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{row.assignment}</MuiTableCell>
                  </MuiTableRow>
                ))}
              </MuiTableBody>
            </MuiTable>
          </Box>
          <Box className={styles.scheduleActions}>
            <Button
              variant="contained"
              size="small"
              onClick={onResetSchedule}
            >
              Edit &amp; Regenerate
            </Button>
            <Button
              variant="contained"
              size="small"
              onClick={onExportScheduleCsv}
            >
              Export CSV
            </Button>
            <Button
              variant="contained"
              size="small"
              onClick={onUseScheduleForProject}
              loading={isGeneratingProjectPrompt}
              loadingPosition="start"
              disabled={isGeneratingProjectPrompt}
              title="Use this schedule for Course Project Planning and generate the Copilot prompt"
            >
              {isGeneratingProjectPrompt ? "Generating prompt…" : "Use for Project Planning"}
            </Button>
          </Box>
        </>
      )}
    </>
  );
}
