"use client";

import Box from "@mui/material/Box";
import FormLabel from "@mui/material/FormLabel";
import Typography from "@mui/material/Typography";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Button from "@mui/material/Button";
import {
  listCourseContentAction,
  listAddableContentAction,
} from "../actions";
import CoursePicker from "./CoursePicker";
import InstitutionSwitcher from "./InstitutionSwitcher";
import type {
  CanvasModule,
  CanvasPageSummary,
  CanvasAddableContent,
} from "@/lib/canvas-modules";
import { parseCanvasCourseId } from "@/lib/canvas-url";
import { useLlmProvider } from "@/lib/llm-provider";
import { useInstitutionSelection } from "@/lib/institutions";
import { useSupabase } from "@/context/SupabaseProvider";
import { readExportCourseContentById } from "@/lib/lms-export-source";
import type { ExportCourseContent } from "@/lib/lms-export-source";
import {
  describeExportFallbackAfterLiveFailure,
  describeLiveSelectionNeedsInstitution,
} from "@/lib/course-picker-availability";
import type { ContentSourceContext } from "./content-tab/contentSourceGating";
import styles from "../page.module.css";
import {
  CONTENT_URL_KEY,
  type ContentView,
} from "./content-tab/constants";
import type { LoadState } from "./content-tab/types";
import {
  parseContentSelection,
  serializeContentSelection,
  contentSelectionKey,
  EMPTY_CONTENT_SELECTION,
  type ContentSelection,
} from "./content-tab/content-selection";
import { PageEditorModal } from "./content-tab/PageEditorModal";
import { PagesView } from "./content-tab/PagesView";
import { CourseCopyModal } from "./content-tab/CourseCopyModal";
import { FilesView } from "./content-tab/FilesView";
import { ModulesView } from "./content-tab/ModulesView";
import { CourseItemsView } from "./content-tab/CourseItemsView";
import { AnnouncementsExportSection } from "./content-tab/AnnouncementsExportSection";
import ContentDiagnosticLogSection from "./content-tab/ContentDiagnosticLogSection";
import {
  contentDiagnosticLogView,
  recordContentDiagnosticEntry,
  type ContentDiagnosticLogState,
  type ContentDiagnosticOperation,
} from "./content-tab/contentDiagnosticLog";
// EXPORT_COURSES_SELECTABLE and the two load-recovery helpers below used to
// live here as module-level code with no React state of their own; moved to
// their own leaf module once this file was pressing on the repo's 1000-line
// ceiling (src/file-size-ceiling.structure.test.ts) - see that module's own
// header comment for the full account of why this was the seam chosen.
import {
  EXPORT_COURSES_SELECTABLE,
  tryExportFallbackForFailedLiveRead,
  backfillCanvasUrlForExportSelection,
} from "./content-tab/content-load-recovery";

export default function ContentTab({
  view,
  inbox,
  versionControl,
}: {
  view: ContentView;
  inbox?: ReactNode;
  versionControl?: ReactNode;
}) {
  const { active: activeInstitution } = useInstitutionSelection();
  const [provider] = useLlmProvider();
  const { supabase } = useSupabase();

  // Which course, and which of its two Course Content sources (live Canvas,
  // or a stored export - src/lib/lms-export-source) to read from. Replaces
  // the bare Canvas-URL string this tab used to persist directly: an
  // export-only course_hub row has no Canvas URL at all, so a plain string
  // could never name it (docs/REGRESSION.md entry 263's Limits). See
  // content-tab/content-selection.ts for the persisted shape and its
  // migration from that legacy bare string.
  const [selection, setSelection] = useState<ContentSelection>(() =>
    typeof window !== "undefined" ? parseContentSelection(localStorage.getItem(CONTENT_URL_KEY)) : EMPTY_CONTENT_SELECTION
  );
  // The live Canvas URL, derived from `selection` - "" whenever the active
  // selection is export-sourced (there may be no Canvas URL for that course
  // at all). Every prop/effect below that talks to the live Canvas API
  // (ensureTargets, ModulesView/FilesView, the copy/import buttons) keys off
  // this exactly as it did when it was the state variable directly, so an
  // export-sourced selection naturally disables all of them rather than
  // needing a separate guard at each call site.
  const courseUrl = selection.source === "live" ? selection.courseUrl : "";
  // The export counterpart of `courseUrl` above: an export selection's own
  // course_hub row id, undefined whenever the active selection is live
  // (there is no such row id to name for a live-only course). FINDING 1 fix
  // (docs/REGRESSION.md entry 274): `courseUrl` collapses to "" for EVERY
  // export selection, so it can never identify one on its own - this is the
  // identifier ModulesView/useSelectionDownload actually need to reach POST
  // /api/lms-export/selection's export branch (route.ts's own
  // readExportCourseContentById). Threaded through exactly the way
  // `courseUrl` already is, never replacing it - other callers of `courseUrl`
  // (live-only ones) are unaffected.
  const exportCourseId = selection.source === "export" ? selection.courseId : undefined;
  const [courseName, setCourseName] = useState("");
  const [modules, setModules] = useState<CanvasModule[]>([]);
  const [pages, setPages] = useState<CanvasPageSummary[]>([]);
  // The second Course Content source (a stored LMS export, read instead of
  // the live Canvas API - src/lib/lms-export-source). Populated by
  // loadContent's "export" branch below, reached once the picker
  // (CoursePicker's "Courses with a saved export" section) selects an
  // export-sourced course. REAL STATE, not a ref: ModulesView renders
  // `exportContent.modules` (via display-module-tree.ts's converters) once
  // the type widening entry 264 check 9 named is in place, so a change here
  // now needs to trigger a re-render, unlike when this was write-only.
  // Kept separate from `modules`/`pages` rather than merged into them
  // because those two are typed for the live shape (ModulesView/PagesView
  // expect CanvasModule[]/CanvasPageSummary[]); an export-sourced course
  // cannot fill that shape without fabricating Canvas-only fields (see
  // lms-export-source's header comment), so it gets its own slot instead of
  // a forced, lossy cast.
  const [exportContent, setExportContent] = useState<ExportCourseContent | null>(null);
  // Which Course Content source is active, and whether a live Canvas course
  // is linked to write to - see content-tab/contentSourceGating.ts. A live
  // selection always has one (it IS that course); an export selection's
  // persisted shape (content-tab/content-selection.ts) carries no canvasUrl
  // at all, so whether this course ALSO has a live Canvas course linked is
  // not yet knowable here - `false` is the honest, if conservative, answer
  // until a course_hub read threads that fact through too (a real, called-
  // out follow-up, not a fabrication: it only ever makes gating STRICTER,
  // never lets an ungated write through).
  const sourceContext: ContentSourceContext = useMemo(
    () => ({ source: selection.source === "export" ? "export" : "canvas", hasLiveCourse: selection.source !== "export" }),
    [selection.source]
  );
  const [targets, setTargets] = useState<CanvasAddableContent | null>(null);
  const targetsLoadingRef = useRef(false);

  // Content Diagnostic Log (content-tab/contentDiagnosticLog.ts). That module
  // no longer owns a store: it records into, and reads back from, the ONE
  // app-wide session log (src/lib/session-diagnostic-log.ts) that Settings >
  // Diagnostics downloads - so nothing this tab records can be missing from a
  // file offered as "everything that happened this session". In memory for
  // the page session only, never persisted (see that module's header).
  //
  // `diagLog` is a derived SNAPSHOT, not the state itself, which is why the
  // record and the re-read below are two separate statements: the write must
  // happen exactly once per call, and a setState updater can be invoked twice
  // under StrictMode. `recordDiag` stays the sole write path every call site
  // goes through, and still owns nothing itself (scrubbing, capping and
  // ordering all live in the session log), so each call site stays a
  // one-liner.
  const [diagLog, setDiagLog] = useState<ContentDiagnosticLogState>(() => contentDiagnosticLogView());
  const recordDiag = (
    operation: ContentDiagnosticOperation,
    course: string,
    outcome: "success" | "failure",
    error?: string
  ) => {
    recordContentDiagnosticEntry({ at: new Date().toISOString(), operation, institution: activeInstitution || "", course, outcome, error });
    setDiagLog(contentDiagnosticLogView());
  };

  // Lazily fetch the existing-content lists the first time a picker needs them.
  const ensureTargets = async () => {
    if (targets || targetsLoadingRef.current || !courseUrl) return;
    targetsLoadingRef.current = true;
    const result = await listAddableContentAction(courseUrl, activeInstitution || undefined);
    targetsLoadingRef.current = false;
    // Previously silent on failure: `targets` just stayed null forever with
    // no note anywhere - exactly the "explains itself badly" case this log
    // exists for (see contentDiagnosticLog.ts's own header on why
    // "list_addable_content" is one of the four instrumented operations).
    if (!("error" in result)) {
      setTargets(result.content);
      recordDiag("list_addable_content", courseName || courseUrl, "success");
    } else {
      recordDiag("list_addable_content", courseName || courseUrl, "failure", result.error);
    }
  };
  const [loadState, setLoadState] = useState<LoadState>(() => {
    if (typeof window === "undefined") return { status: "idle", message: "" };
    const sel = parseContentSelection(localStorage.getItem(CONTENT_URL_KEY));
    const hasTarget = sel.source === "export" ? !!sel.courseId : !!parseCanvasCourseId(sel.courseUrl);
    // AC3 / REGRESSION entry 295 check 2: this used to require
    // `activeInstitution` regardless of source, so an export target sat in
    // "idle" (not "loading") until an acronym was registered even though
    // the mount effect below is about to restore it with no institution at
    // all. An export target only ever needs `hasTarget` - the mount
    // effect's export branch runs unconditionally - while a live target
    // still needs an institution, since its branch resolves the Canvas
    // host from it exactly as before.
    const willAutoLoad = hasTarget && (sel.source === "export" || !!activeInstitution);
    return { status: willAutoLoad ? "loading" : "idle", message: "" };
  });
  // In-flight silent reloads (reload()). A counter so overlapping reloads do
  // not clear the indicator when the first one settles.
  const [reloadsInFlight, setReloadsInFlight] = useState(0);
  const refreshing = reloadsInFlight > 0;
  const [note, setNote] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  // S1 (docs/ux-audit-files-content.md): this one node is the sole
  // reporting channel for every bulk-bar outcome in ModulesView and every
  // hook under it (setNote is threaded all the way down) - and it renders a
  // full screen above the sticky module list an instructor is usually
  // scrolled into when a bulk action finishes, with no aria-live to
  // announce it either. noteRef + the effect below scroll the note into
  // view whenever it transitions from null, so the result lands somewhere
  // visible near the click that produced it; role="status"/"alert" +
  // aria-live below make it audible to a screen reader too.
  const noteRef = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => {
    if (note) {
      noteRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [note]);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorPageUrl, setEditorPageUrl] = useState<string | null>(null);
  // Course copy/import tool: "export" copies this course out, "import" pulls in.
  const [copyMode, setCopyMode] = useState<"export" | "import" | null>(null);

  // Focus restoration (docs/modal-focus-restoration-acceptance-criteria.md,
  // wave R3 slice A): both PageEditorModal and CourseCopyModal have their
  // OPEN state here, so per decision 4 (one ref per dialog, not per opener)
  // both dialogs' captured refs live here too, even though most of their
  // openers sit in child components one or two boundaries away
  // (ModuleItemRow.tsx, BulkItemsSection.tsx and ModulesHeaderBar.tsx all
  // receive a sibling trigger callback the same way R2 established -
  // ModulesView.tsx's own onSchedulerTrigger/onBulkUploadTrigger etc. -
  // rather than a ref itself crossing a component boundary). PageEditorModal
  // has FOUR openers across three files (ModuleItemRow.tsx's row
  // "Edit page", BulkItemsSection.tsx's single-item "Edit page", and
  // PagesView.tsx's per-card "Edit" and "New page"); CourseCopyModal has
  // four too (this file's own "Copy to…"/"Import from…" and
  // ModulesHeaderBar.tsx's matching pair, threaded through onExport/onImport
  // exactly as they already are below).
  const pageEditorTriggerRef = useRef<HTMLElement | null>(null);
  const onPageEditorTrigger = (trigger: HTMLElement) => {
    pageEditorTriggerRef.current = trigger;
  };
  const copyModalTriggerRef = useRef<HTMLElement | null>(null);
  const onCopyModalTrigger = (trigger: HTMLElement) => {
    copyModalTriggerRef.current = trigger;
  };

  // Fallback containers (decision 2, AC5). ModulesView.tsx's own row/bulk-bar
  // fallbacks (modulesListFallbackRef, headerFallbackRef - wave R2) live
  // INSIDE that component and are never exposed outward, so they cannot back
  // an opener whose dialog state lives here, one component boundary further
  // out than R2 ever threaded - this file needs its own fallbacks rather
  // than reaching into ModulesView's internals.
  // `resultsHeaderFallbackRef` is the nearer of the two: it wraps
  // CourseCopyModal's own two direct openers below, and - since its render
  // gate is `view !== "modules"`, the same condition that gates PagesView
  // itself on - it is also present whenever either of PagesView's two
  // openers is reachable. It is NOT rendered while on the Modules tab, so for
  // a ModuleItemRow/BulkItemsSection-triggered open this candidate is null at
  // CAPTURE time (open) and useModalDismiss.ts's null filter drops it before
  // the candidate array is even built - it never reaches the close-time
  // connected check, though the outcome is the same: the array collapses to
  // [opener, cardFallbackRef]. `cardFallbackRef` is `styles.card`, the
  // outermost element of this component's own render,
  // which outlives every view switch and both dialogs for as long as this
  // component itself is mounted. Ordered nearest-first per
  // docs/REGRESSION.md entry 291 AC3. Neither is a new wrapper: both refs
  // attach to elements this file already renders below.
  const resultsHeaderFallbackRef = useRef<HTMLElement | null>(null);
  const cardFallbackRef = useRef<HTMLElement | null>(null);

  // Reset to a clean slate during render when the institution changes — the
  // loaded content belonged to the previous school. AC3b / REGRESSION entry
  // 295 check 3 narrows this to a LIVE selection only: an institution
  // acronym is purely a live-Canvas credential selector, so nothing about an
  // export-sourced selection is institution-scoped
  // (readExportCourseContentById is owner-scoped and never calls Canvas).
  // Clearing it unconditionally - as this block used to - would, once AC1
  // lifts the render gate that used to hide this tab whenever there was no
  // institution, introduce a brand-new way to lose an export selection:
  // registering a FIRST acronym (a transition into a non-empty
  // activeInstitution, exactly like any other change here) would wipe it
  // for no reason tied to the content itself. `selection`, `exportContent`,
  // `courseName`, `expanded` and `loadState` are therefore only reset when
  // the selection being replaced is live; a live selection is still cleared
  // exactly as it always was (that content DID belong to the previous
  // school). `modules`/`pages`/`targets` stay unconditional - they are
  // either genuinely stale (live) or already empty/null (export, since
  // loadContent's export branch never populates them), so clearing them is
  // correct either way and does not need the same branch. `prevInstitution`
  // itself is still updated on every pass so this block does not re-fire on
  // the next render.
  const [prevInstitution, setPrevInstitution] = useState(activeInstitution);
  if (activeInstitution !== prevInstitution) {
    setPrevInstitution(activeInstitution);
    setModules([]);
    setPages([]);
    setTargets(null);
    setNote(null);
    setEditorOpen(false);
    if (selection.source !== "export") {
      setExportContent(null);
      setCourseName("");
      setSelection(EMPTY_CONTENT_SELECTION);
      setExpanded(new Set());
      setLoadState({ status: "idle", message: "" });
    }
  }

  // Tell the global AccessibilityProvider which course is loaded so it can scan
  // it in the background; fires on mount and whenever the course/school changes.
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent("ta-course-changed", { detail: { courseUrl, courseName } }));
  }, [courseUrl, courseName, activeInstitution]);

  // `silent` re-fetches without swapping the content for the loading spinner, so
  // a reload keeps the page mounted (scroll position, open accordions, and the
  // selected subtab are all preserved as the modules/pages update in place).
  //
  // `sel` selects both the course AND which of the two Course Content
  // sources to read from - see content-tab/content-selection.ts. A "live"
  // selection hits the live Canvas API via listCourseContentAction and fills
  // `modules`/`pages`, exactly as before source selection existed. An
  // "export" selection reads the course's stored LMS export instead
  // (src/lib/lms-export-source) and fills `exportContent` instead - that
  // shape cannot be forced into `modules`/`pages` (typed for the live shape
  // ModulesView/PagesView expect) without fabricating Canvas-only fields an
  // export never carries, so it gets its own slot (ModulesView converts it
  // to the shared display model - src/app/components/content-tab/
  // display-module-tree.ts - rather than this component doing so). Every
  // call site now threads the full selection through (CoursePicker's two
  // sections both resolve to a concrete ContentSelection - see
  // handleSelectCourse/handleSelectExportCourse below), so a live
  // selection's behaviour stays byte-identical to before this parameter
  // existed.
  const loadContent = async (sel: ContentSelection, silent = false) => {
    if (typeof window !== "undefined") localStorage.setItem(CONTENT_URL_KEY, serializeContentSelection(sel));
    if (!silent) setLoadState({ status: "loading", message: "" });
    setNote(null);
    setTargets(null);

    if (sel.source === "export") {
      const result = await readExportCourseContentById(supabase, sel.courseId);
      if ("error" in result) {
        recordDiag("load_course_content", sel.courseId, "failure", result.error);
        if (silent) {
          setNote({ kind: "error", text: result.error });
          return;
        }
        setExportContent(null);
        setCourseName("");
        setLoadState({ status: "error", message: result.error });
        return;
      }
      recordDiag("load_course_content", result.courseName || sel.courseId, "success");
      setCourseName(result.courseName);
      setExportContent(result);
      setModules([]);
      setPages([]);
      // Limit 14 close (entry 315) - see backfillCanvasUrlForExportSelection's
      // own doc comment. Fire-and-forget: never blocks this successful read.
      void backfillCanvasUrlForExportSelection(sel.courseId, result.canvasIdentity);
      if (!silent) setLoadState({ status: "idle", message: "" });
      return;
    }

    const id = parseCanvasCourseId(sel.courseUrl);
    if (!id) {
      // A bare return here left status "loading" with nothing to clear it (a
      // forever spinner on a malformed saved-course link): end in an error.
      const message = "That link does not name a Canvas course.";
      recordDiag("load_course_content", sel.courseUrl, "failure", message);
      if (silent) setNote({ kind: "error", text: message });
      else setLoadState({ status: "error", message });
      return;
    }
    const result = await listCourseContentAction(sel.courseUrl, activeInstitution || undefined);
    if ("error" in result) {
      recordDiag("load_course_content", sel.courseUrl, "failure", result.error);
      // Recovery path (see tryExportFallbackForFailedLiveRead's own comment):
      // the live read failed, but this same course may have a stored
      // instructor-provided export that reads fine. Only ever adds a
      // successful alternative in front of the original live error - never
      // fires for an already-export-sourced `sel` (this is the live branch),
      // and never runs when the live read itself succeeded.
      const fallback = await tryExportFallbackForFailedLiveRead(supabase, sel.courseUrl, activeInstitution || undefined);
      if (fallback) {
        const nextSelection: ContentSelection = { source: "export", courseId: fallback.courseId };
        setSelection(nextSelection);
        if (typeof window !== "undefined") localStorage.setItem(CONTENT_URL_KEY, serializeContentSelection(nextSelection));
        recordDiag("load_course_content", fallback.content.courseName || fallback.courseId, "success");
        setCourseName(fallback.content.courseName);
        setExportContent(fallback.content);
        setModules([]);
        setPages([]);
        setNote({ kind: "error", text: describeExportFallbackAfterLiveFailure(result.error) });
        if (!silent) setLoadState({ status: "idle", message: "" });
        return;
      }
      if (silent) {
        // Keep the current content rather than blanking it on a background refresh.
        setNote({ kind: "error", text: result.error });
        return;
      }
      setModules([]);
      setPages([]);
      setCourseName("");
      setLoadState({ status: "error", message: result.error });
      return;
    }
    recordDiag("load_course_content", result.courseName || sel.courseUrl, "success");
    setCourseName(result.courseName);
    setModules(result.modules);
    setPages(result.pages);
    setExportContent(null);
    if (!silent) setLoadState({ status: "idle", message: "" });
  };

  // Auto-load the remembered course/source on mount (await-first so no sync
  // setState). Mirrors loadContent's non-silent branches rather than calling
  // loadContent itself, so a `cancelled` flag can guard every setState
  // individually against an unmount/institution-swap race during the initial
  // fetch - loadContent is otherwise only ever called from user-driven
  // handlers, which don't need that guard.
  useEffect(() => {
    const sel =
      typeof window !== "undefined" ? parseContentSelection(localStorage.getItem(CONTENT_URL_KEY)) : EMPTY_CONTENT_SELECTION;
    let cancelled = false;

    // AC3 / REGRESSION entry 295 check 2: the `if (!activeInstitution)
    // return;` guard used to sit here, before this branch even looked at
    // `sel.source`, so a remembered EXPORT selection was never restored
    // without an institution either - even though restoring it calls
    // `readExportCourseContentById`, which is owner-scoped and never calls
    // Canvas, so it needs no acronym at all. The guard is intentionally NOT
    // deleted (only moved into the live branch below, after this export
    // branch has already run): the live branch's
    // `listCourseContentAction(sel.courseUrl, activeInstitution || undefined)`
    // genuinely resolves the Canvas host from the acronym, so firing it with
    // no institution for every remembered live course would be wrong.
    if (sel.source === "export") {
      if (!sel.courseId) return;
      (async () => {
        const result = await readExportCourseContentById(supabase, sel.courseId);
        if (cancelled) return;
        if ("error" in result) {
          recordDiag("load_course_content", sel.courseId, "failure", result.error);
          setLoadState({ status: "error", message: result.error });
          return;
        }
        recordDiag("load_course_content", result.courseName || sel.courseId, "success");
        setCourseName(result.courseName);
        setExportContent(result);
        setModules([]);
        setPages([]);
        // Limit 14 close (entry 315) - see backfillCanvasUrlForExportSelection's
        // own doc comment. Fire-and-forget: touches no component state, so it
        // needs no `cancelled` guard the setState calls above do.
        void backfillCanvasUrlForExportSelection(sel.courseId, result.canvasIdentity);
        setLoadState({ status: "idle", message: "" });
      })();
      return () => {
        cancelled = true;
      };
    }

    // Live branch only, per the comment above: unlike the export branch,
    // this one genuinely cannot proceed without an institution, since it is
    // what resolves the Canvas host to fetch from.
    if (!activeInstitution) return;
    if (!parseCanvasCourseId(sel.courseUrl)) return;
    (async () => {
      const result = await listCourseContentAction(sel.courseUrl, activeInstitution || undefined);
      if (cancelled) return;
      if ("error" in result) {
        recordDiag("load_course_content", sel.courseUrl, "failure", result.error);
        // Same recovery path as loadContent's live branch above (see
        // tryExportFallbackForFailedLiveRead's own comment) - a second await,
        // so `cancelled` is checked again before any setState it reaches.
        const fallback = await tryExportFallbackForFailedLiveRead(supabase, sel.courseUrl, activeInstitution || undefined);
        if (cancelled) return;
        if (fallback) {
          const nextSelection: ContentSelection = { source: "export", courseId: fallback.courseId };
          setSelection(nextSelection);
          if (typeof window !== "undefined") localStorage.setItem(CONTENT_URL_KEY, serializeContentSelection(nextSelection));
          recordDiag("load_course_content", fallback.content.courseName || fallback.courseId, "success");
          setCourseName(fallback.content.courseName);
          setExportContent(fallback.content);
          setModules([]);
          setPages([]);
          setNote({ kind: "error", text: describeExportFallbackAfterLiveFailure(result.error) });
          setLoadState({ status: "idle", message: "" });
          return;
        }
        setLoadState({ status: "error", message: result.error });
        return;
      }
      recordDiag("load_course_content", result.courseName || sel.courseUrl, "success");
      setCourseName(result.courseName);
      setModules(result.modules);
      setPages(result.pages);
      setLoadState({ status: "idle", message: "" });
    })();
    return () => {
      cancelled = true;
    };
    // Mount-only: switching institutions clears a LIVE selection via the
    // narrowed AC3b reset above; an export selection is untouched by an
    // institution change and this effect does not need to re-run for either
    // case.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectCourse = (url: string) => {
    const next: ContentSelection = { source: "live", courseUrl: url };
    setSelection(next);
    setLoadState({ status: "idle", message: "" });
    void loadContent(next);
  };

  const handleSelectExportCourse = (exportCourseId: string) => {
    const next: ContentSelection = { source: "export", courseId: exportCourseId };
    setSelection(next);
    setLoadState({ status: "idle", message: "" });
    void loadContent(next);
  };

  const reload = () => {
    const hasTarget = selection.source === "export" ? !!selection.courseId : !!selection.courseUrl;
    if (hasTarget) {
      // Counter, not a boolean: reloads can overlap. .finally runs on every
      // early return inside loadContent, on completion and on rejection.
      setReloadsInFlight((n) => n + 1);
      void loadContent(selection, true).finally(() => setReloadsInFlight((n) => n - 1));
    }
  };

  const toggleExpand = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const openEditor = (pageUrl: string | null) => {
    setEditorPageUrl(pageUrl);
    setEditorOpen(true);
  };

  const courseId = parseCanvasCourseId(courseUrl);
  // A REMEMBERED live selection with no institution selected (docs/
  // REGRESSION.md entry 295's follow-up finding, filed against the AC1 gate
  // removal above). Before that gate came off, this state rendered nothing
  // at all - the whole tab body sat behind `{activeInstitution && ...}`. Now
  // it is reachable for real (an instructor can remove their last acronym,
  // or arrive before selecting one) and the mount effect deliberately does
  // NOT fetch for it (the live branch needs an acronym to resolve a Canvas
  // host), so `loadState` stays "idle" while `courseId` still parses truthy
  // from localStorage. Left alone, `loaded` below would read true with
  // nothing fetched - ModulesView would render with `modules={[]}` and no
  // note, an EMPTY COURSE THAT LOOKS REAL, precisely the failure mode
  // REGRESSION entry 264 check 9 warned about ("An empty course that looks
  // real is a worse failure than an absent option"). `loaded` is therefore
  // forced false in this case, and the render below shows
  // `describeLiveSelectionNeedsInstitution()` in place of the generic
  // "Load a course above..." empty state. An EXPORT selection is untouched -
  // it needs no acronym at all, so this only ever narrows the live path.
  const liveSelectionNeedsInstitution = selection.source !== "export" && !!courseId && !activeInstitution;
  // An export-source selection needs no Canvas course id to be "loaded" -
  // that is exactly the structural gap this feature closes (see this file's
  // header intent in the assignment: a course_hub row with no canvasUrl was
  // previously unreachable here because `loaded` hard-gated on courseId).
  // A live selection behaves exactly as before, except for the
  // `liveSelectionNeedsInstitution` case just above.
  const loaded = useMemo(
    () =>
      !liveSelectionNeedsInstitution &&
      loadState.status === "idle" &&
      (selection.source === "export" ? !!selection.courseId : !!courseId),
    [loadState.status, selection, courseId, liveSelectionNeedsInstitution]
  );
  // Subtabs that act on the course loaded here. The rest (Announcements,
  // Inbox) carry their own course picker / are institution-scoped, so they work
  // without loading a course in this tab.
  //
  // "assignments" and "quizzes" are added here alongside "modules"/"pages"/
  // "files" (D4r, docs/assignments-quizzes-tabs-acceptance-criteria.md): this
  // boolean is NOT derived from LMS_VIEWS or any other single source of
  // truth, so a view left out here silently loses the shared course picker,
  // the reload control and the loading/empty states below - it fails with no
  // error at all, unlike LMS_VIEW_PRESENCE (manual-rail.ts, a TypeScript
  // exhaustiveness check) or validateLmsViewsCompleteness (a test-time
  // guard). CourseItemsView needs exactly the same course-loaded machinery
  // FilesView already gets - a flat list over one loaded course - so both
  // new views belong in this hardcoded list for the same reason "files" is
  // in it.
  const courseTab =
    view === "modules" || view === "assignments" || view === "quizzes" || view === "pages" || view === "files";

  return (
    <Box
      className={styles.card}
      // Focus-restoration fallback of last resort (see this file's own refs
      // block above) - outlives every view switch and both PageEditorModal
      // and CourseCopyModal, so it is only ever reached when a nearer
      // candidate is unavailable.
      ref={(el: HTMLDivElement | null) => {
        cardFallbackRef.current = el;
      }}
      // tabIndex={-1} is required for the .focus() call above to do anything
      // (useModalDismiss.ts), but this is this tab's ENTIRE outermost div - a
      // much larger surface than this pattern's precedent (a module-list
      // wrapper). In Chrome/Safari a mousedown on anything non-focusable
      // inside it now focuses the container; harmless to the mechanism
      // (nothing reads document.activeElement) and :focus-visible should
      // suppress a ring on pointer input, but the blast radius is real and
      // was otherwise unrecorded (wave R3 bug report finding 4).
      tabIndex={-1}
    >

      {view !== "version-control" && (
        <Box className={styles.field}>
          <FormLabel>Institution</FormLabel>
          <InstitutionSwitcher metric="both" />
        </Box>
      )}

      {/*
       * AC1 / REGRESSION entry 295 check 1: this Fragment used to be wrapped
       * in `{activeInstitution && ( ... )}`, gating the course picker, the
       * export chip section, the loading/empty states and
       * ModulesView/PagesView/FilesView themselves behind a live-Canvas
       * credential. An institution acronym is nothing but that credential
       * selector (see EXPORT_COURSES_SELECTABLE's comment above); reading a
       * stored export needs no credential at all -
       * `readExportCourseContentById` is owner-scoped and never calls
       * Canvas - so gating the WHOLE tab on one meant an instructor with no
       * live LMS connection and no registered acronym could not reach
       * content that is defined by not needing one. The InstitutionSwitcher
       * block above is unchanged and still self-degrades with its own
       * "No institutions yet..." hint (InstitutionSwitcher.tsx:19); that
       * wording is deliberately not duplicated here, per AC1. Per AC6/AC8,
       * nothing below gained a new guard when this wrapper came off: every
       * live-only call site (ensureTargets, loadContent's live branch,
       * CourseCopyModal, PageEditorModal, FilesView, ModulesView's acronym
       * prop) still passes `activeInstitution || undefined` unchanged and
       * is independently self-disabling because it keys on `courseUrl`,
       * which is "" for every export selection - verified per call site in
       * the "Reuse notes" section of
       * docs/export-only-course-content-acceptance-criteria.md.
       */}
      <>
          {/* DEV_LOOP.md's downloadable-log rule: "displayed in a prominent
              location". Placed above the course picker itself - never gated
              on the log having any entries yet (contentDiagnosticLog.ts's own
              summary line always states that recording is active), so a
              failure on the very first course-listing attempt is still
              covered. */}
          {courseTab && (
            <ContentDiagnosticLogSection
              log={diagLog}
              currentInstitution={activeInstitution || ""}
              currentCourse={courseName || courseUrl || (selection.source === "export" ? selection.courseId : "")}
            />
          )}

          {courseTab && (
            <CoursePicker
              activeInstitution={activeInstitution}
              courseUrl={courseUrl}
              onSelect={handleSelectCourse}
              loadError={loadState.status === "error" ? loadState.message : null}
              courseName={courseName}
              showExportCourses={EXPORT_COURSES_SELECTABLE}
              selectedExportCourseId={selection.source === "export" ? selection.courseId : null}
              onSelectExport={handleSelectExportCourse}
              onDiagnostic={(event) => recordDiag(event.operation, "", event.outcome, event.error)}
            />
          )}

          {courseTab && view !== "modules" && loaded && (
            <Box
              className={styles.resultsHeader}
              // Focus-restoration fallback (this file's own refs block
              // above) - the nearer of this file's two candidates; see that
              // comment for why it doubles as the fallback for PagesView's
              // openers too.
              ref={(el: HTMLDivElement | null) => {
                resultsHeaderFallbackRef.current = el;
              }}
              tabIndex={-1}
            >
              <Typography component="h2" variant="h5">{courseName || "Course content"}</Typography>
              <Box className={styles.ccBar} style={{ padding: 0 }}>
                <Box className={styles.ccBarGroup}>
                  <Box component="span" className={styles.ccBarLabel}>Course copy</Box>
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={(e) => {
                      onCopyModalTrigger(e.currentTarget);
                      setCopyMode("export");
                    }}
                    disabled={!courseId}
                    title="Copy this course's content into other courses"
                  >
                    Copy to…
                  </Button>
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={(e) => {
                      onCopyModalTrigger(e.currentTarget);
                      setCopyMode("import");
                    }}
                    disabled={!courseId}
                    title="Import another course's content into this one"
                  >
                    Import from…
                  </Button>
                </Box>

                <Box component="span" className={styles.ccBarDivider} aria-hidden="true" />

                <Button
                  variant="outlined"
                  size="small"
                  onClick={reload}
                  disabled={busy || refreshing}
                  title="Reload this course's content"
                >
                  {refreshing && <Box component="span" className={styles.spinner} aria-hidden="true" />}
                  {refreshing ? "Refreshing…" : "Refresh"}
                </Button>
              </Box>
            </Box>
          )}

          {courseTab && copyMode && courseId && (
            <CourseCopyModal
              mode={copyMode}
              courseUrl={courseUrl}
              currentCourseId={courseId}
              acronym={activeInstitution || undefined}
              onClose={() => setCopyMode(null)}
              onDone={() => {
                setCopyMode(null);
                if (copyMode === "import") reload();
              }}
              restoreFocusRef={copyModalTriggerRef}
              fallbackFocusRefs={[resultsHeaderFallbackRef, cardFallbackRef]}
            />
          )}

          {note && (
            <Typography component="p" variant="inherit"
              ref={noteRef}
              role={note.kind === "error" ? "alert" : "status"}
              aria-live="polite"
              className={note.kind === "error" ? styles.error : styles.fieldHint}
            >
              {note.text}
            </Typography>
          )}

          {courseTab && loadState.status === "loading" && (
            <Box className={styles.loadingState} role="status" aria-live="polite">
              <Box component="span" className={styles.spinner} aria-hidden="true" />
              <Box>
                <Typography component="p" variant="inherit" className={styles.loadingTitle}>Loading course content…</Typography>
              </Box>
            </Box>
          )}

          {courseTab && !loaded && loadState.status !== "loading" && (
            <Typography component="p" variant="inherit" className={styles.emptyState}>
              {liveSelectionNeedsInstitution
                ? describeLiveSelectionNeedsInstitution()
                : `Load a course above to work with its ${view}.`}
            </Typography>
          )}

          {view === "inbox" ? (
            inbox
          ) : !loaded ? null : view === "modules" ? (
            <>
            <ModulesView
              // Remounts ModulesView (and its useModuleSelection instance) whenever
              // the loaded course OR source changes, so a bulk selection made in one
              // course can never be read - or acted on - against a different course's
              // module/item ids. useModuleSelection already self-prunes any
              // selected key/id that stops matching the current `modules` prop
              // (see pruneSelectionForModules in useModuleSelection.ts), which
              // covers this today since Canvas ids are unique across courses -
              // but that's incidental, not a guarantee this component should lean
              // on, so it's paired with an explicit reset here.
              //
              // Keyed on contentSelectionKey(selection), NOT the plain `courseUrl`
              // this used to key on: `courseUrl` collapses to "" for EVERY
              // export-only course (there is no Canvas URL at all), so two
              // DIFFERENT export-only courses would otherwise share one key and
              // never remount between them - letting useModuleSelection's Sets and
              // useLmsGeneration's preview state leak from one course into the
              // other (docs/REGRESSION.md entry 260 checks 1/2).
              key={contentSelectionKey(selection)}
              courseUrl={courseUrl}
              exportCourseId={exportCourseId}
              acronym={activeInstitution || undefined}
              modules={modules}
              exportModules={exportContent?.modules}
              sourceContext={sourceContext}
              targets={targets}
              ensureTargets={() => void ensureTargets()}
              busy={busy}
              expanded={expanded}
              onToggleExpand={toggleExpand}
              onEditPage={(pageUrl) => openEditor(pageUrl)}
              onPageEditorTrigger={onPageEditorTrigger}
              setModules={setModules}
              reload={reload}
              setNote={setNote}
              setBusy={setBusy}
              courseName={courseName}
              onExport={() => setCopyMode("export")}
              onImport={() => setCopyMode("import")}
              onCopyModalTrigger={onCopyModalTrigger}
              refreshing={refreshing}
              canCopy={!!courseId}
            />
            {/* AC5: sibling to the modules render, not nested inside
                ModulesView (already at the repo's 1000-line file cap) - see
                AnnouncementsExportSection.tsx's own header comment. Renders
                nothing (and exportContent is null for a live-Canvas
                selection) unless the active source is an export that
                actually carries announcements. */}
            {exportContent && exportContent.announcements.length > 0 && (
              <AnnouncementsExportSection announcements={exportContent.announcements} />
            )}
            </>
          ) : view === "pages" ? (
            <PagesView
              pages={pages}
              onNewPage={() => openEditor(null)}
              onEditPage={(pageUrl) => openEditor(pageUrl)}
              onPageEditorTrigger={onPageEditorTrigger}
              sourceContext={sourceContext}
            />
          ) : view === "files" ? (
            <FilesView
              courseUrl={courseUrl}
              acronym={activeInstitution || undefined}
              modules={modules}
              sourceContext={sourceContext}
            />
          ) : view === "assignments" ? (
            <CourseItemsView
              // Finding 8 (docs/assignments-quizzes-tabs-acceptance-criteria.md
              // review): same remount-on-course/source-switch key ModulesView
              // uses above, for the same reason - a flat selection made
              // against one course must never be read, or acted on, against a
              // different course's item ids. Today a stale selection cannot
              // actually survive a course switch here either way, but only
              // incidentally (handleSelectCourse's loadContent sets
              // loadState "loading" in the same React batch, which unmounts
              // this branch via the `!loaded ? null` guard above) - exactly
              // the thing ModulesView's own comment says not to lean on.
              key={contentSelectionKey(selection)}
              courseUrl={courseUrl}
              acronym={activeInstitution || undefined}
              kind="Assignment"
              sourceContext={sourceContext}
              setNote={setNote}
            />
          ) : view === "quizzes" ? (
            <CourseItemsView
              key={contentSelectionKey(selection)}
              courseUrl={courseUrl}
              acronym={activeInstitution || undefined}
              kind="Quiz"
              sourceContext={sourceContext}
              setNote={setNote}
            />
          ) : null}
      </>

      {view === "version-control" && versionControl}

      {editorOpen && courseId && (
        <PageEditorModal
          courseUrl={courseUrl}
          acronym={activeInstitution || undefined}
          provider={provider}
          pageUrl={editorPageUrl}
          onClose={() => setEditorOpen(false)}
          onSaved={reload}
          restoreFocusRef={pageEditorTriggerRef}
          fallbackFocusRefs={[resultsHeaderFallbackRef, cardFallbackRef]}
        />
      )}
    </Box>
  );
}
