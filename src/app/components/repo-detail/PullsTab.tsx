"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import Link from "@mui/material/Link";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";

import Typeahead from "../ui/Typeahead";
import { submitOnEnter } from "../ui/submitOnEnter";
import type { PullRequestReviewInfo } from "@/lib/github";
import type { usePullsTab } from "./usePullsTab";
import styles from "../../page.module.css";
import AppDisclosure from "@/app/components/ui/AppDisclosure";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

// The effective (latest) review per reviewer, ignoring plain comments.
function latestReviews(list: PullRequestReviewInfo[]): PullRequestReviewInfo[] {
  const byUser = new Map<string, PullRequestReviewInfo>();
  for (const rv of list) {
    if (rv.state === "COMMENTED" || rv.state === "PENDING") continue;
    byUser.set(rv.user, rv);
  }
  return [...byUser.values()];
}

// Colour a unified-diff line by its leading marker.
function diffLineClass(line: string): string {
  return line.startsWith("@@")
    ? styles.prDiffHunk
    : line.startsWith("+")
      ? styles.prDiffAdd
      : line.startsWith("-")
        ? styles.prDiffDel
        : styles.prDiffCtx;
}

type PullsTabState = ReturnType<typeof usePullsTab>;

export function PullsTab({
  branch,
  branches,
  defaultBranch,
  attentionPrs,
  pullsTab,
}: {
  branch: string;
  branches: string[];
  defaultBranch: string;
  attentionPrs: number;
  pullsTab: PullsTabState;
}) {
  const {
    prState,
    setPrState,
    pulls,
    pullsState,
    pullsError,
    prTitle,
    setPrTitle,
    prHead,
    setPrHead,
    prBase,
    setPrBase,
    prBody,
    setPrBody,
    prBusy,
    prMsg,
    mergeMethod,
    setMergeMethod,
    mergingPr,
    reviewsByPr,
    expandedPr,
    filesByPr,
    filesLoadingPr,
    reviewingPr,
    approveMergingPr,
    handleCreatePr,
    handleMerge,
    handleApproveAndMerge,
    handleReviewPr,
    togglePrFiles,
  } = pullsTab;

  return (
    <Box style={{ display: "grid", alignContent: "start", gridAutoFlow: "row", gap: "var(--space-4)", marginTop: "var(--space-3)" }}>
      <AppDisclosure className={styles.adaptDisclosure} style={{ marginTop: 0 }} summary={<>Open a pull request</>}>

        <Box className={styles.adaptDisclosureBody}>
        <TextField
          size="small"
          fullWidth
          placeholder="Title"
          value={prTitle}
          onChange={(e) => setPrTitle(e.target.value)}
          onKeyDown={submitOnEnter(handleCreatePr)}
          disabled={prBusy}
          sx={{ marginBottom: "var(--space-2)" }}
        />
        <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", marginBottom: "var(--space-2)", alignContent: "start" }}>
          <Box style={{ minWidth: 180 }}>
            <Typeahead
              options={branches.map((b) => ({ value: b, label: b }))}
              value={prHead || branch}
              onChange={(v) => setPrHead(v)}
              placeholder="head (compare)"
            />
          </Box>
          <Box component="span" style={{ fontSize: "var(--font-size-md)" }}>into</Box>
          <Box style={{ minWidth: 180 }}>
            <Typeahead
              options={branches.map((b) => ({ value: b, label: b }))}
              value={prBase || defaultBranch}
              onChange={(v) => setPrBase(v)}
              placeholder="base"
            />
          </Box>
        </Box>
        <TextField
          size="small"
          fullWidth
          multiline
          minRows={3}
          placeholder="Description (optional)"
          value={prBody}
          onChange={(e) => setPrBody(e.target.value)}
          disabled={prBusy}
          sx={{ marginBottom: "var(--space-2)" }}
        />
        <Button
          variant="contained"
          size="small"
          loading={prBusy}
          loadingPosition="start"
          disabled={prBusy || !prTitle.trim()}
          onClick={handleCreatePr}
        >
          {prBusy ? "Opening…" : "Create pull request"}
        </Button>
        </Box>
      </AppDisclosure>

      {prMsg && (
        <Typography component="p" variant="inherit"
          style={{
            margin: 0,
            fontSize: "var(--font-size-md)",
            color: prMsg.startsWith("Error") ? "var(--danger)" : "var(--success-ink)",
          }}
        >
          {prMsg}
        </Typography>
      )}

      <Box className={styles.ghPanel}>
        <Box className={styles.ghPanelHead}>
          <FormLabel className={styles.panelTitle}>
            Pull requests
            {attentionPrs > 0 && <Box component="span" className={styles.navBadge} style={{ marginLeft: "var(--space-2)" }}>{attentionPrs}</Box>}
          </FormLabel>
          <TextField
            select
            size="small"
            value={prState}
            onChange={(e) => setPrState(e.target.value as "open" | "closed" | "all")}
            sx={{ minWidth: 120 }}
          >
            <MenuItem value="open">Open</MenuItem>
            <MenuItem value="closed">Closed</MenuItem>
            <MenuItem value="all">All</MenuItem>
          </TextField>
        </Box>

        {pullsState === "loading" && (
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", justifyContent: "center", gap: "var(--space-2)", padding: "var(--space-4)" }} role="status" aria-live="polite">
            <LoadingSpinner size={24} />
            <Box component="span" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>Loading pull requests…</Box>
          </Box>
        )}
        {pullsState === "error" && <Typography component="p" variant="inherit" className={styles.error}>{pullsError}</Typography>}
        {pullsState === "idle" && pulls.length === 0 && (
          <Typography component="p" variant="inherit" className={styles.fieldHint}>No pull requests.</Typography>
        )}
        {pullsState === "idle" &&
          pulls.map((p) => {
            const reviews = latestReviews(reviewsByPr[p.number] ?? []);
            const approvedBy = reviews.filter((rv) => rv.state === "APPROVED").map((rv) => rv.user);
            const changesBy = reviews.filter((rv) => rv.state === "CHANGES_REQUESTED").map((rv) => rv.user);
            const isOpen = p.state.toLowerCase() === "open";
            const files = filesByPr[p.number];
            return (
              <Box key={p.number} id={`pr-row-${p.number}`} className={styles.ghRow}>
                <Box className={styles.ghRowTop}>
                  <Box className={styles.ghRowTitle}>
                    <Box>
                      <Link href={p.htmlUrl} target="_blank" rel="noreferrer" className={styles.ghRowNum}>
                        #{p.number}
                      </Link>
                      <Box component="span" style={{ marginLeft: "var(--space-2)" }} className={styles.ghRowName}>{p.title}</Box>
                    </Box>
                    <Box className={`${styles.ghMeta} ${styles.ghMetaMono}`} style={{ marginTop: "var(--space-1)" }}>
                      {p.head} → {p.base}
                      {p.user ? ` · ${p.user}` : ""}
                    </Box>
                    <Box className={styles.ghBadges} style={{ marginTop: "var(--space-2)" }}>
                      <Box component="span" className={`${styles.ghBadge} ${p.draft ? styles.ghBadgeNeutral : isOpen ? styles.ghBadgeSuccess : styles.ghBadgeNeutral}`}>
                        {p.draft ? "Draft" : isOpen ? "Open" : "Closed"}
                      </Box>
                      {approvedBy.length > 0 && (
                        <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeSuccess}`}>
                          <Box component="span" className={styles.ghDot} />
                          Approved by {approvedBy.join(", ")}
                        </Box>
                      )}
                      {changesBy.length > 0 && (
                        <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeWarning}`}>
                          <Box component="span" className={styles.ghDot} />
                          Changes requested by {changesBy.join(", ")}
                        </Box>
                      )}
                      {isOpen && !p.draft && approvedBy.length === 0 && changesBy.length === 0 && (
                        <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeNeutral}`}>No reviews yet</Box>
                      )}
                    </Box>
                  </Box>
                  <Box className={styles.ghActions}>
                    <Button variant="text" size="small" onClick={() => togglePrFiles(p.number)}>
                      {expandedPr === p.number ? "Hide changes" : "View changes"}
                    </Button>
                    {isOpen && !p.draft && (
                      <>
                        <Button
                          variant="outlined"
                          size="small"
                          color="success"
                          disabled={reviewingPr === p.number || approveMergingPr === p.number}
                          onClick={() => handleReviewPr(p.number, "APPROVE")}
                        >
                          {reviewingPr === p.number ? "Working…" : "Approve"}
                        </Button>
                        <Button
                          variant="text"
                          size="small"
                          color="warning"
                          disabled={reviewingPr === p.number || approveMergingPr === p.number}
                          onClick={() => handleReviewPr(p.number, "REQUEST_CHANGES")}
                        >
                          Request changes
                        </Button>
                        <TextField
                          select
                          size="small"
                          value={mergeMethod[p.number] ?? "merge"}
                          onChange={(e) =>
                            setMergeMethod((m) => ({ ...m, [p.number]: e.target.value as "merge" | "squash" | "rebase" }))
                          }
                          sx={{ minWidth: 100 }}
                        >
                          <MenuItem value="merge">Merge</MenuItem>
                          <MenuItem value="squash">Squash</MenuItem>
                          <MenuItem value="rebase">Rebase</MenuItem>
                        </TextField>
                        <Button
                          variant="contained"
                          size="small"
                          color="success"
                          disabled={approveMergingPr === p.number || mergingPr === p.number || reviewingPr === p.number}
                          onClick={() => handleApproveAndMerge(p.number)}
                        >
                          {approveMergingPr === p.number ? "Working…" : "Approve & merge"}
                        </Button>
                        <Button
                          variant="outlined"
                          size="small"
                          disabled={mergingPr === p.number || approveMergingPr === p.number}
                          onClick={() => handleMerge(p.number)}
                        >
                          {mergingPr === p.number ? "Merging…" : "Merge"}
                        </Button>
                      </>
                    )}
                  </Box>
                </Box>

                {expandedPr === p.number && (
                  <Box style={{ marginTop: "var(--space-2)" }}>
                    {filesLoadingPr === p.number && (
                      <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-2)", padding: "var(--space-3)" }} role="status" aria-live="polite">
                        <LoadingSpinner size={20} />
                        <Box component="span" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>Loading file changes…</Box>
                      </Box>
                    )}
                    {files && files.length === 0 && <Typography component="p" variant="inherit" className={styles.fieldHint}>No file changes.</Typography>}
                    {files &&
                      files.map((f) => (
                        <Box key={f.filename} className={styles.prFile}>
                          <Box className={styles.prFileHead}>
                            <Box component="span" className={styles.prFileName}>{f.filename}</Box>
                            <Box component="span" className={styles.prFileStat}>
                              <Box component="span" style={{ color: "var(--success-ink)" }}>+{f.additions}</Box>{" "}
                              <Box component="span" style={{ color: "var(--danger)" }}>-{f.deletions}</Box>{" "}
                              <Box component="span" style={{ color: "var(--text-secondary)" }}>{f.status}</Box>
                            </Box>
                          </Box>
                          {f.patch ? (
                            <Box component="pre" className={styles.prDiff}>
                              {f.patch.split("\n").map((line, i) => (
                                <Box key={i} className={diffLineClass(line)}>
                                  {line || " "}
                                </Box>
                              ))}
                            </Box>
                          ) : (
                            <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: "var(--space-1) var(--space-2)" }}>
                              No inline diff (binary or too large).
                            </Typography>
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
