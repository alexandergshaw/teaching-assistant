"use client";

import Box from "@mui/material/Box";
import { useState } from "react";
import dynamic from "next/dynamic";
import { Button, TextField, MenuItem } from "@mui/material";
import styles from "../../page.module.css";
import { fetchSubmissionRepoAction, runSubmissionCodeAction } from "../../actions";
import type { CodeRunResult } from "@/lib/code-runner";
import { codeRunDisplay } from "@/lib/code-run-display";
import Typography from "@mui/material/Typography";
import type { SubmissionRepoFile } from "@/lib/submission-repo";
import { LoadingStatus } from "@/app/components/ui/AppLoading";

// Monaco (the VS Code editor) is client-only; load it lazily with SSR
// disabled, matching FilesTab's usage in src/app/components/repo-detail.
const MonacoFileEditor = dynamic(() => import("../MonacoFileEditor"), {
  ssr: false,
  loading: () => <LoadingStatus layout="block">Loading editor…</LoadingStatus>,
});

type LoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "loaded"; repo: string; ref: string; truncated: boolean; files: SubmissionRepoFile[] };

/**
 * Lets an instructor load and run a submitted GitHub repo from the drafted
 * grades page, on demand. Nothing here fetches automatically on render -
 * loading every draft's repo on page load would be slow and would hammer the
 * GitHub API - the instructor clicks "Load code" per submission they want to
 * inspect. The fetch and the run both go through server actions (they need
 * GITHUB_TOKEN / the sandbox's env vars, so neither can run in the browser).
 */
export default function SubmissionCodePanel({ submissionUrl }: { submissionUrl: string }) {
  const [state, setState] = useState<LoadState>({ status: "idle" });
  const [selectedPath, setSelectedPath] = useState<string>("");
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<CodeRunResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const load = async () => {
    setState({ status: "loading" });
    setRunResult(null);
    setRunError(null);
    try {
      const res = await fetchSubmissionRepoAction(submissionUrl);
      if ("error" in res) {
        setState({ status: "error", error: res.error });
        return;
      }
      setState({ status: "loaded", ...res });
      setSelectedPath(res.files[0]?.path ?? "");
    } catch (err) {
      setState({ status: "error", error: err instanceof Error ? err.message : "Could not load the repository." });
    }
  };

  const handleRun = async () => {
    if (state.status !== "loaded") return;
    setRunning(true);
    setRunError(null);
    setRunResult(null);
    try {
      const res = await runSubmissionCodeAction(
        state.files.map((f) => ({
          name: f.path.split("/").pop() || f.path,
          extension: f.path.includes(".") ? f.path.split(".").pop()!.toLowerCase() : "",
          previewContent: f.text,
        }))
      );
      if (!res) {
        setRunError(
          "No runnable code was recognized among the loaded files. The sandbox supports Python, JavaScript, TypeScript, Java, C, and C++ only."
        );
      } else {
        setRunResult(res);
      }
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "Run failed.");
    } finally {
      setRunning(false);
    }
  };

  if (state.status === "idle") {
    return (
      <Button variant="outlined" size="small" onClick={() => void load()}>
        Load code
      </Button>
    );
  }

  if (state.status === "loading") {
    return <LoadingStatus component="span" className={styles.fieldHint}>Loading code from GitHub…</LoadingStatus>;
  }

  if (state.status === "error") {
    return (
      <Box>
        <Box className={styles.error}>{state.error}</Box>
        <Button variant="outlined" size="small" onClick={() => void load()} style={{ marginTop: "var(--space-1)" }}>
          Try again
        </Button>
      </Box>
    );
  }

  const selectedFile = state.files.find((f) => f.path === selectedPath) ?? state.files[0];

  return (
    <Box>
      <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", marginBottom: "var(--space-2)" }}>
        <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeWarning}`}>
          Live from GitHub - may not be the code this draft was graded against
        </Box>
        <Box component="span" className={styles.fieldHint} style={{ margin: 0 }}>
          {state.repo} @ {state.ref.slice(0, 12)}
        </Box>
        {state.truncated && (
          <Box component="span" className={styles.fieldHint} style={{ margin: 0 }}>
            (repository trimmed to fit size limits)
          </Box>
        )}
      </Box>

      <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", marginBottom: "var(--space-2)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))" }}>
        <TextField
          select
          size="small"
          value={selectedPath}
          onChange={(e) => setSelectedPath(e.target.value)}
          sx={{ minWidth: 0, width: "100%" }}
        >
          {state.files.map((f) => (
            <MenuItem key={f.path} value={f.path}>
              {f.path}
            </MenuItem>
          ))}
        </TextField>
        <Button variant="contained" size="small" onClick={() => void handleRun()} loading={running} loadingPosition="start" disabled={running}>
          {running ? "Running…" : "Run"}
        </Button>
      </Box>

      {selectedFile && (
        <MonacoFileEditor
          path={selectedFile.path}
          value={selectedFile.text}
          onChange={() => {}}
          height={320}
          readOnly
        />
      )}

      {(runResult || runError) && (
        <Box style={{ marginTop: "var(--space-3)", borderTop: "1px solid var(--border-soft)", paddingTop: "var(--space-3)" }}>
          <Typography component="p" variant="inherit" className={styles.previewMeta}>
            Code execution{runResult && !runResult.error ? ` (${runResult.language})` : ""}
          </Typography>
          {runError ? (
            <Typography component="p" variant="inherit" className={styles.previewNotice}>{runError}</Typography>
          ) : runResult?.error ? (
            <Typography component="p" variant="inherit" className={styles.previewNotice}>The code runner could not execute this submission: {runResult.error}</Typography>
          ) : runResult ? (
            <>
              <Typography component="p" className={styles.previewMeta}>
                Ran without errors: {codeRunDisplay(runResult)?.detail}
              </Typography>
              {runResult.compileOutput && runResult.compileOutput.trim() && (
                <>
                  <Typography component="p" variant="inherit" className={styles.previewMeta}>Compiler output</Typography>
                  <Box component="pre" className={styles.previewContent}>{runResult.compileOutput}</Box>
                </>
              )}
              <Typography component="p" variant="inherit" className={styles.previewMeta}>Output (stdout)</Typography>
              <Box component="pre" className={styles.previewContent}>{runResult.stdout || "(none)"}</Box>
              {runResult.stderr && runResult.stderr.trim() && (
                <>
                  <Typography component="p" variant="inherit" className={styles.previewMeta}>Errors (stderr)</Typography>
                  <Box component="pre" className={styles.previewContent}>{runResult.stderr}</Box>
                </>
              )}
            </>
          ) : null}
        </Box>
      )}
    </Box>
  );
}
