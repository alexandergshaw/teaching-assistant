"use client";

import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { useEffect, useRef, useState } from "react";
import {
  generateRubricFromRepoAction,
  gradeReposAction,
  dispatchTestsAction,
  getTestRunStatusAction,
  setupTestsWorkflowAction,
  listMyOrgsAction,
  listOrgReposAction,
  getRepoTreeAction,
  type GradeActionState,
  type TestSummary,
} from "../actions";
import { useLlmProvider } from "@/lib/llm-provider";
import GithubRepoPicker from "./GithubRepoPicker";
import GradingResults from "./GradingResults";
import FilePreviewModal, { type PreviewFile } from "./FilePreviewModal";
import Typeahead from "./ui/Typeahead";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Autocomplete from "@mui/material/Autocomplete";
import styles from "../page.module.css";
import { normalizeGradingFolder, describeGradingFolder } from "@/lib/github-grading-folder";
import { assignmentFoldersFromTree } from "@/lib/repo-assignment-folders";
import { useLmsAssignmentPull } from "./github-grading/useLmsAssignmentPull";
import LmsAssignmentPullSection from "./github-grading/LmsAssignmentPullSection";
import {
  describeGithubGradingNoSubmission,
  describeGithubGradingTruncation,
  describeGithubGradingUndetermined,
  describeRestoredGithubGradingRun,
  loadStoredGithubGradingRun,
  persistGithubGradingRun,
} from "@/lib/github-grading-run-store";
import { timeGradingAction } from "./grading/gradingActionSeam";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

type GradingRun = NonNullable<GradeActionState["run"]>;

type TestState = {
  status: "idle" | "running" | "done" | "error";
  ref?: string;
  since?: string;
  conclusion?: string | null;
  htmlUrl?: string;
  message?: string;
  summary?: TestSummary | null;
};

type QueueRow = { id: string; repoRef: string; branch: string; label: string; test: TestState };

const QUEUE_KEY = "ta-github-grading-queue";
const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function TestStatusCell({ test }: { test: TestState }) {
  if (test.status === "idle") return <Box component="span" style={{ color: "var(--text-muted)", fontSize: "var(--font-size-sm)" }}>—</Box>;
  if (test.status === "error")
    return <Box component="span" style={{ color: "var(--danger)", fontSize: "var(--font-size-sm)" }}>{test.message ?? "Error"}</Box>;
  const ok = test.conclusion === "success";
  const failed = test.conclusion === "failure" || test.conclusion === "timed_out";
  // Dot uses --success (fine as a small graphical indicator); the TEXT next
  // to it uses --success-ink instead of the same --success - globals.css's
  // own comment on --success-ink says --success measures 2.95:1 on a light
  // surface, a contrast failure as body text, and this label is body text.
  const dotColor = test.status === "running" ? "var(--accent)" : ok ? "var(--success)" : failed ? "var(--danger)" : "var(--text-secondary)";
  const textColor = test.status === "running" ? "var(--accent)" : ok ? "var(--success-ink)" : failed ? "var(--danger)" : "var(--text-secondary)";
  const base = test.status === "running" ? "Running…" : ok ? "Passed" : failed ? "Failed" : test.conclusion ?? "Done";
  const s = test.summary;
  const counts = s ? ` ${s.passed}/${s.tests}${s.skipped ? ` (+${s.skipped} skipped)` : ""}` : "";
  return (
    <Box component="span" style={{ display: "inline-grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-1)", fontSize: "var(--font-size-sm)" }}>
      <Box component="span" aria-hidden="true" style={{ width: 9, height: 9, borderRadius: "var(--radius-round)", background: dotColor }} />
      <strong style={{ color: textColor, fontVariantNumeric: "tabular-nums" }}>
        {base}
        {counts}
      </strong>
      {test.htmlUrl && (
        <Link href={test.htmlUrl} target="_blank" rel="noreferrer">
          view
        </Link>
      )}
    </Box>
  );
}

/**
 * Queue several students' GitHub repos, grade them all against one rubric (one
 * results matrix with a row per student), and run each repo's unit tests via
 * GitHub Actions (workflow_dispatch) with live pass/fail status.
 */
export default function GithubGradingPanel() {
  const [provider] = useLlmProvider();
  const [queue, setQueue] = useState<QueueRow[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(QUEUE_KEY);
      if (!raw) return [];
      const saved = JSON.parse(raw) as Array<{ id?: string; repoRef: string; branch?: string; label?: string }>;
      return saved.map((r) => ({ id: r.id ?? newId(), repoRef: r.repoRef, branch: r.branch ?? "", label: r.label ?? "", test: { status: "idle" as const } }));
    } catch {
      return [];
    }
  });
  // Add-to-queue inputs.
  const [pickRepo, setPickRepo] = useState("");
  const [pickBranch, setPickBranch] = useState("");
  const [pickLabel, setPickLabel] = useState("");
  // Import-from-org.
  const [orgs, setOrgs] = useState<string[]>([]);
  const [selectedOrg, setSelectedOrg] = useState("");
  const [orgPrefix, setOrgPrefix] = useState("");
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);
  // Grading inputs.
  const [instructions, setInstructions] = useState("");
  const [rubric, setRubric] = useState("");
  const [rubricRepo, setRubricRepo] = useState("");
  const [rubricBranch, setRubricBranch] = useState("");
  const [workflowFile, setWorkflowFile] = useState("");
  // "Set up tests" workflow pusher.
  const [setupTemplate, setSetupTemplate] = useState("python");
  const [setupCommand, setSetupCommand] = useState("");
  const [setupNote, setSetupNote] = useState<string | null>(null);
  // R2.2 (docs/repo-grading-records-acceptance-criteria.md): the last
  // completed run persists under a `ta-` key exactly like the queue above
  // (QUEUE_KEY) does, and is restored here on mount - a single synchronous
  // read, matching the queue's own useState-initializer shape rather than an
  // effect (no setState-after-await needed for a value that is already known
  // at first render). `restoredGithubGradingRun` is read once and only used
  // to seed the states below; the live `run`/`lastGradedFolder`/`gradedAt`
  // triple is what the rest of this component reads and updates from here on.
  const [restoredGithubGradingRun] = useState(() => loadStoredGithubGradingRun());
  const [run, setRun] = useState<GradingRun | null>(restoredGithubGradingRun?.run ?? null);
  const [gradedAt, setGradedAt] = useState<string | null>(restoredGithubGradingRun?.gradedAt ?? null);
  // docs/folder-scoped-grading-completeness-acceptance-criteria.md C2: the
  // repos (by label/full name) whose folder ingest hit a cap during the last
  // run - persisted alongside the run itself (see github-grading-run-store.ts)
  // so a restored run does not silently drop this warning.
  const [truncatedRepos, setTruncatedRepos] = useState<string[]>(restoredGithubGradingRun?.truncatedRepos ?? []);
  // FIX 2 (entry 370), ported to gradeReposAction (github.ts): repos (by
  // label/full name) whose scoped folder had nothing student-authored in it
  // this run - excluded from grading entirely (no LLM call), so they have no
  // row in `run.results` and must be surfaced separately or an instructor
  // would read their absence as "not queued" rather than "found nothing".
  // Persisted alongside the run (github-grading-run-store.ts) exactly like
  // truncatedRepos above.
  const [noSubmissionRepos, setNoSubmissionRepos] = useState<string[]>(restoredGithubGradingRun?.noSubmissionRepos ?? []);
  // gradeReposAction's other half of the split noSubmissionRepos comment
  // above describes: repos where files WERE found but every one was skipped
  // as an unreadable type (.docx/.pdf/a mistyped extension), so the digest
  // still came back empty and the repo still has no row in `run.results` -
  // but unlike noSubmissionRepos, that student did submit work. Persisted
  // alongside noSubmissionRepos/truncatedRepos (github-grading-run-store.ts)
  // and rendered as its own, separately-worded notice - never merged into
  // noSubmissionRepos's, which would falsely tell the instructor the student
  // submitted nothing.
  const [undeterminedRepos, setUndeterminedRepos] = useState<string[]>(restoredGithubGradingRun?.undeterminedRepos ?? []);
  // R2.5: true only until the next successful grading pass - flips false the
  // moment a fresh run replaces it, so the "restored" banner never lingers
  // on results the instructor just produced themselves.
  const [runIsRestored, setRunIsRestored] = useState<boolean>(restoredGithubGradingRun !== null);
  const [busy, setBusy] = useState<"" | "rubric" | "grade" | "setup">("");
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const aliveRef = useRef(true);
  // F1 (docs/grading-results-file-viewer-acceptance-criteria.md): the real
  // opener for GradingResults's per-file Preview button, which this panel
  // used to wire to a no-op (`onOpenPreview={() => {}}`, recorded as a known
  // defect at docs/REGRESSION.md:23278-23286). Modeled on page.tsx's own
  // handleOpenPreview/handleClosePreview - this panel is not reachable from
  // page.tsx's tree (it owns its own tab), so it needs its own copy of this
  // state rather than a prop threaded in from outside.
  const [selectedPreview, setSelectedPreview] = useState<PreviewFile | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const previewTriggerRef = useRef<HTMLElement | null>(null);

  // Track mount so detached test-poll loops don't setState after unmount.
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // Load the orgs the token owns (for the import dropdown).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await listMyOrgsAction();
      if (!cancelled && !("error" in r)) setOrgs(r.orgs);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // AC A's persisted grading-folder value and AC B (pull instructions/
  // rubric from a course assignment) both live in useLmsAssignmentPull.ts -
  // split out purely to keep this file under the project's 1000-line
  // ceiling (see that hook's own header comment for the persistence
  // contract, AC C1, it owns). `gradingFolder`/`updateUiState` are aliased
  // locally since the rest of this file (the AC A folder field below,
  // genRubric, gradeAll) already reads/writes them under these names.
  const pull = useLmsAssignmentPull({ instructions, rubric, setInstructions, setRubric });
  const gradingFolder = pull.gradingFolder;
  const updateUiState = pull.updateUiState;

  // ---- AC A: the common grading folder scoping the whole queue ----------
  const [folderOptions, setFolderOptions] = useState<string[]>([]);
  const [folderScanning, setFolderScanning] = useState(false);
  const [folderScanNote, setFolderScanNote] = useState<string | null>(null);
  // The folder actually used by the most recently COMPLETED run, captured at
  // grade time - kept separate from the live `gradingFolder` control so a
  // reader looking at a finished run's results always sees what that run was
  // actually scoped to (AC A5), even if the folder box has since been edited
  // for the next run.
  const [lastGradedFolder, setLastGradedFolder] = useState<string | null>(
    restoredGithubGradingRun?.lastGradedFolder ?? null
  );

  // Explicit only (AC A3): reads ONE queued repo's tree (the first queued
  // row - the same "first repo" precedent the Rubric field's own placeholder
  // text already uses below) and derives candidate folders from it. Never
  // wired to a queue-change effect, so adding ten repos fires zero tree
  // requests. A scan failure or an empty result (AC A6) leaves the
  // Autocomplete's freeSolo typing available regardless - the note below is
  // purely informational, never a gate on grading.
  const scanFolders = async () => {
    const target = queue[0];
    if (!target) {
      setFolderScanNote("Add a repository to the queue first, then scan it for folders.");
      return;
    }
    setFolderScanning(true);
    setFolderScanNote(null);
    const r = await getRepoTreeAction(target.repoRef, target.branch || undefined);
    setFolderScanning(false);
    if ("error" in r) {
      setFolderOptions([]);
      setFolderScanNote(`Could not scan "${target.repoRef}" for folders: ${r.error} Type a folder path instead.`);
      return;
    }
    const folders = assignmentFoldersFromTree(r.tree.map((entry) => entry.path));
    setFolderOptions(folders);
    setFolderScanNote(
      folders.length === 0
        ? `No candidate folders were found in "${target.repoRef}". Type a folder path instead.`
        : `Found ${folders.length} folder${folders.length === 1 ? "" : "s"} in "${target.repoRef}".`
    );
  };

  const persist = (rows: QueueRow[]) => {
    setQueue(rows);
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(rows.map((r) => ({ id: r.id, repoRef: r.repoRef, branch: r.branch, label: r.label }))));
    } catch {
      /* ignore quota errors */
    }
  };

  const setTest = (id: string, patch: Partial<TestState>) =>
    setQueue((rows) => rows.map((r) => (r.id === id ? { ...r, test: { ...r.test, ...patch } } : r)));

  const onCopy = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500);
  };

  // F1: the real onOpenPreview handler - captures the clicked trigger for
  // focus restoration, decodes rawBase64 into a blob URL for PDFs/images
  // exactly as page.tsx's handleOpenPreview does, and leaves text files to
  // FilePreviewModal's plain <pre> path (no blob needed).
  const handleOpenPreview = (student: string, file: PreviewFile, trigger: HTMLElement) => {
    previewTriggerRef.current = trigger;
    setSelectedPreview({ ...file, student });
    if (file.rawBase64 && file.mimeType) {
      const byteChars = atob(file.rawBase64);
      const byteArray = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) byteArray[i] = byteChars.charCodeAt(i);
      const blob = new Blob([byteArray], { type: file.mimeType });
      setPreviewBlobUrl(URL.createObjectURL(blob));
    } else {
      setPreviewBlobUrl(null);
    }
  };

  const handleClosePreview = () => {
    setSelectedPreview(null);
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
      setPreviewBlobUrl(null);
    }
  };

  const addToQueue = () => {
    if (!pickRepo.trim()) return;
    persist([...queue, { id: newId(), repoRef: pickRepo.trim(), branch: pickBranch, label: pickLabel.trim(), test: { status: "idle" } }]);
    setPickRepo("");
    setPickBranch("");
    setPickLabel("");
  };

  const removeRow = (id: string) => persist(queue.filter((r) => r.id !== id));

  // Pull every repo in the chosen org (optionally by name prefix) into the queue,
  // deriving the student label from the part after the prefix (Classroom pattern).
  const importFromOrg = async () => {
    if (!selectedOrg) {
      setError("Choose an organization.");
      return;
    }
    setImporting(true);
    setError(null);
    setImportNote(null);
    const r = await listOrgReposAction(selectedOrg, orgPrefix.trim() || undefined);
    setImporting(false);
    if ("error" in r) {
      setError(r.error);
      return;
    }
    const existing = new Set(queue.map((q) => q.repoRef.toLowerCase()));
    const prefix = orgPrefix.trim();
    const added: QueueRow[] = [];
    for (const repo of r.repos) {
      if (existing.has(repo.fullName.toLowerCase())) continue;
      const label =
        prefix && repo.name.toLowerCase().startsWith(prefix.toLowerCase())
          ? repo.name.slice(prefix.length).replace(/^[-_.]+/, "") || repo.name
          : repo.name;
      added.push({ id: newId(), repoRef: repo.fullName, branch: "", label, test: { status: "idle" } });
    }
    persist([...queue, ...added]);
    const skipped = r.repos.length - added.length;
    setImportNote(
      r.repos.length === 0
        ? "No repositories matched."
        : `Imported ${added.length} repo${added.length === 1 ? "" : "s"}${skipped > 0 ? `, skipped ${skipped} already queued` : ""}.`
    );
  };

  const genRubric = async () => {
    if (!rubricRepo.trim()) {
      setError("Choose a reference repository for the rubric.");
      return;
    }
    setBusy("rubric");
    setError(null);
    // AC A1: the common grading folder scopes the reference repo read too,
    // so a generated rubric reflects the same subset of code the grading run
    // itself will actually see. Blank reproduces today's whole-repo read.
    const r = await timeGradingAction("generate_rubric", () => generateRubricFromRepoAction(rubricRepo.trim(), instructions, provider, rubricBranch || undefined, gradingFolder));
    setBusy("");
    if ("error" in r) setError(r.error);
    else setRubric(r.rubric);
  };

  const gradeAll = async () => {
    if (queue.length === 0) {
      setError("Add at least one repository to the queue.");
      return;
    }
    setBusy("grade");
    setError(null);
    setRun(null);
    setTruncatedRepos([]);
    setNoSubmissionRepos([]);
    setUndeterminedRepos([]);
    // AC A1/A2: one common folder scopes every repo in the queue for this
    // run. Blank reproduces today's whole-repo read exactly.
    const r = await timeGradingAction("grade_repos", () => gradeReposAction(
      queue.map((q) => ({ repoRef: q.repoRef, branch: q.branch || undefined, label: q.label || undefined })),
      instructions,
      rubric,
      provider,
      gradingFolder
    ));
    setBusy("");
    if ("error" in r) {
      setError(r.error);
      return;
    }
    const gradedAtIso = new Date().toISOString();
    const runTruncatedRepos = r.truncatedRepos ?? [];
    // FIX 2 (entry 370): repos gradeReposAction found nothing student-
    // authored in and excluded from grading entirely - see the state
    // declaration above for why this must be shown, not just dropped.
    const runNoSubmissionRepos = r.noSubmissionRepos ?? [];
    // Files were found for these repos but none could be read (unsupported
    // type) - a materially different, weaker claim than no-submission above.
    const runUndeterminedRepos = r.undeterminedRepos ?? [];
    if (r.unfinishedRepos?.length) {
      setError(r.unfinishedRepos.map(({ label, reason }) => `${label}: ${reason}`).join(" "));
    }
    setRun(r.run);
    setRubric(r.rubric);
    // AC A5: captured separately from the live `gradingFolder` control so
    // these results always show what THIS run actually covered, even if the
    // folder box is edited afterward for the next run.
    setLastGradedFolder(gradingFolder);
    setGradedAt(gradedAtIso);
    // C2: which repos, if any, had their folder ingest hit a cap this run -
    // rendered below near the results (describeGithubGradingTruncation).
    setTruncatedRepos(runTruncatedRepos);
    setNoSubmissionRepos(runNoSubmissionRepos);
    setUndeterminedRepos(runUndeterminedRepos);
    // R2.5: this run was just produced, not restored - any earlier restored
    // banner must disappear now that it has been superseded.
    setRunIsRestored(false);
    // R2.2/R2.4: persist under the ta- key so a reload (or switching tabs and
    // back) does not discard the model spend that just produced these scores
    // and comments. Best-effort: a quota failure inside this call loses
    // persistence for this one run only - the results above are already in
    // React state regardless. truncatedRepos/noSubmissionRepos travel with it
    // (C2, FIX 2) so a restored run does not silently claim nothing was cut
    // or that every queued repo was graded.
    persistGithubGradingRun({
      run: r.run,
      gradedAt: gradedAtIso,
      lastGradedFolder: gradingFolder,
      truncatedRepos: runTruncatedRepos,
      noSubmissionRepos: runNoSubmissionRepos,
      undeterminedRepos: runUndeterminedRepos,
    });
  };

  // Poll a dispatched run until it completes.
  const pollTest = (id: string, repoRef: string, ref: string, since: string) => {
    let attempts = 0;
    const tick = async () => {
      if (!aliveRef.current) return;
      attempts += 1;
      const r = await getTestRunStatusAction(repoRef, ref, since);
      if (!aliveRef.current) return;
      if ("error" in r) {
        setTest(id, { status: "error", message: r.error });
        return;
      }
      const found = r.run;
      if (found && found.status === "completed") {
        setTest(id, { status: "done", conclusion: found.conclusion, htmlUrl: found.htmlUrl, summary: r.summary });
        return;
      }
      if (found) setTest(id, { status: "running", htmlUrl: found.htmlUrl });
      if (attempts < 160) window.setTimeout(tick, found ? 5000 : 4000);
      else setTest(id, { status: "error", message: "Timed out waiting for the run." });
    };
    void tick();
  };

  const runTests = async (row: QueueRow) => {
    setTest(row.id, { status: "running", message: undefined, conclusion: undefined, htmlUrl: undefined });
    const r = await dispatchTestsAction(row.repoRef, row.branch || undefined, workflowFile.trim() || undefined);
    if ("error" in r) {
      setTest(row.id, { status: "error", message: r.error });
      return;
    }
    pollTest(row.id, row.repoRef, r.ref, r.since);
  };

  const runAllTests = () => {
    for (const row of queue) void runTests(row);
  };

  // Push a standard test workflow into every queued repo.
  const setupAll = async () => {
    if (queue.length === 0) return;
    setBusy("setup");
    setError(null);
    setSetupNote(null);
    let ok = 0;
    let failed = 0;
    for (const row of queue) {
      const r = await setupTestsWorkflowAction(row.repoRef, row.branch || undefined, setupTemplate, setupCommand);
      if ("error" in r) failed += 1;
      else ok += 1;
    }
    setBusy("");
    setSetupNote(`Added the test workflow to ${ok} repo${ok === 1 ? "" : "s"}${failed ? `, ${failed} failed (check token 'workflow' scope and access)` : ""}.`);
  };

  return (
    <>
      <Typography component="p" variant="inherit" style={{ marginTop: 0, color: "var(--text-secondary)", lineHeight: "var(--line-normal)" }}>
        Queue students&apos; repositories, grade them all against one rubric, and run each repo&apos;s unit tests
        via GitHub Actions. Running tests needs a <Box component="code">workflow_dispatch</Box> workflow in each repo.
      </Typography>

      {/* Add to queue */}
      <Box className={styles.field}>
        <FormLabel>Add a student repository</FormLabel>
        <GithubRepoPicker value={pickRepo} onChange={setPickRepo} branch={pickBranch} onBranchChange={setPickBranch} disabled={!!busy} />
        <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", marginTop: "var(--space-2)", alignContent: "start" }}>
          <TextField
            size="small"
            value={pickLabel}
            placeholder="Student name (optional)"
            onChange={(e) => setPickLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !(!pickRepo.trim())) {
                e.preventDefault();
                addToQueue();
              }
            }}
            sx={{ flex: "1 1 200px" }}
          />
          <Button type="button" variant="contained" size="small" onClick={addToQueue} disabled={!pickRepo.trim()}>
            Add to queue
          </Button>
        </Box>
      </Box>

      {orgs.length > 0 && (
        <Box className={styles.field}>
          <FormLabel>Or import every repo from an organization</FormLabel>
          <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", alignContent: "start" }}>
            <Box style={{ flex: "1 1 200px" }}>
              <Typeahead
                options={orgs.map((o) => ({ value: o, label: o }))}
                value={selectedOrg}
                onChange={(v) => setSelectedOrg(v)}
                placeholder="Choose an organization…"
                disabled={importing}
              />
            </Box>
            <TextField
              size="small"
              value={orgPrefix}
              placeholder="name prefix (optional, e.g. lab1-)"
              onChange={(e) => setOrgPrefix(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !(importing || !selectedOrg)) {
                  e.preventDefault();
                  void importFromOrg();
                }
              }}
              disabled={importing}
              sx={{ flex: "1 1 180px" }}
            />
            <Button type="button" variant="contained" size="small" onClick={importFromOrg} loading={importing} loadingPosition="start" disabled={importing || !selectedOrg}>
              {importing ? "Importing…" : "Import"}
            </Button>
          </Box>
          <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-xs)", color: "var(--text-secondary)", margin: "var(--space-1) 0 0" }}>
            With a prefix, the student label is taken from the rest of the repo name (e.g. <Box component="code">lab1-jsmith</Box> → <Box component="code">jsmith</Box>).
          </Typography>
          {importNote && <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-sm)", color: "var(--success-ink)", marginTop: "var(--space-1)" }}>{importNote}</Typography>}
        </Box>
      )}

      {/* Queue table */}
      {queue.length > 0 && (
        <Box className={styles.field}>
          <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)", alignContent: "start" }}>
            <FormLabel style={{ margin: 0 }}>Queue ({queue.length})</FormLabel>
            <Button type="button" variant="contained" size="small" onClick={runAllTests}>
              Run all tests
            </Button>
          </Box>
          <Box style={{ border: "1px solid var(--field-border)", borderRadius: "var(--radius-sm)", marginTop: "var(--space-1)" }}>
            {queue.map((row, i) => (
              <Box
                key={row.id}
                style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", padding: "var(--space-2) var(--space-2)", borderTop: i === 0 ? "none" : "1px solid var(--border-soft)", alignContent: "start" }}
              >
                <Box style={{ flex: "1 1 200px", minWidth: 0 }}>
                  <Box style={{ fontSize: "var(--font-size-md)", fontWeight: 600, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {row.label || row.repoRef}
                  </Box>
                  <Box style={{ fontSize: "var(--font-size-xs)", color: "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {row.repoRef}
                    {row.branch ? ` @ ${row.branch}` : ""}
                  </Box>
                </Box>
                <Box style={{ flex: "0 0 auto" }}>
                  <TestStatusCell test={row.test} />
                </Box>
                <Button
                  type="button"
                  variant="outlined"
                  size="small"
                  onClick={() => void runTests(row)}
                  loading={row.test.status === "running"}
                  loadingPosition="start"
                  disabled={row.test.status === "running"}
                  sx={{ flexShrink: 0 }}
                >
                  {row.test.status === "running" ? "Running…" : "Run tests"}
                </Button>
                <Button
                  type="button"
                  variant="outlined"
                  size="small"
                  onClick={() => removeRow(row.id)}
                  sx={{ flexShrink: 0 }}
                >
                  Remove
                </Button>
              </Box>
            ))}
          </Box>
          <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-xs)", color: "var(--text-secondary)", marginTop: "var(--space-1)" }}>
            Workflow file to run (optional, applies to all):{" "}
            <TextField
              size="small"
              value={workflowFile}
              placeholder="e.g. tests.yml (defaults to the repo's first workflow)"
              onChange={(e) => setWorkflowFile(e.target.value)}
              sx={{ width: 240 }}
            />
          </Typography>

          <Box style={{ marginTop: "var(--space-2)", paddingTop: "var(--space-2)", borderTop: "1px solid var(--border-soft)" }}>
            <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-xs)", color: "var(--text-secondary)", margin: "0 0 var(--space-1)" }}>
              No <Box component="code">workflow_dispatch</Box> workflow yet? Push a standard one (runs tests + uploads a JUnit
              report) into every queued repo. Needs the token&apos;s <Box component="code">workflow</Box> scope.
            </Typography>
            <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", alignContent: "start" }}>
              <TextField
                select
                size="small"
                value={setupTemplate}
                onChange={(e) => setSetupTemplate(e.target.value)}
                sx={{ minWidth: 140 }}
              >
                <MenuItem value="python">Python (pytest)</MenuItem>
                <MenuItem value="node">Node (npm test)</MenuItem>
                <MenuItem value="java">Java (Maven)</MenuItem>
                <MenuItem value="custom">Custom command</MenuItem>
              </TextField>
              {setupTemplate === "custom" && (
                <TextField
                  size="small"
                  value={setupCommand}
                  placeholder="test command, e.g. make test"
                  onChange={(e) => setSetupCommand(e.target.value)}
                  sx={{ flex: "1 1 200px" }}
                />
              )}
              <Button type="button" variant="contained" size="small" onClick={setupAll} disabled={busy === "setup"}>
                {busy === "setup" ? "Adding…" : "Add test workflow to all repos"}
              </Button>
            </Box>
            {setupNote && <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-sm)", color: "var(--success-ink)", marginTop: "var(--space-1)" }}>{setupNote}</Typography>}
          </Box>
        </Box>
      )}

      {/* AC A: one common folder scopes grading for the whole queue. */}
      <Box className={styles.field}>
        <FormLabel>Grading folder (applies to every repo in the queue)</FormLabel>
        <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "flex-start", alignContent: "start" }}>
          <Box style={{ flex: "1 1 240px" }}>
            <Autocomplete
              freeSolo
              options={folderOptions}
              value={gradingFolder}
              onInputChange={(_, v) => updateUiState({ gradingFolder: v })}
              renderInput={(params) => (
                <TextField {...params} size="small" placeholder="e.g. week-3 (blank grades the whole repo)" />
              )}
              disabled={!!busy}
            />
          </Box>
          <Button
            type="button"
            variant="outlined"
            size="small"
            onClick={() => void scanFolders()}
            loading={folderScanning}
            loadingPosition="start"
            disabled={!!busy || folderScanning}
            title={queue[0] ? `Scan "${queue[0].repoRef}" for candidate folders` : "Add a repository to the queue first"}
          >
            {folderScanning ? "Scanning…" : "Scan folders"}
          </Button>
        </Box>
        <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)", marginTop: "var(--space-1)" }}>
          {describeGradingFolder(normalizeGradingFolder(gradingFolder))}
        </Typography>
        {folderScanNote && <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-xs)", color: "var(--text-secondary)", marginTop: "var(--space-1)" }}>{folderScanNote}</Typography>}
      </Box>

      {/* AC B: pull instructions/rubric from a live Canvas assignment or a
          saved course export - split into LmsAssignmentPullSection.tsx /
          useLmsAssignmentPull.ts (the `pull` hook call above) purely to keep
          this file under the project's 1000-line ceiling. */}
      <LmsAssignmentPullSection
        pullCourseId={pull.pullCourseId}
        hubCourses={pull.hubCourses}
        hubCoursesState={pull.hubCoursesState}
        selectPullCourse={pull.selectPullCourse}
        pullCourse={pull.pullCourse}
        pullCourseSources={pull.pullCourseSources}
        pullSource={pull.pullSource}
        updateUiState={pull.updateUiState}
        selectedLiveAssignmentId={pull.selectedLiveAssignmentId}
        liveAssignments={pull.liveAssignments}
        liveAssignmentsLoading={pull.liveAssignmentsLoading}
        liveAssignmentsError={pull.liveAssignmentsError}
        pullFromLive={pull.pullFromLive}
        livePulling={pull.livePulling}
        livePullNote={pull.livePullNote}
        selectedExportAssignmentKey={pull.selectedExportAssignmentKey}
        exportAssignmentOptionList={pull.exportAssignmentOptionList}
        exportContentLoading={pull.exportContentLoading}
        exportContentError={pull.exportContentError}
        pullFromExport={pull.pullFromExport}
        exportPullNote={pull.exportPullNote}
        selectedExportRubricTitle={pull.selectedExportRubricTitle}
        exportRubricOptions={pull.exportRubricOptions}
        pullExportRubric={pull.pullExportRubric}
        exportRubricNote={pull.exportRubricNote}
      />

      {/* Rubric */}
      <Box className={styles.field}>
        <FormLabel>Assignment instructions (optional)</FormLabel>
        <TextField
          multiline
          minRows={3}
          fullWidth
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="What the assignment asked for. Used to focus the rubric and grading."
        />
      </Box>

      <Box className={styles.field}>
        <FormLabel>Reference repo for the rubric (optional)</FormLabel>
        <GithubRepoPicker value={rubricRepo} onChange={setRubricRepo} branch={rubricBranch} onBranchChange={setRubricBranch} disabled={!!busy} />
        <Button type="button" variant="contained" size="small" sx={{ mt: 1 }} onClick={genRubric} disabled={!!busy || !rubricRepo.trim()}>
          {busy === "rubric" ? "Generating rubric…" : "Generate rubric from reference code"}
        </Button>
      </Box>

      <Box className={styles.field}>
        <FormLabel>Rubric (generated or pasted; auto-generated from the first repo if blank)</FormLabel>
        <TextField
          multiline
          minRows={8}
          fullWidth
          value={rubric}
          onChange={(e) => setRubric(e.target.value)}
          placeholder="Leave blank to auto-generate at grading time."
          sx={{ fontFamily: "monospace" }}
        />
      </Box>

      <Button type="button" variant="contained" size="small" onClick={gradeAll} disabled={!!busy || queue.length === 0}>
        {busy === "grade" ? (
          <>
            <LoadingSpinner />
            Grading {queue.length} repo{queue.length === 1 ? "" : "s"}…
          </>
        ) : (
          `Grade all (${queue.length})`
        )}
      </Button>

      {busy === "grade" && (
        <Box className={styles.loadingState} role="status" aria-live="polite">
          <LoadingSpinner />
          <Box>
            <Typography component="p" variant="inherit" className={styles.loadingTitle}>Grading In Progress</Typography>
            <Typography component="p" variant="inherit" className={styles.loadingText}>
              Grading {queue.length} repositor{queue.length === 1 ? "y" : "ies"} against the rubric. This can take a
              moment while each repo is fetched and reviewed.
            </Typography>
          </Box>
        </Box>
      )}

      {error && <Typography component="p" variant="inherit" className={styles.error}>{error}</Typography>}

      {run && (run.results.length > 0 || noSubmissionRepos.length > 0 || undeterminedRepos.length > 0) && (
        <Box style={{ marginTop: "var(--space-4)" }}>
          {/* AC A5: ties the scope description to what THIS run actually
              covered, even if the folder box above has since been edited. */}
          <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)", margin: "0 0 var(--space-2)" }}>
            {describeGradingFolder(normalizeGradingFolder(lastGradedFolder ?? ""))}
          </Typography>
          {/* FIX 2 (entry 370): repos that had nothing student-authored to
              grade this run, so they were skipped before any LLM call and
              have no row below. Rendered as its own warning-styled notice -
              never merged into the truncation notice (a truncated repo still
              produced a grade; a no-submission repo produced none) and never
              folded into a score string anywhere (github-grading-run-store.ts's
              describeGithubGradingNoSubmission). Shown even when nothing else
              in the queue was gradable (run.results is then empty). */}
          {(() => {
            const notice = describeGithubGradingNoSubmission(noSubmissionRepos);
            if (!notice) return null;
            return (
              <Box
                role="status"
                style={{
                  margin: "0 0 var(--space-2)",
                  padding: "var(--space-2) var(--space-3)",
                  border: "1px solid var(--warning-border)",
                  background: "var(--warning-surface)",
                  borderRadius: "var(--radius-sm)",
                }}
              >
                <Typography component="p" variant="inherit" style={{ margin: 0, fontSize: "var(--font-size-md)", color: "var(--warning-ink)" }}>{notice}</Typography>
              </Box>
            );
          })()}
          {/* gradeReposAction's other split: repos where files WERE found but
              none could be read (unsupported type), so they also have no row
              below. Its own warning-styled notice, worded so it never implies
              the student failed to submit - kept separate from the
              no-submission notice above (github-grading-run-store.ts's
              describeGithubGradingUndetermined) for the same reason that
              notice is kept separate from the truncation notice below: a
              no-submission repo and an undetermined-file-type repo are
              different, non-interchangeable claims about a student's work.
              Shown even when nothing else in the queue was gradable. */}
          {(() => {
            const notice = describeGithubGradingUndetermined(undeterminedRepos);
            if (!notice) return null;
            return (
              <Box
                role="status"
                style={{
                  margin: "0 0 var(--space-2)",
                  padding: "var(--space-2) var(--space-3)",
                  border: "1px solid var(--warning-border)",
                  background: "var(--warning-surface)",
                  borderRadius: "var(--radius-sm)",
                }}
              >
                <Typography component="p" variant="inherit" style={{ margin: 0, fontSize: "var(--font-size-md)", color: "var(--warning-ink)" }}>{notice}</Typography>
              </Box>
            );
          })()}
          {/* C2: named separately, never merged - see describeGithubGradingTruncation.
              Renders nothing when nothing was truncated. */}
          {(() => {
            const notice = describeGithubGradingTruncation(run.results, truncatedRepos);
            if (!notice) return null;
            return (
              <Box style={{ margin: "0 0 var(--space-2)" }}>
                {notice.ingestMessage && (
                  <Typography component="p" variant="inherit" role="status" className={styles.fieldHint} style={{ margin: "0 0 var(--space-1)" }}>
                    {notice.ingestMessage}
                  </Typography>
                )}
                {notice.submissionMessage && (
                  <Typography component="p" variant="inherit" role="status" className={styles.fieldHint} style={{ margin: 0 }}>
                    {notice.submissionMessage}
                  </Typography>
                )}
              </Box>
            );
          })()}
          {run.results.length > 0 && (
            <GradingResults
              run={run}
              canvasUrl=""
              // A36: this surface has no Canvas URL of its own (canvasUrl is
              // always "" above), which collided with GradingTab.tsx's
              // "canvas" surface whenever ITS canvasUrl was also still empty
              // - see gradingResultsEditsKey in gradingResultsHelpers.ts.
              editsSurface="github"
              // A16-1 (docs/a16-scope.md section 4.3): the grading folder
              // this RUN actually covered (lastGradedFolder, captured at
              // grade time - :775 already describes it the same way, tied
              // to what this run covered even if the folder box above has
              // since been edited), normalized the same way that line does.
              // "" (whole repo) when no folder scope was set.
              assignmentName={lastGradedFolder ? normalizeGradingFolder(lastGradedFolder) : ""}
              copiedKey={copiedKey}
              onCopy={onCopy}
              onOpenPreview={handleOpenPreview}
              // F4: an empty Files column means something different for a
              // restored run than for a fresh one - see filesColumnEmptyLabel
              // in gradingResultsHelpers.ts. runIsRestored already tracks
              // exactly this fact (R2.5), so no new state was needed here.
              filesRetained={!runIsRestored}
              banner={
                // R2.5: a restored run must be obviously restored, not passed
                // off as fresh - an instructor who cannot tell the difference
                // may act on stale scores elsewhere believing they just
                // produced them.
                runIsRestored && gradedAt ? (
                  <Typography component="p" variant="inherit" role="status" className={styles.fieldHint} style={{ margin: "0 0 var(--space-2)" }}>
                    {describeRestoredGithubGradingRun(gradedAt)}
                  </Typography>
                ) : undefined
              }
            />
          )}
        </Box>
      )}

      {selectedPreview && (
        <FilePreviewModal
          selectedPreview={selectedPreview}
          previewBlobUrl={previewBlobUrl}
          onClose={handleClosePreview}
          restoreFocusRef={previewTriggerRef}
        />
      )}
    </>
  );
}
