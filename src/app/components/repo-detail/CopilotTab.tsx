"use client";

import Box from "@mui/material/Box";
import FormLabel from "@mui/material/FormLabel";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";

import { formatRelative } from "../../utils/time";
import type { useCopilotTab } from "./useCopilotTab";
import styles from "../../page.module.css";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

type CopilotTabState = ReturnType<typeof useCopilotTab>;

export function CopilotTab({
  repoRef,
  copilot,
  openPrInPullsTab,
}: {
  repoRef: string;
  copilot: CopilotTabState;
  openPrInPullsTab: (n: number) => void;
}) {
  const {
    copilotTaskTitle,
    setCopilotTaskTitle,
    copilotTaskBody,
    setCopilotTaskBody,
    copilotBusy,
    copilotTaskMsg,
    copilotTasks,
    copilotTasksState,
    copilotLastLoaded,
    reloadCopilotTasks,
    handleCreateCopilotTask,
  } = copilot;

  return (
    <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-4)", marginTop: "var(--space-3)", alignItems: "flex-start", alignContent: "start" }}>
      <Box className={styles.ghPanel} style={{ flex: "1 1 320px", minWidth: 280 }}>
        <FormLabel className={styles.panelTitle} style={{ display: "block", marginBottom: "var(--space-2)" }}>
          Assign a Copilot coding agent
        </FormLabel>
        <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginTop: 0 }}>
          Describe a task. It is opened as an issue on {repoRef} and assigned to GitHub&apos;s Copilot coding
          agent, which works on it and opens a pull request.
        </Typography>
        <TextField
          size="small"
          fullWidth
          placeholder="Task title, e.g. Add input validation to the signup form"
          value={copilotTaskTitle}
          onChange={(e) => setCopilotTaskTitle(e.target.value)}
          disabled={copilotBusy}
          sx={{ marginBottom: "var(--space-2)" }}
        />
        <TextField
          size="small"
          fullWidth
          multiline
          minRows={4}
          placeholder="Details for Copilot (optional): acceptance criteria, files to touch, constraints…"
          value={copilotTaskBody}
          onChange={(e) => setCopilotTaskBody(e.target.value)}
          disabled={copilotBusy}
          sx={{ marginBottom: "var(--space-2)" }}
        />
        <Button
          variant="contained"
          size="small"
          disabled={copilotBusy || !copilotTaskTitle.trim()}
          onClick={handleCreateCopilotTask}
        >
          {copilotBusy ? "Assigning…" : "Assign to Copilot"}
        </Button>
        {copilotTaskMsg && (
          <Typography component="p" variant="inherit"
            className={copilotTaskMsg.kind === "error" ? styles.error : styles.fieldHint}
            style={{ marginTop: "var(--space-2)" }}
          >
            {copilotTaskMsg.text}
            {copilotTaskMsg.url && (
              <>
                {" "}
                <Link href={copilotTaskMsg.url} target="_blank" rel="noreferrer" style={{ color: "var(--accent-ink)" }}>
                  view the issue
                </Link>
              </>
            )}
          </Typography>
        )}
      </Box>

      <Box className={styles.ghPanel} style={{ flex: "1 1 320px", minWidth: 280 }}>
        <Box className={styles.ghPanelHead}>
          <FormLabel className={styles.panelTitle}>Copilot tasks</FormLabel>
          <Box className={styles.ghPanelHeadRight}>
            {copilotLastLoaded && (
              <Box component="span" style={{ fontSize: "var(--font-size-xs)", color: "var(--text-secondary)" }}>updated {formatRelative(copilotLastLoaded)}</Box>
            )}
            <Button variant="text" size="small" onClick={reloadCopilotTasks} disabled={copilotTasksState === "loading"}>
              Refresh
            </Button>
          </Box>
        </Box>
        {copilotTasksState === "loading" && copilotTasks.length === 0 && (
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", justifyContent: "center", gap: "var(--space-2)", padding: "var(--space-4)" }} role="status" aria-live="polite">
            <LoadingSpinner size={24} />
            <Box component="span" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>Loading Copilot tasks…</Box>
          </Box>
        )}
        {copilotTasksState === "error" && <Typography component="p" variant="inherit" className={styles.error}>Could not load Copilot tasks.</Typography>}
        {copilotTasksState === "idle" && copilotTasks.length === 0 && (
          <Typography component="p" variant="inherit" className={styles.fieldHint}>No Copilot tasks yet.</Typography>
        )}
        {copilotTasks.map((t) => {
          const pr = t.pr;
          const prBadge = pr
            ? pr.state === "MERGED"
              ? { label: "Merged", cls: styles.ghBadgeMerged }
              : pr.isDraft
                ? { label: "Draft", cls: styles.ghBadgeNeutral }
                : pr.state === "OPEN"
                  ? { label: "Open", cls: styles.ghBadgeSuccess }
                  : { label: "Closed", cls: styles.ghBadgeDanger }
            : null;
          const checks = pr?.checks;
          const checkBadge = checks
            ? checks === "SUCCESS"
              ? { label: "checks passing", cls: styles.ghBadgeSuccess }
              : checks === "FAILURE" || checks === "ERROR"
                ? { label: "checks failing", cls: styles.ghBadgeDanger }
                : { label: "checks running", cls: styles.ghBadgeWarning }
            : null;
          const review = pr?.reviewDecision;
          const reviewBadge =
            review === "APPROVED"
              ? { label: "approved", cls: styles.ghBadgeSuccess }
              : review === "CHANGES_REQUESTED"
                ? { label: "changes requested", cls: styles.ghBadgeWarning }
                : review === "REVIEW_REQUIRED"
                  ? { label: "review required", cls: styles.ghBadgeNeutral }
                  : null;
          return (
            <Box key={t.number} className={styles.ghRow}>
              <Box className={styles.ghRowTop}>
                <Box className={styles.ghRowTitle}>
                  <Link href={t.htmlUrl} target="_blank" rel="noreferrer" className={styles.ghRowNum}>
                    #{t.number}
                  </Link>
                  <Box component="span" style={{ marginLeft: "var(--space-2)" }} className={styles.ghRowName}>{t.title}</Box>
                </Box>
                <Box component="span" className={`${styles.ghBadge} ${t.state === "OPEN" ? styles.ghBadgeSuccess : styles.ghBadgeNeutral}`}>
                  {t.state.toLowerCase()}
                </Box>
              </Box>
              <Box className={styles.ghMeta}>
                opened {formatRelative(t.createdAt)}
                {t.updatedAt ? ` · updated ${formatRelative(t.updatedAt)}` : ""}
              </Box>
              {t.labels.length > 0 && (
                <Box className={styles.ghBadges}>
                  {t.labels.map((l) => (
                    <Box component="span" key={l} className={`${styles.ghBadge} ${styles.ghBadgeNeutral}`}>{l}</Box>
                  ))}
                </Box>
              )}
              {pr ? (
                <Box className={styles.ghBadges}>
                  <Button
                    type="button"
                    className={styles.linkButton}
                    onClick={() => openPrInPullsTab(pr.number)}
                    title="Review this pull request in the Pull requests tab"
                  >
                    PR #{pr.number}
                  </Button>
                  {prBadge && <Box component="span" className={`${styles.ghBadge} ${prBadge.cls}`}>{prBadge.label}</Box>}
                  {checkBadge && <Box component="span" className={`${styles.ghBadge} ${checkBadge.cls}`}>{checkBadge.label}</Box>}
                  {reviewBadge && <Box component="span" className={`${styles.ghBadge} ${reviewBadge.cls}`}>{reviewBadge.label}</Box>}
                  <Box component="span" className={styles.ghMeta}>
                    <Box component="span" style={{ color: "var(--success-ink)" }}>+{pr.additions}</Box>{" "}
                    <Box component="span" style={{ color: "var(--danger)" }}>-{pr.deletions}</Box> · {pr.changedFiles} file{pr.changedFiles === 1 ? "" : "s"}
                  </Box>
                  <Link href={pr.url} target="_blank" rel="noreferrer" className={styles.ghMeta}>
                    GitHub
                  </Link>
                </Box>
              ) : (
                <Box className={styles.ghMeta}>
                  {t.state === "OPEN" ? "No pull request yet — the agent may still be working." : "No pull request."}
                </Box>
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
