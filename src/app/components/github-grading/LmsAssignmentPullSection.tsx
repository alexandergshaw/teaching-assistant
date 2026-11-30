"use client";

// AC B: the "pull instructions/rubric from a course assignment" field group,
// split out of GithubGradingPanel.tsx (see useLmsAssignmentPull.ts's header
// comment) purely to keep that file under this project's 1000-line ceiling.
// Presentational only - props in, JSX out, no server-action calls of its
// own. Every value and handler below is owned by useLmsAssignmentPull.ts;
// GithubGradingPanel.tsx just wires that hook's result into these props.

import Box from "@mui/material/Box";
import FormLabel from "@mui/material/FormLabel";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import styles from "../../page.module.css";
import type { LmsRenderSources } from "@/lib/courses-table-helpers";
import type { ExportAssignmentOption } from "@/lib/lms-export-source/export-assignments";
import type { GithubGradingUiState, GithubGradingPullSource } from "./githubGradingUiState";
import type { Course } from "@/lib/supabase/courses";
import type { CanvasAssignmentBrief } from "@/lib/canvas";
import type { CartridgeRubric } from "@/lib/cartridge-import-shared";

export interface LmsAssignmentPullSectionProps {
  pullCourseId: string;
  hubCourses: Course[];
  hubCoursesState: "loading" | "ready" | "error";
  selectPullCourse: (id: string) => void;
  pullCourse: Course | null;
  pullCourseSources: LmsRenderSources;
  pullSource: GithubGradingPullSource;
  updateUiState: (patch: Partial<GithubGradingUiState>) => void;

  selectedLiveAssignmentId: string;
  liveAssignments: CanvasAssignmentBrief[];
  liveAssignmentsLoading: boolean;
  liveAssignmentsError: string | null;
  pullFromLive: () => Promise<void>;
  livePulling: boolean;
  livePullNote: string | null;

  selectedExportAssignmentKey: string;
  exportAssignmentOptionList: ExportAssignmentOption[];
  exportContentLoading: boolean;
  exportContentError: string | null;
  pullFromExport: () => void;
  exportPullNote: string | null;

  selectedExportRubricTitle: string;
  exportRubricOptions: CartridgeRubric[];
  pullExportRubric: () => void;
  exportRubricNote: string | null;
}

/* AC B: pull instructions/rubric from a live Canvas assignment or a saved
   course export - read-only, explicit-pull-only (see the pullFromLive/
   pullFromExport/pullExportRubric props, implemented in
   useLmsAssignmentPull.ts). */
export default function LmsAssignmentPullSection({
  pullCourseId,
  hubCourses,
  hubCoursesState,
  selectPullCourse,
  pullCourse,
  pullCourseSources,
  pullSource,
  updateUiState,
  selectedLiveAssignmentId,
  liveAssignments,
  liveAssignmentsLoading,
  liveAssignmentsError,
  pullFromLive,
  livePulling,
  livePullNote,
  selectedExportAssignmentKey,
  exportAssignmentOptionList,
  exportContentLoading,
  exportContentError,
  pullFromExport,
  exportPullNote,
  selectedExportRubricTitle,
  exportRubricOptions,
  pullExportRubric,
  exportRubricNote,
}: LmsAssignmentPullSectionProps) {
  return (
    <Box className={styles.field}>
      <FormLabel>Pull instructions/rubric from a course assignment (optional)</FormLabel>
      <TextField
        select
        size="small"
        value={pullCourseId}
        onChange={(e) => selectPullCourse(e.target.value)}
        disabled={hubCoursesState === "loading"}
        sx={{ minWidth: 240 }}
      >
        <MenuItem value="">{hubCoursesState === "loading" ? "Loading courses…" : "Choose a course…"}</MenuItem>
        {hubCourses.map((c) => (
          <MenuItem key={c.id} value={c.id}>
            {c.name}
          </MenuItem>
        ))}
      </TextField>
      {hubCoursesState === "error" && <Typography component="p" variant="inherit" className={styles.error}>Could not load your courses.</Typography>}

      {pullCourse && !pullCourseSources.live && !pullCourseSources.export && (
        <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)", marginTop: "var(--space-1)" }}>
          &quot;{pullCourse.name}&quot; has no live Canvas connection and no saved export - add one on the course tile to pull from it here.
        </Typography>
      )}

      {pullCourse && (pullCourseSources.live || pullCourseSources.export) && (
        <>
          {pullCourseSources.live && pullCourseSources.export && (
            <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)", marginTop: "var(--space-2)" }}>
              <Button
                type="button"
                size="small"
                variant={pullSource === "live" ? "contained" : "outlined"}
                onClick={() => updateUiState({ source: "live" })}
              >
                Live Canvas
              </Button>
              <Button
                type="button"
                size="small"
                variant={pullSource === "export" ? "contained" : "outlined"}
                onClick={() => updateUiState({ source: "export" })}
              >
                Saved export
              </Button>
            </Box>
          )}

          {pullSource === "live" && pullCourseSources.live && (
            <Box style={{ marginTop: "var(--space-2)" }}>
              <TextField
                select
                size="small"
                fullWidth
                value={selectedLiveAssignmentId}
                onChange={(e) => updateUiState({ liveAssignmentId: e.target.value })}
                disabled={liveAssignmentsLoading}
              >
                <MenuItem value="">{liveAssignmentsLoading ? "Loading assignments…" : "Choose an assignment…"}</MenuItem>
                {liveAssignments.map((a) => (
                  <MenuItem key={a.id} value={a.id}>
                    {a.name}
                  </MenuItem>
                ))}
              </TextField>
              {liveAssignmentsError && <Typography component="p" variant="inherit" className={styles.error}>{liveAssignmentsError}</Typography>}
              <Button
                type="button"
                variant="contained"
                size="small"
                sx={{ mt: 1 }}
                onClick={() => void pullFromLive()}
                disabled={!selectedLiveAssignmentId || livePulling}
              >
                {livePulling ? "Pulling…" : "Pull instructions + rubric"}
              </Button>
              {livePullNote && <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)", marginTop: "var(--space-1)" }}>{livePullNote}</Typography>}
            </Box>
          )}

          {pullSource === "export" && pullCourseSources.export && (
            <Box style={{ marginTop: "var(--space-2)" }}>
              <TextField
                select
                size="small"
                fullWidth
                value={selectedExportAssignmentKey}
                onChange={(e) => updateUiState({ exportAssignmentKey: e.target.value })}
                disabled={exportContentLoading}
              >
                <MenuItem value="">{exportContentLoading ? "Loading export…" : "Choose an assignment…"}</MenuItem>
                {exportAssignmentOptionList.map((opt) => (
                  <MenuItem key={opt.key} value={opt.key}>
                    {opt.moduleTitle} — {opt.itemTitle}
                  </MenuItem>
                ))}
              </TextField>
              {exportContentError && <Typography component="p" variant="inherit" className={styles.error}>{exportContentError}</Typography>}
              <Button
                type="button"
                variant="contained"
                size="small"
                sx={{ mt: 1 }}
                onClick={pullFromExport}
                disabled={!selectedExportAssignmentKey}
              >
                Pull instructions
              </Button>
              {exportPullNote && <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)", marginTop: "var(--space-1)" }}>{exportPullNote}</Typography>}

              <Box style={{ marginTop: "var(--space-3)", paddingTop: "var(--space-3)", borderTop: "1px solid var(--border-soft)" }}>
                <FormLabel style={{ display: "block", marginBottom: "var(--space-1)" }}>Course rubric (optional)</FormLabel>
                <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-xs)", color: "var(--text-secondary)", margin: "0 0 var(--space-1)" }}>
                  A course export has no record of which rubric belongs to which assignment - this is every rubric
                  in the export, by title. Pick one only if you judge it matches this assignment; the pairing is
                  your call, not the export&apos;s.
                </Typography>
                {exportRubricOptions.length === 0 ? (
                  <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)" }}>This export has no saved rubrics.</Typography>
                ) : (
                  <>
                    <TextField
                      select
                      size="small"
                      fullWidth
                      value={selectedExportRubricTitle}
                      onChange={(e) => updateUiState({ exportRubricTitle: e.target.value })}
                    >
                      <MenuItem value="">Choose a rubric…</MenuItem>
                      {exportRubricOptions.map((r) => (
                        <MenuItem key={r.title} value={r.title}>
                          {r.title}
                        </MenuItem>
                      ))}
                    </TextField>
                    <Button
                      type="button"
                      variant="outlined"
                      size="small"
                      sx={{ mt: 1 }}
                      onClick={pullExportRubric}
                      disabled={!selectedExportRubricTitle}
                    >
                      Use this rubric
                    </Button>
                    {exportRubricNote && <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)", marginTop: "var(--space-1)" }}>{exportRubricNote}</Typography>}
                  </>
                )}
              </Box>
            </Box>
          )}
        </>
      )}
    </Box>
  );
}
