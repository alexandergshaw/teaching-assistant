"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import { Button, Checkbox, MenuItem, TextField } from "@mui/material";
import styles from "../../../page.module.css";
import type { PrMatch } from "../hooks/useMergePullRequests";

interface MergePullRequestsSectionProps {
  selectedReposSize: number;
  prTitleFilter: string;
  onPrTitleFilterChange: (value: string) => void;
  prAuthorFilter: string;
  onPrAuthorFilterChange: (value: string) => void;
  prBranchFilter: string;
  onPrBranchFilterChange: (value: string) => void;
  mergeMethod: "merge" | "squash" | "rebase";
  onMergeMethodChange: (method: "merge" | "squash" | "rebase") => void;
  prMatches: PrMatch[];
  onPrMatchesChange: (matches: PrMatch[]) => void;
  prPreviewing: boolean;
  prMerging: boolean;
  mergeConfirm: boolean;
  onSetMergeConfirm: (confirm: boolean) => void;
  mergeSummary: string | null;
  includedCount: number;
  onPreviewPrs: () => void;
  onCancelPreview: () => void;
  onMergePrs: () => void;
  onCancelMerge: () => void;
}

export function MergePullRequestsSection({
  selectedReposSize,
  prTitleFilter,
  onPrTitleFilterChange,
  prAuthorFilter,
  onPrAuthorFilterChange,
  prBranchFilter,
  onPrBranchFilterChange,
  mergeMethod,
  onMergeMethodChange,
  prMatches,
  onPrMatchesChange,
  prPreviewing,
  prMerging,
  mergeConfirm,
  onSetMergeConfirm,
  mergeSummary,
  includedCount,
  onPreviewPrs,
  onCancelPreview,
  onMergePrs,
  onCancelMerge,
}: MergePullRequestsSectionProps) {
  return (
    <Box>
      <Typography component="h3" variant="h6" style={{ margin: "0 0 var(--space-3)" }}>Merge pull requests</Typography>

      <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-3)", marginBottom: "var(--space-3)", alignContent: "start" }}>
        <TextField
          size="small"
          label="Title contains"
          placeholder="e.g. fix"
          value={prTitleFilter}
          onChange={(e) => onPrTitleFilterChange(e.target.value)}
          disabled={prPreviewing || prMerging}
          sx={{ flex: 1, minWidth: 150 }}
        />
        <TextField
          size="small"
          label="Author contains"
          placeholder="e.g. copilot"
          value={prAuthorFilter}
          onChange={(e) => onPrAuthorFilterChange(e.target.value)}
          disabled={prPreviewing || prMerging}
          sx={{ flex: 1, minWidth: 150 }}
        />
        <TextField
          size="small"
          label="Branch contains"
          placeholder="e.g. main"
          value={prBranchFilter}
          onChange={(e) => onPrBranchFilterChange(e.target.value)}
          disabled={prPreviewing || prMerging}
          sx={{ flex: 1, minWidth: 150 }}
        />
        <TextField
          select
          size="small"
          label="Merge method"
          value={mergeMethod}
          onChange={(e) => onMergeMethodChange(e.target.value as "merge" | "squash" | "rebase")}
          disabled={prPreviewing || prMerging}
          sx={{ minWidth: 140 }}
        >
          <MenuItem value="merge">Merge</MenuItem>
          <MenuItem value="squash">Squash</MenuItem>
          <MenuItem value="rebase">Rebase</MenuItem>
        </TextField>
      </Box>

      <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginBottom: "var(--space-3)" }}>
        Draft pull requests (for example from Copilot agents) are listed too - merging marks them ready for review first.
      </Typography>

      <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)", marginBottom: "var(--space-3)" }}>
        <Button
          type="button"
          variant="outlined"
          size="small"
          disabled={prPreviewing || prMerging || selectedReposSize === 0}
          onClick={onPreviewPrs}
        >
          Preview open PRs
        </Button>
        {prPreviewing && (
          <Button type="button" variant="outlined" size="small" color="error" onClick={onCancelPreview}>
            Cancel
          </Button>
        )}
      </Box>

      {prMatches.length > 0 && (
        <Box style={{ marginBottom: "var(--space-3)" }}>
          <Box
            style={{
              maxHeight: 300,
              overflowY: "auto",
              border: "1px solid var(--field-border)",
              borderRadius: "var(--radius-xs)",
              padding: "var(--space-2)",
            }}
          >
            {prMatches.map((match) => (
              <Box
                key={`${match.repo}-${match.pr.number}`}
                style={{
                  display: "grid", gridAutoFlow: "column", alignContent: "start",
                  alignItems: "center",
                  gap: "var(--space-2)",
                  fontSize: "var(--font-size-md)",
                  marginBottom: "var(--space-2)",
                  paddingBottom: "var(--space-2)",
                  borderBottom: "1px solid var(--field-border)",
                }}
              >
                <Checkbox
                  size="small"
                  checked={match.include}
                  onChange={(e) =>
                    onPrMatchesChange(
                      prMatches.map((m) =>
                        m.repo === match.repo && m.pr.number === match.pr.number
                          ? { ...m, include: e.target.checked }
                          : m
                      )
                    )
                  }
                  disabled={prMerging}
                />
                <Box component="span" style={{ flex: 1, fontFamily: "monospace", color: "var(--text-secondary)" }}>
                  {match.repo}
                </Box>
                <Link
                  href={match.pr.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    color: "var(--accent-ink)",
                    textDecoration: "none",
                    fontWeight: 600,
                    flex: 2,
                  }}
                >
                  #{match.pr.number} {match.pr.title}
                </Link>
                {match.pr.draft && (
                  <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeNeutral}`} style={{ whiteSpace: "nowrap" }}>
                    Draft
                  </Box>
                )}
                {match.mergeOutcome === "merged" && (
                  <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeMerged}`} style={{ whiteSpace: "nowrap" }}>
                    Merged
                  </Box>
                )}
                {match.mergeOutcome === "failed" && (
                  <Box component="span"
                    className={`${styles.ghBadge} ${styles.ghBadgeDanger}`}
                    style={{ whiteSpace: "nowrap" }}
                    title={match.mergeError}
                  >
                    Merge failed
                  </Box>
                )}
                {match.mergeOutcome === "failed" && match.mergeError && (
                  <Box component="span" style={{ fontSize: "var(--font-size-xs)", color: "var(--text-secondary)" }} title={match.mergeError}>
                    {match.mergeError.split("\n")[0].slice(0, 60)}
                  </Box>
                )}
                <Box component="span" style={{ fontSize: "var(--font-size-xs)", color: "var(--text-secondary)", whiteSpace: "nowrap" }}>
                  {match.pr.user} ({match.pr.head} → {match.pr.base})
                </Box>
              </Box>
            ))}
          </Box>
        </Box>
      )}

      {prMatches.length === 0 && (
        <Typography component="p" variant="inherit" className={styles.fieldHint}>
          {prPreviewing ? "Loading pull requests…" : "No matching open pull requests."}
        </Typography>
      )}

      {prMatches.length > 0 && (
        <>
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)" }}>
            <Button
              type="button"
              variant="contained"
              size="small"
              color={mergeConfirm ? "error" : "primary"}
              disabled={prMerging || includedCount === 0}
              onClick={onMergePrs}
            >
              {mergeConfirm
                ? `Confirm merge ${includedCount} PR${includedCount !== 1 ? "s" : ""}`
                : `Merge ${includedCount} selected PR${includedCount !== 1 ? "s" : ""}`}
            </Button>
            {prMerging && (
              <Button type="button" variant="outlined" size="small" color="error" onClick={onCancelMerge}>
                Cancel
              </Button>
            )}
            {mergeConfirm && (
              <Button
                type="button"
                variant="outlined"
                size="small"
                onClick={() => onSetMergeConfirm(false)}
                disabled={prMerging}
              >
                Cancel confirm
              </Button>
            )}
          </Box>
          {mergeSummary && (
            <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginTop: "var(--space-2)" }}>
              {mergeSummary}
            </Typography>
          )}
        </>
      )}
    </Box>
  );
}
