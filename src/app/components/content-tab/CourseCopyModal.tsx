"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { useEffect, useState, type RefObject } from "react";
import {
  bulkDeleteAction,
  createCourseCopyAction,
  deleteCourseFileAction,
  deleteModuleAction,
  getMigrationStateAction,
  getSelectiveDataAction,
  listBulkItemsAction,
  listCourseContentAction,
  listCourseFilesAction,
  listCoursesAction,
  selectCopyTypesAction,
  submitSelectiveImportAction,
} from "../../actions";
import type { BulkItem, BulkKind, SelectiveNode } from "@/lib/canvas-modules";
// Imported from the client-safe leaf DIRECTLY, never through the
// @/lib/canvas-modules barrel: the barrel re-exports copy.ts, which imports
// canvas-core and so drags the whole server graph (next/headers,
// node:async_hooks) into this browser chunk. That broke next build.
import { COURSE_COPY_TYPES } from "@/lib/canvas-modules/copy-types";
import { Button, Checkbox, FormControlLabel, IconButton, MenuItem, TextField } from "@mui/material";
import styles from "../../page.module.css";
import { ModalShell } from "../ui/ModalShell";
import { planAssignmentPurgeDeletes } from "./course-copy-purge";
import { LoadingStatus } from "@/app/components/ui/AppLoading";

// ── Course copy / import ──────────────────────────────────────────────────────

// Content types that can be purged from a course before a copy. Each maps to the
// delete routine used in purgeDestination below.
const PURGE_TYPES: Array<{ key: string; label: string }> = [
  { key: "context_modules", label: "Modules" },
  { key: "assignments", label: "Assignments" },
  { key: "quizzes", label: "Quizzes" },
  { key: "discussion_topics", label: "Discussions" },
  { key: "wiki_pages", label: "Pages" },
  { key: "attachments", label: "Files" },
];

export function CourseCopyModal({
  mode,
  courseUrl,
  currentCourseId,
  acronym,
  onClose,
  onDone,
  focus,
  restoreFocusRef,
  fallbackFocusRefs,
}: {
  mode: "export" | "import";
  courseUrl: string;
  currentCourseId: string;
  acronym?: string;
  onClose: () => void;
  onDone: () => void;
  focus?: "pages-files";
  /** The opener to return focus to on close, forwarded to ModalShell. */
  restoreFocusRef?: RefObject<HTMLElement | null>;
  /** Ordered fallbacks tried after `restoreFocusRef`. */
  fallbackFocusRefs?: readonly RefObject<HTMLElement | null>[];
}) {
  const isExport = mode === "export";
  const [courses, setCourses] = useState<Array<{ id: string; name: string }>>([]);
  const [coursesState, setCoursesState] = useState<"loading" | "ready" | "error">(acronym ? "loading" : "ready");
  const [selectedCourses, setSelectedCourses] = useState<Set<string>>(new Set());
  const [granularity, setGranularity] = useState<"all" | "types" | "items">(focus ? "items" : "all");
  const [types, setTypes] = useState<Set<string>>(() => new Set(COURSE_COPY_TYPES.map((t) => t.key)));
  const [phase, setPhase] = useState<"setup" | "selecting" | "done">("setup");
  const [running, setRunning] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [nodes, setNodes] = useState<SelectiveNode[]>([]);
  const [props, setProps] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [migration, setMigration] = useState<{ id: number; destId: string } | null>(null);
  // Optional "clear the destination first": which content types to delete and an
  // explicit confirmation (destructive, so gated behind both).
  const [purgeEnabled, setPurgeEnabled] = useState(false);
  const [purgeTypes, setPurgeTypes] = useState<Set<string>>(new Set());
  const [purgeConfirm, setPurgeConfirm] = useState(false);
  const purgeBlocked = purgeEnabled && (purgeTypes.size === 0 || !purgeConfirm);

  useEffect(() => {
    if (!acronym) return;
    let cancelled = false;
    (async () => {
      const r = await listCoursesAction(acronym);
      if (cancelled) return;
      if ("error" in r) {
        setError(r.error);
        setCoursesState("error");
        return;
      }
      setCourses(r.courses.filter((c) => c.id !== currentCourseId));
      setCoursesState("ready");
    })();
    return () => {
      cancelled = true;
    };
  }, [acronym, currentCourseId]);

  const toggleIn = (set: Set<string>, key: string) => {
    const n = new Set(set);
    if (n.has(key)) n.delete(key);
    else n.add(key);
    return n;
  };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  // A course URL for some other course in this institution: the current URL with
  // its course id swapped out, so the existing course actions target it.
  const destUrlFor = (destCourseId: string) => courseUrl.replace(/\/courses\/\d+/, `/courses/${destCourseId}`);

  // Delete the chosen content types from one course before a copy runs. Best
  // effort: it lists each type's items and removes them; failures are skipped.
  const purgeDestination = async (destCourseId: string): Promise<void> => {
    const destUrl = destUrlFor(destCourseId);
    if (purgeTypes.has("context_modules")) {
      const content = await listCourseContentAction(destUrl, acronym);
      if (!("error" in content)) {
        for (const mod of content.modules) await deleteModuleAction(destUrl, mod.id, acronym);
      }
    }
    // Assignments and Quizzes are planned TOGETHER, not as two independent
    // loop iterations: a New Quiz is a Canvas Assignment object that
    // listBulkItemsAction now returns under BOTH kinds (bulk.ts's own bug
    // fix - it no longer excludes New Quizzes from the "Assignment" listing;
    // it is also still returned under "Quiz", flagged isNewQuiz, keyed by its
    // assignment id, exactly as before). Planning the two checkboxes as
    // independent loop iterations over their own listings would double-count
    // a New Quiz whenever both were ticked (the same id reachable from either
    // list) - planAssignmentPurgeDeletes below is what dedupes it into a
    // single Assignment delete call regardless of which checkbox combination
    // is ticked. See that function's own comment for the full reasoning.
    //
    // CHECKBOX-TO-CANVAS-OBJECT SEMANTICS, DELIBERATE (REGRESSION.md check
    // 8): ticking "Assignments" alone deletes real Assignment objects only -
    // ordinary assignments plus New Quizzes (a New Quiz IS an Assignment
    // object). It does NOT delete Classic quizzes or graded discussions, even
    // though Canvas's /assignments endpoint still returns a "shadow"
    // assignment row for each of those, and listBulkItems("Assignment") now
    // DOES include those shadow rows (bulk.ts's bug fix, live report
    // 2026-08-22 - the Assignments TAB must show them too, not just this
    // purge plan). The exclusion enforcing this purge decision lives inside
    // planAssignmentPurgeDeletes itself now (it filters out
    // isClassicQuizShadow / isGradedDiscussionShadow explicitly), not in what
    // listBulkItems happens to return. Deleting a Classic quiz requires
    // ticking "Quizzes" (this block, kind "Quiz", /quizzes endpoint, using
    // the quiz's own id); deleting a graded discussion requires ticking
    // "Discussions" (the kindMap loop below, kind "Discussion",
    // /discussion_topics endpoint). Ticking "Assignments" alone must never
    // reach either through the shadow assignment id, because Canvas cascades
    // DELETE /assignments/{shadowId} into deleting the underlying quiz or
    // discussion - that would be Canvas's data model leaking into
    // "assignments", not an intentional purge scope. Pinned in
    // course-copy-purge.test.ts.
    const purgeAssignments = purgeTypes.has("assignments");
    const purgeQuizzes = purgeTypes.has("quizzes");
    if (purgeAssignments || purgeQuizzes) {
      // The Quiz list is fetched whenever EITHER checkbox is ticked, even if
      // only "Assignments" is: purgeAssignments alone still must sweep New
      // Quizzes (see planAssignmentPurgeDeletes), and a New Quiz is only
      // discoverable via this "Quiz" listing (bulk.ts). If this call errors,
      // quizItems degrades to [] below and any New Quiz silently survives -
      // consistent with, not worse than, every other list/delete call in
      // this function, all of which are best-effort and already swallow
      // failures with no report to the user (see this function's own header
      // comment). Not special-cased further for the same reason: singling
      // out this one failure mode for a user-facing warning while every
      // sibling call stays silent would be an inconsistent, partial fix
      // rather than the wholesale error-reporting pass this best-effort
      // contract actually needs.
      const [assignmentList, quizList] = await Promise.all([
        purgeAssignments
          ? listBulkItemsAction(destUrl, "Assignment", acronym)
          : Promise.resolve({ items: [] as BulkItem[] }),
        listBulkItemsAction(destUrl, "Quiz", acronym),
      ]);
      const assignmentItems = "error" in assignmentList ? [] : assignmentList.items;
      const quizItems = "error" in quizList ? [] : quizList.items;
      const plan = planAssignmentPurgeDeletes({ purgeAssignments, purgeQuizzes, assignmentItems, quizItems });
      for (const { kind, ids } of plan) {
        if (ids.length > 0) await bulkDeleteAction(destUrl, kind, ids, acronym);
      }
    }

    const kindMap: Array<[string, BulkKind]> = [
      ["discussion_topics", "Discussion"],
      ["wiki_pages", "Page"],
    ];
    for (const [type, kind] of kindMap) {
      if (!purgeTypes.has(type)) continue;
      const list = await listBulkItemsAction(destUrl, kind, acronym);
      if ("error" in list) continue;
      if (list.items.length > 0) {
        await bulkDeleteAction(destUrl, kind, list.items.map((i) => i.id), acronym);
      }
    }
    if (purgeTypes.has("attachments")) {
      const files = await listCourseFilesAction(destUrl, acronym);
      if (!("error" in files)) {
        for (const f of files.files) await deleteCourseFileAction(destUrl, f.id, acronym);
      }
    }
  };

  // Create the migration; for selective copies, poll until Canvas is ready to
  // accept a selection. Returns the migration id + destination, or null on error.
  const startMigration = async (selective: boolean, otherCourseId: string): Promise<{ id: number; destId: string } | null> => {
    const destId = isExport ? otherCourseId : currentCourseId;
    const sourceId = isExport ? currentCourseId : otherCourseId;
    setStatusText("Starting the copy in Canvas…");
    const created = await createCourseCopyAction(courseUrl, destId, sourceId, selective, acronym);
    if ("error" in created) {
      setError(created.error);
      return null;
    }
    if (!selective) return { id: created.migrationId, destId };
    setStatusText("Preparing the content selection…");
    for (let i = 0; i < 25; i++) {
      await sleep(1500);
      const st = await getMigrationStateAction(courseUrl, destId, created.migrationId, acronym);
      if ("error" in st) {
        setError(st.error);
        return null;
      }
      if (st.state === "waiting_for_select") return { id: created.migrationId, destId };
      if (st.state === "failed") {
        setError("Canvas could not prepare the copy.");
        return null;
      }
    }
    setError("Timed out preparing the copy. It may still be working in Canvas — try again shortly.");
    return null;
  };

  const start = async () => {
    const ids = [...selectedCourses];
    if (ids.length === 0) {
      setError("Choose at least one course.");
      return;
    }

    // Specific-item selection is interactive: prepare ONE migration to load the
    // selectable list, then (for export) the chosen items are submitted to every
    // selected course in submitItems. Importing draws items from a single source.
    if (granularity === "items") {
      if (!isExport && ids.length > 1) {
        setError("Pick a single course to import specific items from.");
        return;
      }
      setRunning(true);
      setError(null);
      const m = await startMigration(true, ids[0]);
      if (!m) {
        setRunning(false);
        return;
      }
      setStatusText("Loading items…");
      const data = await getSelectiveDataAction(courseUrl, m.destId, m.id, acronym);
      setRunning(false);
      if ("error" in data) {
        setError(data.error);
        return;
      }
      setNodes(data.nodes);
      setMigration(m);
      setPhase("selecting");
      setStatusText("");
      return;
    }

    const chosen = [...types];
    if (granularity === "types" && chosen.length === 0) {
      setError("Choose at least one content type.");
      return;
    }

    setRunning(true);
    setError(null);
    // Import clears the single destination (this course) once up front.
    if (purgeEnabled && !isExport) {
      setStatusText("Clearing this course…");
      await purgeDestination(currentCourseId);
    }
    let ok = 0;
    const failed: string[] = [];
    for (let i = 0; i < ids.length; i++) {
      const cid = ids[i];
      const name = courses.find((c) => c.id === cid)?.name ?? cid;
      if (purgeEnabled && isExport) {
        setStatusText(`Clearing ${name}…`);
        await purgeDestination(cid);
      }
      setStatusText(ids.length > 1 ? `Course ${i + 1} of ${ids.length}: ${name}…` : "Working…");
      const m = await startMigration(granularity === "types", cid);
      if (!m) {
        failed.push(name);
        continue;
      }
      if (granularity === "types") {
        const sel = await selectCopyTypesAction(courseUrl, m.destId, m.id, chosen, acronym);
        if ("error" in sel) {
          failed.push(name);
          continue;
        }
      }
      ok += 1;
    }
    setRunning(false);
    setPhase("done");
    setStatusText(
      failed.length === 0
        ? `Started ${ok} cop${ok === 1 ? "y" : "ies"}. Canvas is importing in the background.`
        : `Started ${ok}; failed for ${failed.length} (${failed.join(", ")}).`
    );
  };

  const submitItems = async () => {
    if (!migration) return;
    const chosen = [...props];
    if (chosen.length === 0) {
      setError("Select at least one item.");
      return;
    }
    setRunning(true);
    setError(null);

    // Import: one source into this course (optionally cleared first).
    if (!isExport) {
      if (purgeEnabled) {
        setStatusText("Clearing this course…");
        await purgeDestination(currentCourseId);
      }
      setStatusText("Submitting your selection…");
      const sel = await submitSelectiveImportAction(courseUrl, migration.destId, migration.id, chosen, acronym);
      setRunning(false);
      if ("error" in sel) {
        setError(sel.error);
        return;
      }
      setPhase("done");
      setStatusText("Copy started. Canvas is importing the selected items in the background.");
      return;
    }

    // Export: send the same selected items to every chosen destination. The first
    // already has a prepared migration; the rest get their own.
    const ids = [...selectedCourses];
    let ok = 0;
    const failed: string[] = [];
    for (let i = 0; i < ids.length; i++) {
      const cid = ids[i];
      const name = courses.find((c) => c.id === cid)?.name ?? cid;
      if (purgeEnabled) {
        setStatusText(`Clearing ${name}…`);
        await purgeDestination(cid);
      }
      setStatusText(ids.length > 1 ? `Course ${i + 1} of ${ids.length}: ${name}…` : "Submitting your selection…");
      let dest: { id: number; destId: string } | null = cid === migration.destId ? migration : null;
      if (!dest) {
        dest = await startMigration(true, cid);
        if (!dest) {
          failed.push(name);
          continue;
        }
      }
      const sel = await submitSelectiveImportAction(courseUrl, dest.destId, dest.id, chosen, acronym);
      if ("error" in sel) {
        failed.push(name);
        continue;
      }
      ok += 1;
    }
    setRunning(false);
    setPhase("done");
    setStatusText(
      failed.length === 0
        ? `Started ${ok} cop${ok === 1 ? "y" : "ies"} of ${chosen.length} item${chosen.length === 1 ? "" : "s"}. Canvas is importing in the background.`
        : `Started ${ok}; failed for ${failed.length} (${failed.join(", ")}).`
    );
  };

  const renderNode = (node: SelectiveNode, depth: number) => {
    const hasChildren = node.subItems.length > 0;
    const open = expanded.has(node.property);
    return (
      <Box key={node.property} style={{ marginLeft: `calc(${depth} * var(--space-4))` }}>
        <Box style={{ display: "grid", gap: "var(--space-1)", alignItems: "center", padding: "var(--space-1) 0", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
          {hasChildren ? (
            <IconButton size="small" onClick={() => setExpanded((s) => toggleIn(s, node.property))} aria-label={open ? "Collapse" : "Expand"} sx={{ width: 28, height: 28 }}>
              {open ? "▾" : "▸"}
            </IconButton>
          ) : (
            <Box component="span" style={{ width: 28 }} />
          )}
          <FormControlLabel
            control={<Checkbox size="small" checked={props.has(node.property)} onChange={() => setProps((s) => toggleIn(s, node.property))} />}
            label={
              <Box component="span" style={{ display: "grid", alignItems: "center", gap: "var(--space-1)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
                {node.title}
                {typeof node.count === "number" && node.count > 0 && <Box component="span" className={styles.ccCount}>({node.count})</Box>}
              </Box>
            }
            style={{ margin: 0 }}
          />
        </Box>
        {open && hasChildren && node.subItems.map((c) => renderNode(c, depth + 1))}
      </Box>
    );
  };

  return (
    // width/maxWidth restore this modal's pre-ModalShell size (640px, capped
    // at 94vw) instead of the shell's 980px default - see commit f16c7aa's
    // BulkQuestionsModal precedent.
    <ModalShell
      label={focus ? "Copy a page or file from another course" : isExport ? "Copy this course to another" : "Import another course"}
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      fallbackFocusRefs={fallbackFocusRefs}
      contentStyle={{ width: "min(640px, 94vw)", maxWidth: "none" }}
    >
        <Box className={styles.previewHeader}>
          <Typography component="h3" variant="h6">{focus ? "Copy a page or file from another course" : isExport ? "Copy this course to another" : "Import another course"}</Typography>
          <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
            Close
          </Button>
        </Box>

        <Box style={{ display: "grid", gap: "var(--space-3)", maxHeight: "68vh", overflowY: "auto", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
          {phase === "done" ? (
            <>
              <Typography component="p" variant="inherit" className={styles.fieldHint}>{statusText}</Typography>
              <Button variant="contained" size="small" style={{ justifySelf: "start" }} onClick={onDone}>
                Done
              </Button>
            </>
          ) : phase === "selecting" ? (
            <>
              <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>
                {isExport && selectedCourses.size > 1
                  ? `Choose the items to copy into all ${selectedCourses.size} selected courses.`
                  : "Choose the individual items to copy."}
              </Typography>
              {(() => {
                const shownNodes = focus ? (() => { const f = nodes.filter((n) => n.type === "wiki_pages" || n.type === "attachments" || /wiki_pages|attachments/.test(n.property)); return f.length > 0 ? f : nodes; })() : nodes;
                return (
                  <>
                    <Box style={{ border: "1px solid var(--card-border)", borderRadius: "var(--radius-sm)", padding: "var(--space-2)", maxHeight: "44vh", overflowY: "auto" }}>
                      {shownNodes.length === 0 ? <Typography component="p" variant="inherit" className={styles.fieldHint}>Canvas returned no selectable items.</Typography> : shownNodes.map((n) => renderNode(n, 0))}
                    </Box>
                    {focus && <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>Showing this course&apos;s pages and files. Expand a group and tick the items to copy.</Typography>}
                  </>
                );
              })()}
              <Box style={{ display: "grid", gap: "var(--space-3)", alignItems: "center", paddingTop: "var(--space-2)", borderTop: "1px solid var(--card-border)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                <Button variant="contained" size="small" onClick={() => void submitItems()} disabled={running || props.size === 0 || purgeBlocked}>
                  {running
                    ? "Working…"
                    : isExport && selectedCourses.size > 1
                      ? `Copy ${props.size} item${props.size === 1 ? "" : "s"} to ${selectedCourses.size} courses`
                      : `Copy ${props.size} selected`}
                </Button>
                {statusText && <Box component="span" className={styles.fieldHint} style={{ margin: 0 }}>{statusText}</Box>}
              </Box>
              {error && <Typography component="p" variant="inherit" className={styles.error}>{error}</Typography>}
            </>
          ) : (
            <>
              <Box className={styles.field}>
                <FormLabel>{focus ? "Pick a course" : isExport ? "Copy to these courses" : "Import from these courses"}</FormLabel>
                {coursesState === "loading" ? (
                  <LoadingStatus component="p" className={styles.fieldHint}>Loading courses…</LoadingStatus>
                ) : coursesState === "error" ? (
                  <Typography component="p" variant="inherit" className={styles.error}>{error}</Typography>
                ) : courses.length === 0 ? (
                  <Typography component="p" variant="inherit" className={styles.fieldHint}>No other courses on this institution.</Typography>
                ) : (
                  <Box style={{ maxHeight: 180, overflowY: "auto", border: "1px solid var(--field-border)", borderRadius: "var(--radius-sm)", padding: "var(--space-2)", display: "grid", gap: "var(--space-1)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
                    {courses.map((c) => (
                      <FormControlLabel
                        key={c.id}
                        control={<Checkbox size="small" checked={selectedCourses.has(c.id)} onChange={() => setSelectedCourses((s) => toggleIn(s, c.id))} disabled={running} />}
                        label={c.name}
                        style={{ margin: 0 }}
                      />
                    ))}
                  </Box>
                )}
                <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>
                  {focus ? "Pick the course to copy a page or file from." : (
                    <>
                      {selectedCourses.size} selected.{" "}
                      {isExport ? "This course's content is copied into each." : "Each course's content is copied into this one."}
                    </>
                  )}
                </Typography>
              </Box>

              {!focus && (
                <Box className={styles.field}>
                  <FormLabel htmlFor="copy-granularity">What to copy</FormLabel>
                  <TextField
                    id="copy-granularity"
                    select
                    size="small"
                    fullWidth
                    value={granularity}
                    onChange={(e) => setGranularity(e.target.value as "all" | "types" | "items")}
                    disabled={running}
                  >
                    <MenuItem value="all">All content</MenuItem>
                    <MenuItem value="types">Specific content types</MenuItem>
                    <MenuItem value="items" disabled={!isExport && selectedCourses.size > 1}>
                      Specific items{!isExport && selectedCourses.size > 1 ? " (one source only)" : ""}
                    </MenuItem>
                  </TextField>
                </Box>
              )}

              {granularity === "types" && (
                <Box style={{ display: "grid", gap: "var(--space-2)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                  {COURSE_COPY_TYPES.map((t) => (
                    <FormControlLabel
                      key={t.key}
                      control={<Checkbox size="small" checked={types.has(t.key)} onChange={() => setTypes((s) => toggleIn(s, t.key))} disabled={running} />}
                      label={t.label}
                      style={{ margin: 0, width: "140px" }}
                    />
                  ))}
                </Box>
              )}

              {granularity === "items" && !focus && (
                <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>
                  {isExport
                    ? "Canvas prepares the content first; you'll pick the items, then they're copied into every selected course."
                    : "Canvas prepares the course first; you'll then pick the individual items."}
                </Typography>
              )}

              {!focus && (
                <Box className={styles.field}>
                  <FormControlLabel
                    control={<Checkbox size="small" checked={purgeEnabled} onChange={(e) => setPurgeEnabled(e.target.checked)} disabled={running} />}
                    label={isExport ? "Clear destination courses before copying" : "Clear this course before importing"}
                    style={{ margin: 0 }}
                  />
                  {purgeEnabled && (
                    <>
                      <Box style={{ display: "grid", gap: "var(--space-2)", marginTop: "var(--space-2)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                        {PURGE_TYPES.map((t) => (
                          <FormControlLabel
                            key={t.key}
                            control={<Checkbox size="small" checked={purgeTypes.has(t.key)} onChange={() => setPurgeTypes((s) => toggleIn(s, t.key))} disabled={running} />}
                            label={t.label}
                            style={{ margin: 0, width: "130px" }}
                          />
                        ))}
                      </Box>
                      <FormControlLabel
                        control={<Checkbox size="small" checked={purgeConfirm} onChange={(e) => setPurgeConfirm(e.target.checked)} disabled={running} />}
                        label={
                          <Box component="span" className={styles.fieldHint} style={{ margin: 0, color: "var(--danger)" }}>
                            Permanently delete the checked content from {isExport ? "each destination course" : "this course"}{" "}
                            before copying. This cannot be undone.
                          </Box>
                        }
                        style={{ marginTop: "var(--space-2)", alignItems: "flex-start" }}
                      />
                    </>
                  )}
                </Box>
              )}

              <Box style={{ display: "grid", gap: "var(--space-3)", alignItems: "center", paddingTop: "var(--space-2)", borderTop: "1px solid var(--card-border)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                <Button variant="contained" size="small" onClick={() => void start()} disabled={running || selectedCourses.size === 0 || purgeBlocked}>
                  {running
                    ? "Working…"
                    : granularity === "items"
                      ? "Continue"
                      : isExport
                        ? `Copy to ${selectedCourses.size} course${selectedCourses.size === 1 ? "" : "s"}`
                        : "Import to this course"}
                </Button>
                {running && statusText && <Box component="span" className={styles.fieldHint} style={{ margin: 0 }}>{statusText}</Box>}
              </Box>
              {error && coursesState !== "error" && <Typography component="p" variant="inherit" className={styles.error}>{error}</Typography>}
            </>
          )}
        </Box>
    </ModalShell>
  );
}

// ── Files (CRUD on the course's Files area) ───────────────────────────────────

