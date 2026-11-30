"use client";

import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import FormLabel from "@mui/material/FormLabel";
import { useState } from "react";
import {
  getAssignmentSyncStateAction,
  syncAssignmentToRepoAction,
  syncAssignmentFromRepoAction,
} from "../actions";
import GithubRepoPicker from "./GithubRepoPicker";
import { submitOnEnter } from "./ui/submitOnEnter";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import styles from "../page.module.css";

type Loaded = { title: string; canvasMarkdown: string; repoMarkdown: string | null; path: string };

/**
 * Keep a Canvas assignment's instructions and a repo file in sync. Paste an
 * assignment URL, pick a repo, load both sides, then push Canvas -> repo
 * (Markdown) or pull repo -> Canvas (HTML). One canonical file, explicit
 * direction — no silent merge.
 */
export default function GithubSyncPanel({ acronym }: { acronym?: string }) {
  const [assignmentUrl, setAssignmentUrl] = useState("");
  const [repoRef, setRepoRef] = useState("");
  const [branch, setBranch] = useState("");
  const [path, setPath] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState<"" | "load" | "push" | "pull">("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = async () => {
    setBusy("load");
    setError(null);
    setNote(null);
    setLoaded(null);
    const r = await getAssignmentSyncStateAction(assignmentUrl.trim(), repoRef.trim(), path, acronym, branch || undefined);
    setBusy("");
    if ("error" in r) {
      setError(r.error);
      return;
    }
    setLoaded(r);
    setPath(r.path);
  };

  const push = async () => {
    setBusy("push");
    setError(null);
    setNote(null);
    const r = await syncAssignmentToRepoAction(assignmentUrl.trim(), repoRef.trim(), path, acronym, branch || undefined);
    setBusy("");
    if ("error" in r) setError(r.error);
    else {
      setNote(`Pushed Canvas instructions to ${r.path}.`);
      void load();
    }
  };

  const pull = async () => {
    setBusy("pull");
    setError(null);
    setNote(null);
    const r = await syncAssignmentFromRepoAction(assignmentUrl.trim(), repoRef.trim(), path, acronym, branch || undefined);
    setBusy("");
    if ("error" in r) setError(r.error);
    else {
      setNote("Updated the Canvas assignment from the repo file.");
      void load();
    }
  };

  const ready = !!assignmentUrl.trim() && !!repoRef.trim();

  return (
    <>
      <Typography component="p" variant="inherit" style={{ marginTop: 0, color: "var(--text-secondary)", lineHeight: "var(--line-normal)" }}>
        Keep an assignment&apos;s instructions in sync between Canvas and a repo file. Load both sides, then push
        Canvas to the repo (as Markdown) or pull the repo file into Canvas.
      </Typography>

      <Box className={styles.field}>
        <FormLabel>Canvas assignment URL</FormLabel>
        <TextField
          size="small"
          fullWidth
          value={assignmentUrl}
          placeholder="https://…/courses/123/assignments/456"
          onChange={(e) => setAssignmentUrl(e.target.value)}
          onKeyDown={submitOnEnter(load)}
        />
      </Box>
      <Box className={styles.field}>
        <FormLabel>Repository</FormLabel>
        <GithubRepoPicker value={repoRef} onChange={setRepoRef} disabled={!!busy} branch={branch} onBranchChange={setBranch} />
      </Box>
      <Box className={styles.field}>
        <FormLabel>Repo file path</FormLabel>
        <TextField
          size="small"
          fullWidth
          value={path}
          placeholder="assignments/<slug>/README.md (auto if blank)"
          onChange={(e) => setPath(e.target.value)}
          onKeyDown={submitOnEnter(load)}
        />
      </Box>

      <Button type="button" variant="contained" size="small" onClick={load} loading={busy === "load"} loadingPosition="start" disabled={!ready || busy === "load"}>
        {busy === "load" ? "Loading…" : "Load both sides"}
      </Button>

      {error && <Typography component="p" variant="inherit" className={styles.error}>{error}</Typography>}
      {note && <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-md)", color: "var(--success-ink)" }}>{note}</Typography>}

      {loaded && (
        <>
          <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-3)", alignContent: "start", marginTop: "var(--space-3)" }}>
            <Box style={{ flex: "1 1 280px", minWidth: 0 }}>
              <FormLabel style={{ fontSize: "var(--font-size-sm)", fontWeight: 600 }}>Canvas — {loaded.title}</FormLabel>
              <TextField
                multiline
                minRows={16}
                fullWidth
                slotProps={{ input: { readOnly: true } }}
                value={loaded.canvasMarkdown}
                sx={{ fontFamily: "monospace" }}
              />
            </Box>
            <Box style={{ flex: "1 1 280px", minWidth: 0 }}>
              <FormLabel style={{ fontSize: "var(--font-size-sm)", fontWeight: 600 }}>Repo — {loaded.path}</FormLabel>
              <TextField
                multiline
                minRows={16}
                fullWidth
                slotProps={{ input: { readOnly: true } }}
                value={loaded.repoMarkdown ?? "(file does not exist yet)"}
                sx={{ fontFamily: "monospace" }}
              />
            </Box>
          </Box>
          <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", marginTop: "var(--space-2)", alignContent: "start" }}>
            <Button type="button" variant="contained" size="small" onClick={push} disabled={!!busy}>
              {busy === "push" ? "Pushing…" : "Push Canvas → Repo"}
            </Button>
            <Button type="button" variant="contained" size="small" onClick={pull} disabled={!!busy || loaded.repoMarkdown == null}>
              {busy === "pull" ? "Pulling…" : "Pull Repo → Canvas"}
            </Button>
          </Box>
        </>
      )}
    </>
  );
}
