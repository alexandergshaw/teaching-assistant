"use client";

// "Recent runs" table, reused in two places: one schedule/trigger's runs
// inside AutomationRow's Details disclosure (triggerRef), and one workflow's
// own runs regardless of what caused them inside WorkflowPanel's "Run
// history" disclosure (workflowId - see listRunsForWorkflowAction; a manual run
// has no triggerRef at all, so that is the only filter that surfaces it).
// Mounted only while the owning disclosure is open, so opening it is what
// triggers the fetch - never a query per row/workflow on page load or
// selection. Each run's artifacts (recording_files rows) come pre-attached
// from the list action, and its log is fetched on demand only when the
// "Log" action for that specific run is clicked.

import Box from "@mui/material/Box";
import FormLabel from "@mui/material/FormLabel";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { useEffect, useState } from "react";
import {
  listAutomationRunsAction,
  listRunsForWorkflowAction,
  getAutomationRunLogAction,
  getAutomationArtifactUrlAction,
  type AutomationRunSummary,
} from "@/app/actions";
import DocumentPreviewModal from "../DocumentPreviewModal";
import {
  formatRunWhen,
  formatRunDuration,
  formatRunSteps,
  runStatusBadge,
  buildRunLogDownloadName,
} from "./automation-runs-logic";
import styles from "../../page.module.css";
import { AppSelect } from "@/app/components/ui/AppFormField";
import { LoadingStatus } from "@/app/components/ui/AppLoading";

const RUNS_LIMIT_KEY = "ta-automation-runs-limit";
const RUNS_LIMIT_OPTIONS = [5, 10, 20] as const;
const DEFAULT_RUNS_LIMIT = 5;

const DEFAULT_EMPTY_MESSAGE = "No runs recorded yet.";

function readStoredLimit(): number {
  if (typeof window === "undefined") return DEFAULT_RUNS_LIMIT;
  const saved = Number(localStorage.getItem(RUNS_LIMIT_KEY));
  return (RUNS_LIMIT_OPTIONS as readonly number[]).includes(saved) ? saved : DEFAULT_RUNS_LIMIT;
}

export interface AutomationRunsSectionProps {
  /** The schedule/trigger id that caused the listed runs
   * (WorkflowRunRecord.triggerRef). Exactly one of triggerRef/workflowId is
   * given by any caller - triggerRef by AutomationRow, workflowId by
   * WorkflowPanel's "Run history" disclosure. */
  triggerRef?: string;
  /** The workflow id whose own runs (any trigger source) should be listed. */
  workflowId?: string;
  /** The owning workflow's display name, used to label and name the downloaded log. */
  workflowName: string;
  /** Bump this (e.g. after a manual "Run now" finishes) to force a refetch
   * while this section stays mounted - only meaningful while the owning
   * disclosure is open, since that is the only time this component is
   * mounted at all. Omitted/unchanged -> no extra fetch. */
  refreshToken?: number;
  /** Empty-state copy (AC5: distinct from a loading/error state and from the
   * other caller's wording). Defaults to the schedule/trigger phrasing used
   * before workflowId existed. */
  emptyMessage?: string;
}

export function AutomationRunsSection({
  triggerRef,
  workflowId,
  workflowName,
  refreshToken,
  emptyMessage = DEFAULT_EMPTY_MESSAGE,
}: AutomationRunsSectionProps) {
  const [limit, setLimit] = useState<number>(readStoredLimit);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [runs, setRuns] = useState<AutomationRunSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [artifactBusyId, setArtifactBusyId] = useState<string | null>(null);
  const [artifactError, setArtifactError] = useState<string | null>(null);

  const [logRunId, setLogRunId] = useState<string | null>(null);
  const [logBusy, setLogBusy] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  const [logText, setLogText] = useState<string | null>(null);

  // Await-first so no synchronous setState in the effect body itself (see
  // CoursePicker's fetch effect for the same idiom) - the "loading" state
  // for a limit change is set by handleLimitChange below, in the click
  // handler that causes it, not here.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = triggerRef
        ? await listAutomationRunsAction(triggerRef, limit)
        : await listRunsForWorkflowAction(workflowId ?? "", limit);
      if (cancelled) return;
      if ("error" in result) {
        setError(result.error);
        setStatus("error");
        return;
      }
      setRuns(result.runs);
      setError(null);
      setStatus("ready");
    })();
    return () => {
      cancelled = true;
    };
  }, [triggerRef, workflowId, limit, refreshToken]);

  const handleLimitChange = (value: number) => {
    setStatus("loading");
    setLimit(value);
    try {
      localStorage.setItem(RUNS_LIMIT_KEY, String(value));
    } catch {
      // ignore storage write failures
    }
  };

  const handleDownloadArtifact = async (fileId: string) => {
    setArtifactBusyId(fileId);
    setArtifactError(null);
    const result = await getAutomationArtifactUrlAction(fileId);
    setArtifactBusyId(null);
    if ("error" in result) {
      setArtifactError(result.error);
      return;
    }
    window.open(result.url, "_blank", "noopener,noreferrer");
  };

  const handleOpenLog = async (runId: string) => {
    setLogRunId(runId);
    setLogBusy(true);
    setLogError(null);
    setLogText(null);
    const result = await getAutomationRunLogAction(runId);
    setLogBusy(false);
    if ("error" in result) {
      setLogError(result.error);
      return;
    }
    setLogText(result.text);
  };

  const closeLog = () => {
    setLogRunId(null);
    setLogBusy(false);
    setLogError(null);
    setLogText(null);
  };

  return (
    <Box style={{ marginTop: "var(--space-2)", display: "grid", gap: "var(--space-1)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      <Box className={styles.automationRunsHeader}>
        <Box component="span" style={{ fontWeight: 600, fontSize: "var(--font-size-xs)", color: "var(--text-secondary)" }}>Recent runs</Box>
        <FormLabel
          style={{ display: "grid", alignItems: "center", gap: "var(--space-1)", fontSize: "var(--font-size-xs)", color: "var(--text-secondary)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}
        >
          Show
          <AppSelect
            className={styles.automationRunsLimitSelect}
            value={limit}
            onChange={(e) => handleLimitChange(Number(e.target.value))}
          >
            {RUNS_LIMIT_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </AppSelect>
        </FormLabel>
      </Box>

      {status === "loading" && (
        <LoadingStatus component="p" className={styles.fieldHint} style={{ margin: 0 }}>
          Loading recent runs…
        </LoadingStatus>
      )}

      {status === "error" && (
        <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0, color: "var(--danger)" }}>
          Could not load recent runs: {error}
        </Typography>
      )}

      {status === "ready" && runs.length === 0 && (
        <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>
          {emptyMessage}
        </Typography>
      )}

      {status === "ready" && runs.length > 0 && (
        <Box className={styles.automationRunsTable}>
          <Box className={styles.automationRunsHead}>
            <Box component="span">When</Box>
            <Box component="span">Status</Box>
            <Box component="span">Duration</Box>
            <Box component="span">Steps</Box>
            <Box component="span">Artifacts</Box>
            <Box component="span">Log</Box>
          </Box>
          {runs.map((run) => {
            const badge = runStatusBadge(run.status);
            return (
              <Box className={styles.automationRunsRow} key={run.id}>
                <Box component="span">{formatRunWhen(run.startedAt, run.finishedAt)}</Box>
                <Box component="span">
                  <Box component="span" className={`${styles.ghBadge} ${badge.class}`}>{badge.text}</Box>
                </Box>
                <Box component="span">{formatRunDuration(run.durationMs)}</Box>
                <Box component="span">{formatRunSteps(run.stepCount, run.errorCount)}</Box>
                <Box component="span" className={styles.automationRunsArtifactList}>
                  {run.artifacts.length === 0 ? (
                    <Box component="span" style={{ color: "var(--text-secondary)" }}>No artifacts</Box>
                  ) : (
                    run.artifacts.map((artifact) => (
                      <Button
                        key={artifact.id}
                        type="button"
                        className={styles.linkButton}
                        loading={artifactBusyId === artifact.id}
                        loadingPosition="start"
                        disabled={artifactBusyId === artifact.id}
                        onClick={() => void handleDownloadArtifact(artifact.id)}
                        style={{ textAlign: "start" }}
                      >
                        {artifactBusyId === artifact.id ? "Preparing…" : artifact.name}
                      </Button>
                    ))
                  )}
                </Box>
                <Box component="span">
                  <Button type="button" className={styles.linkButton} onClick={() => void handleOpenLog(run.id)}>
                    Log
                  </Button>
                </Box>
              </Box>
            );
          })}
        </Box>
      )}

      {artifactError && (
        <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0, color: "var(--danger)" }}>
          {artifactError}
        </Typography>
      )}

      {logRunId && logBusy && (
        <LoadingStatus component="p" className={styles.fieldHint} style={{ margin: 0 }}>
          Loading log…
        </LoadingStatus>
      )}

      {logRunId && !logBusy && logError && (
        <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0, color: "var(--danger)" }}>
          Could not load the log: {logError}{" "}
          <Button type="button" className={styles.linkButton} onClick={closeLog}>
            Dismiss
          </Button>
        </Typography>
      )}

      {logRunId && !logBusy && !logError && logText !== null && (
        <DocumentPreviewModal
          name={`Run log - ${workflowName}`}
          meta="Workflow run log"
          text={logText}
          downloadFileName={buildRunLogDownloadName(workflowName, logRunId)}
          onClose={closeLog}
        />
      )}
    </Box>
  );
}
