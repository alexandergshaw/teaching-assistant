"use client";

import Box from "@mui/material/Box";
import FormLabel from "@mui/material/FormLabel";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";

import { getArtifactDownloadUrlAction, getRunLogsDownloadUrlAction } from "../../actions";
import type { useActionsTab } from "./useActionsTab";
import styles from "../../page.module.css";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

// Badge tone for a workflow run / job / step conclusion (or live status).
function conclusionBadge(conclusion: string | null, status: string): { label: string; cls: string } {
  const label = conclusion ?? status.replace(/_/g, " ");
  if (conclusion === "success") return { label, cls: styles.ghBadgeSuccess };
  if (conclusion === "failure" || conclusion === "cancelled" || conclusion === "startup_failure" || conclusion === "timed_out")
    return { label, cls: styles.ghBadgeDanger };
  if (!conclusion && (status === "in_progress" || status === "queued" || status === "waiting"))
    return { label, cls: styles.ghBadgeWarning };
  return { label, cls: styles.ghBadgeNeutral };
}

type ActionsTabState = ReturnType<typeof useActionsTab>;

export function ActionsTab({ repoRef, branch, actions }: { repoRef: string; branch: string; actions: ActionsTabState }) {
  const {
    workflows,
    runs,
    actionsState,
    actionsError,
    actionsMsg,
    dispatchingId,
    runBusyId,
    expandedRun,
    jobsByRun,
    jobsLoadingRun,
    filterWorkflowId,
    setFilterWorkflowId,
    filterStatus,
    setFilterStatus,
    artifactsByRun,
    artifactsLoadingRun,
    expandedArtifactsRun,
    pendingByRun,
    dispatchWorkflowId,
    setDispatchWorkflowId,
    dispatchInputs,
    setDispatchInputs,
    dispatchBusy,
    showRunWithInputs,
    setShowRunWithInputs,
    reloadRuns,
    handleDispatchWithInputs,
    handleRerunFailed,
    toggleArtifacts,
    openDownload,
    handleToggleWorkflow,
    loadPending,
    handleReview,
    handleDispatch,
    handleRerun,
    handleCancel,
    toggleJobs,
  } = actions;

  return (
    <Box style={{ display: "grid", alignContent: "start", gridAutoFlow: "row", gap: "var(--space-4)", marginTop: "var(--space-3)" }}>
      <Box className={styles.ghPanel}>
        <FormLabel className={styles.panelTitle} style={{ display: "block", marginBottom: "var(--space-3)" }}>Workflows</FormLabel>
        {actionsState === "loading" && (
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", justifyContent: "center", gap: "var(--space-2)", padding: "var(--space-4)" }} role="status" aria-live="polite">
            <LoadingSpinner size={24} />
            <Box component="span" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>Loading workflows…</Box>
          </Box>
        )}
        {actionsState === "error" && <Typography component="p" variant="inherit" className={styles.error}>{actionsError}</Typography>}
        {actionsState === "idle" && workflows.length === 0 && <Typography component="p" variant="inherit" className={styles.fieldHint}>No workflows found.</Typography>}
        {actionsState === "idle" &&
          workflows.map((w) => (
            <Box key={w.id} className={styles.ghRow}>
              <Box className={styles.ghRowTop}>
                <Box className={styles.ghRowTitle}>
                  <Box component="span" className={styles.ghRowName}>{w.name}</Box>
                  <Box component="span" className={`${styles.ghBadge} ${w.state === "active" ? styles.ghBadgeSuccess : styles.ghBadgeNeutral}`} style={{ marginLeft: "var(--space-2)" }}>
                    {w.state.replace(/_/g, " ")}
                  </Box>
                  <Box className={`${styles.ghMeta} ${styles.ghMetaMono}`} style={{ marginTop: "var(--space-1)" }}>{w.path}</Box>
                </Box>
                <Box className={styles.ghActions}>
                  <Button variant="text" size="small" onClick={() => handleToggleWorkflow(w, w.state !== "active")}>
                    {w.state === "active" ? "Disable" : "Enable"}
                  </Button>
                  <Button variant="outlined" size="small" loading={dispatchingId === w.id} loadingPosition="start" disabled={dispatchingId === w.id || w.state !== "active"} onClick={() => handleDispatch(w)}>
                    {dispatchingId === w.id ? "Running…" : `Run on ${branch}`}
                  </Button>
                </Box>
              </Box>
            </Box>
          ))}

        <Box style={{ marginTop: "var(--space-2)" }}>
          <Button variant="text" size="small" onClick={() => setShowRunWithInputs((v) => !v)}>
            {showRunWithInputs ? "Hide run with inputs" : "Run a workflow with inputs"}
          </Button>
        </Box>
        {showRunWithInputs && (
          <Box className={`${styles.ghPanel} ${styles.ghPanelStack}`} style={{ marginTop: "var(--space-2)" }}>
            <TextField select size="small" label="Workflow" value={dispatchWorkflowId} onChange={(e) => setDispatchWorkflowId(e.target.value)} sx={{ maxWidth: 320 }} slotProps={{ inputLabel: { shrink: true } }}>
              {workflows.map((w) => (
                <MenuItem key={w.id} value={String(w.id)}>{w.name}</MenuItem>
              ))}
            </TextField>
            {dispatchInputs.map((inp, i) => (
              <Box key={i} style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignContent: "start" }}>
                <TextField size="small" placeholder="input name" value={inp.key} onChange={(e) => setDispatchInputs((rows) => rows.map((r, j) => (j === i ? { ...r, key: e.target.value } : r)))} />
                <TextField size="small" placeholder="value" value={inp.value} onChange={(e) => setDispatchInputs((rows) => rows.map((r, j) => (j === i ? { ...r, value: e.target.value } : r)))} />
                <Button variant="text" size="small" color="error" onClick={() => setDispatchInputs((rows) => rows.filter((_, j) => j !== i))}>Remove</Button>
              </Box>
            ))}
            <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)" }}>
              <Button variant="text" size="small" onClick={() => setDispatchInputs((rows) => [...rows, { key: "", value: "" }])}>Add input</Button>
              <Button variant="contained" size="small" loading={dispatchBusy} loadingPosition="start" disabled={dispatchBusy || !dispatchWorkflowId} onClick={handleDispatchWithInputs}>
                {dispatchBusy ? "Running…" : `Run on ${branch}`}
              </Button>
            </Box>
          </Box>
        )}
        {actionsMsg && (
          <Typography component="p" variant="inherit" style={{ marginTop: "var(--space-3)", fontSize: "var(--font-size-md)", color: actionsMsg.startsWith("Error:") ? "var(--danger)" : "var(--text-secondary)" }}>{actionsMsg}</Typography>
        )}
      </Box>

      <Box className={styles.ghPanel}>
        <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-3)", gap: "var(--space-2)", alignContent: "start" }}>
          <FormLabel className={styles.panelTitle}>Runs</FormLabel>
          <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", alignContent: "start" }}>
            <TextField select size="small" label="Workflow" value={filterWorkflowId} onChange={(e) => setFilterWorkflowId(e.target.value)} sx={{ minWidth: 150 }} slotProps={{ inputLabel: { shrink: true } }}>
              <MenuItem value="">All workflows</MenuItem>
              {workflows.map((w) => (
                <MenuItem key={w.id} value={String(w.id)}>{w.name}</MenuItem>
              ))}
            </TextField>
            <TextField select size="small" label="Status" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} sx={{ minWidth: 130 }} slotProps={{ inputLabel: { shrink: true } }}>
              <MenuItem value="">All</MenuItem>
              <MenuItem value="queued">Queued</MenuItem>
              <MenuItem value="in_progress">In progress</MenuItem>
              <MenuItem value="completed">Completed</MenuItem>
              <MenuItem value="success">Success</MenuItem>
              <MenuItem value="failure">Failure</MenuItem>
              <MenuItem value="cancelled">Cancelled</MenuItem>
              <MenuItem value="waiting">Waiting</MenuItem>
            </TextField>
            <Button variant="text" size="small" onClick={reloadRuns}>Refresh</Button>
          </Box>
        </Box>
        {actionsState === "loading" && (
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", justifyContent: "center", gap: "var(--space-2)", padding: "var(--space-4)" }} role="status" aria-live="polite">
            <LoadingSpinner size={24} />
            <Box component="span" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>Loading runs…</Box>
          </Box>
        )}
        {runs.length === 0 && actionsState === "idle" && <Typography component="p" variant="inherit" className={styles.fieldHint}>No runs match.</Typography>}
        {runs.map((run) => {
          const dur =
            run.runStartedAt && run.updatedAt
              ? Math.max(0, Math.round((new Date(run.updatedAt).getTime() - new Date(run.runStartedAt).getTime()) / 1000))
              : null;
          const durLabel = dur == null ? "" : dur >= 60 ? `${Math.floor(dur / 60)}m ${dur % 60}s` : `${dur}s`;
          const pending = pendingByRun[run.id];
          const runBadge = conclusionBadge(run.conclusion, run.status);
          return (
            <Box key={run.id} className={styles.ghRow}>
              <Box className={styles.ghRowTop}>
                <Box className={styles.ghRowTitle}>
                  <Box component="span" className={styles.ghRowName}>
                    {run.displayTitle || run.name} <Box component="span" className={styles.ghMeta}>#{run.runNumber}</Box>
                  </Box>
                  <Box component="span" className={`${styles.ghBadge} ${runBadge.cls}`} style={{ marginLeft: "var(--space-2)" }}>{runBadge.label}</Box>
                  <Box className={styles.ghMetaRow} style={{ marginTop: "var(--space-1)" }}>
                    <Box component="span" className={styles.ghMetaMono}>{run.headBranch}</Box>
                    {run.event && <Box component="span">{run.event}</Box>}
                    {run.actor && <Box component="span">{run.actor}</Box>}
                    {durLabel && <Box component="span">{durLabel}</Box>}
                    <Box component="span">{new Date(run.createdAt).toLocaleString()}</Box>
                    <Link href={run.htmlUrl} target="_blank" rel="noreferrer" style={{ color: "var(--accent-ink)", textDecoration: "none" }}>open</Link>
                  </Box>
                </Box>
                <Box className={styles.ghActions}>
                  <Button variant="text" size="small" onClick={() => toggleJobs(run.id)}>{expandedRun === run.id ? "Hide jobs" : "Jobs"}</Button>
                  <Button variant="text" size="small" onClick={() => toggleArtifacts(run.id)}>{expandedArtifactsRun === run.id ? "Hide artifacts" : "Artifacts"}</Button>
                  <Button variant="text" size="small" onClick={() => openDownload(getRunLogsDownloadUrlAction(repoRef, run.id))}>Logs</Button>
                  {run.status !== "completed" ? (
                    <>
                      <Button variant="text" size="small" onClick={() => loadPending(run.id)}>Approvals</Button>
                      <Button variant="outlined" size="small" color="error" disabled={runBusyId === run.id} onClick={() => handleCancel(run.id)}>Cancel</Button>
                    </>
                  ) : (
                    <>
                      <Button variant="outlined" size="small" disabled={runBusyId === run.id} onClick={() => handleRerun(run.id)}>Re-run</Button>
                      <Button variant="outlined" size="small" disabled={runBusyId === run.id} onClick={() => handleRerunFailed(run.id)}>Re-run failed</Button>
                    </>
                  )}
                </Box>
              </Box>

              {pending && pending.length > 0 && (
                <Box className={styles.ghSubList}>
                  <Box component="span" className={styles.ghMeta}>Waiting on: {pending.map((d) => d.environmentName).join(", ")}</Box>
                  <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)" }}>
                    <Button variant="contained" size="small" disabled={runBusyId === run.id} onClick={() => handleReview(run.id, pending.map((d) => d.environmentId), "approved")}>Approve</Button>
                    <Button variant="outlined" size="small" color="error" disabled={runBusyId === run.id} onClick={() => handleReview(run.id, pending.map((d) => d.environmentId), "rejected")}>Reject</Button>
                  </Box>
                </Box>
              )}

              {expandedRun === run.id && (
                <Box className={styles.ghSubList}>
                  {jobsLoadingRun === run.id && (
                    <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-2)", padding: "var(--space-2)" }} role="status" aria-live="polite">
                      <LoadingSpinner size={20} />
                      <Box component="span" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>Loading jobs…</Box>
                    </Box>
                  )}
                  {jobsByRun[run.id] &&
                    jobsByRun[run.id].map((job) => {
                      const jobBadge = conclusionBadge(job.conclusion, job.status);
                      return (
                        <Box key={job.id} style={{ fontSize: "var(--font-size-md)" }}>
                          <Box className={styles.ghBadges}>
                            <Box component="span" className={styles.ghRowName} style={{ fontSize: "var(--font-size-md)" }}>{job.name}</Box>
                            <Box component="span" className={`${styles.ghBadge} ${jobBadge.cls}`}>{jobBadge.label}</Box>
                            {job.htmlUrl && <Link href={job.htmlUrl} target="_blank" rel="noreferrer" style={{ color: "var(--accent-ink)", fontSize: "var(--font-size-xs)" }}>view</Link>}
                          </Box>
                          {job.steps.length > 0 && (
                            <Box className={styles.ghSubList} style={{ gap: "var(--space-1)" }}>
                              {job.steps.map((s) => {
                                const stepBadge = conclusionBadge(s.conclusion, s.status);
                                return (
                                  <Box key={s.number} className={styles.ghMetaRow}>
                                    <Box component="span">{s.name}</Box>
                                    <Box component="span" className={`${styles.ghBadge} ${stepBadge.cls}`}>{stepBadge.label}</Box>
                                  </Box>
                                );
                              })}
                            </Box>
                          )}
                        </Box>
                      );
                    })}
                </Box>
              )}

              {expandedArtifactsRun === run.id && (
                <Box className={styles.ghSubList}>
                  {artifactsLoadingRun === run.id && (
                    <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-2)", padding: "var(--space-2)" }} role="status" aria-live="polite">
                      <LoadingSpinner size={20} />
                      <Box component="span" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>Loading artifacts…</Box>
                    </Box>
                  )}
                  {artifactsByRun[run.id] && artifactsByRun[run.id].length === 0 && <Typography component="p" variant="inherit" className={styles.fieldHint}>No artifacts.</Typography>}
                  {artifactsByRun[run.id] &&
                    artifactsByRun[run.id].map((a) => (
                      <Box key={a.id} style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-2)", fontSize: "var(--font-size-md)" }}>
                        <Box component="span" style={{ flex: 1, minWidth: 0 }} className={styles.ghRowName}>{a.name}</Box>
                        <Box component="span" className={styles.ghMeta}>{Math.round(a.sizeInBytes / 1024)} KB</Box>
                        {a.expired ? (
                          <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeNeutral}`}>expired</Box>
                        ) : (
                          <Button variant="text" size="small" onClick={() => openDownload(getArtifactDownloadUrlAction(repoRef, a.id))}>Download</Button>
                        )}
                      </Box>
                    ))}
                </Box>
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
