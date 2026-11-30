"use client";

// Thin orchestrator for the Courses tab (Phase 2 of the tiles -> table
// redesign). Owns cross-cutting state (form open/closed, previews, the
// Common Resources library) and wires the data/save/import hooks into
// CoursesTable. The table itself, per-row cells, and the row-detail editors
// live under src/app/components/courses/.
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { useEffect, useRef, useState } from "react";
import type { Course } from "@/lib/supabase/courses";
import { resolveFocusedCourse } from "@/lib/in-session-banner-display";
import type { SyllabusTemplateMeta } from "@/lib/supabase/syllabus-templates";
import {
  deleteCourseHubAction,
  getFinalizedSyllabusAction,
  previewFinalizedSyllabusAction,
  syncAllCoursesCalendarAction,
  type SyncAllCoursesCalendarResult,
} from "../actions";
import { filterCoursesBySearch, parseSearchColumn, type SearchColumn } from "@/lib/courses-table-search";
import { parseColumnSet, type SortContext } from "@/lib/courses-table-helpers";
import { downloadDocx } from "@/lib/courses-tab-helpers";
import { useInstitutionSelection } from "@/lib/institutions";
import { setCourseHandoff } from "@/lib/course-handoff";
import { useSupabase } from "@/context/SupabaseProvider";
import TabHeader from "./TabHeader";
import SyllabusPreviewModal, { type SyllabusPreviewPara } from "./SyllabusPreviewModal";
import CsvPreviewModal from "./CsvPreviewModal";
import RubricPreviewModal from "./RubricPreviewModal";
import DocumentPreviewModal from "./DocumentPreviewModal";
import AskAiModal from "./courses/AskAiModal";
import RecommendTextbooksModal from "./courses/RecommendTextbooksModal";
import TextbookPhotoModal from "./courses/TextbookPhotoModal";
import TabShell from "./TabShell";
import styles from "../page.module.css";
import tableStyles from "./courses/CoursesTable.module.css";
import { useCoursesData } from "./courses/useCoursesData";
import { useCourseImportActions } from "./courses/useCourseImportActions";
import { useInlineFieldSave } from "./courses/useInlineFieldSave";
import CoursesTable from "./courses/CoursesTable";
import AddCourseForm from "./courses/AddCourseForm";

const SEARCH_COLUMN_KEY = "ta-courses-search-column";

export interface CoursesTabProps {
  onNavigate: (tab: "course-planning" | "version-control" | "workflows") => void;
  /**
   * A course the instructor picked in the in-session banner and expects to
   * land on, or null for a normal visit. Consumed once: the row is scrolled
   * into view and briefly highlighted, then onFocusHandled clears it so a
   * re-render (or a Back/Forward through the same entry) does not re-fire it.
   */
  focusCourseId?: string | null;
  onFocusHandled?: () => void;
}

export default function CoursesTab({ onNavigate, focusCourseId = null, onFocusHandled }: CoursesTabProps) {
  const { institutions } = useInstitutionSelection();
  const { supabase, user } = useSupabase();
  const {
    courses,
    setCourses,
    syllabi,
    templates,
    setTemplates,
    orgs,
    state,
    refreshing,
    heavyReady,
    error,
    setError,
    load,
    reloadSyllabi,
    notifByCourse,
    lmsErrorByCourse,
    ownedRepos,
    googleCalendarConnected,
  } = useCoursesData();

  const [search, setSearch] = useState("");
  // Which column the search is scoped to ("all" = the legacy global search).
  // Lazy-initialized from localStorage like CoursesTable's own persisted
  // state; validated against the currently visible columns.
  const [searchColumn, setSearchColumnState] = useState<SearchColumn>(() =>
    typeof window === "undefined"
      ? "all"
      : parseSearchColumn(
          localStorage.getItem(SEARCH_COLUMN_KEY),
          parseColumnSet(localStorage.getItem("ta-courses-columns"))
        )
  );
  const setSearchColumn = (column: SearchColumn) => {
    setSearchColumnState(column);
    try {
      localStorage.setItem(SEARCH_COLUMN_KEY, column);
    } catch {
      // Persistence is a convenience; the in-memory choice still applies.
    }
  };
  const [syncingAllCalendars, setSyncingAllCalendars] = useState(false);
  const [calendarSyncResult, setCalendarSyncResult] = useState<SyncAllCoursesCalendarResult | null>(null);
  const [formState, setFormState] = useState<{ mode: "new" } | { mode: "edit"; course: Course } | null>(null);
  const [deleteBusyId, setDeleteBusyId] = useState<string | null>(null);
  const [previewSyllabusId, setPreviewSyllabusId] = useState<string | null>(null);
  const [downloadSyllabusId, setDownloadSyllabusId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ name: string; paragraphs: SyllabusPreviewPara[] } | null>(null);
  const [csvPreview, setCsvPreview] = useState<{ name: string; csv: string } | null>(null);
  const [rubricPreview, setRubricPreview] = useState<{ name: string; rubric: string } | null>(null);
  // The shared document window. `onSave` is omitted for documents with no
  // inline-editable home on the course row (a rubric has none), which makes
  // the window read-only-but-revisable rather than silently dropping edits.
  const [previewCourse, setPreviewCourse] = useState<Course | null>(null);
  const [askAiCourse, setAskAiCourse] = useState<Course | null>(null);
  // F1/F2: the two textbook modals, hosted here exactly like askAiCourse
  // above - cleared on close, no other lifetime tracking needed.
  const [recommendTextbooksCourse, setRecommendTextbooksCourse] = useState<Course | null>(null);
  const [photoTextbookCourse, setPhotoTextbookCourse] = useState<Course | null>(null);
  const [docEdit, setDocEdit] = useState<{
    name: string;
    meta: string;
    text: string;
    onSave?: (text: string) => Promise<void>;
  } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const onCourseUpdated = (course: Course) => setCourses((prev) => prev.map((c) => (c.id === course.id ? course : c)));

  const imports = useCourseImportActions({
    supabase,
    user,
    onCourseUpdated,
    setError,
    reloadSyllabi,
    busyKey,
    setBusyKey,
  });
  const { saveField, savePatch } = useInlineFieldSave(onCourseUpdated, setError);

  const sortCtx: SortContext = {
    syllabusNameById: new Map(syllabi.map((s) => [s.id, s.name])),
    syllabusTemplateNameById: new Map(templates.map((t) => [t.id, t.name])),
  };
  const filteredCourses = filterCoursesBySearch(courses, search, searchColumn, sortCtx);

  // How long the arrived-at row stays tinted. Long enough to find with the
  // eye after the scroll settles, short enough that it reads as "here it is"
  // rather than as a persistent selection the instructor has to dismiss.
  const HIGHLIGHT_MS = 2400;
  const [highlightCourseId, setHighlightCourseId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  // Consume a pending banner focus (see CoursesTabProps.focusCourseId).
  useEffect(() => {
    if (!focusCourseId) return;
    const target = resolveFocusedCourse(courses, focusCourseId);
    // Courses arrive asynchronously, so "no such course" is only meaningful
    // once the load has settled - bailing out here lets the effect re-run
    // when they land rather than discarding the focus as unresolvable.
    if (!target && state === "loading") return;
    let cancelled = false;
    (async () => {
      // Setting state must happen after an await, never synchronously in the
      // effect body (see the setState-in-effect idiom used across this
      // codebase, e.g. AiChatFab.tsx).
      await Promise.resolve();
      if (cancelled) return;
      // Cleared even when the id resolved to nothing (a course deleted since
      // the banner rendered), so a stale id cannot pin this effect open.
      onFocusHandled?.();
      if (!target) return;
      // An active search filter could be hiding the very row being focused,
      // which would make the click look like it did nothing.
      if (search.trim()) setSearch("");
      setHighlightCourseId(target.id);
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightCourseId(null);
        highlightTimerRef.current = null;
      }, HIGHLIGHT_MS);
    })();
    return () => {
      cancelled = true;
    };
  }, [courses, focusCourseId, onFocusHandled, state, search]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const handleNavigate = (tab: "course-planning" | "version-control" | "workflows", course: Course) => {
    const primary = course.repos[0];
    if (tab === "course-planning") {
      setCourseHandoff({
        target: "syllabus",
        name: course.name,
        courseCode: course.courseCode ?? undefined,
        term: course.term ?? undefined,
        institution: course.institution ?? undefined,
        textbook: course.textbook ?? undefined,
        repo: primary?.repo,
        branch: primary?.branch ?? undefined,
      });
    } else if (tab === "version-control") {
      setCourseHandoff({
        target: "version-control",
        githubOrg: course.githubOrg ?? undefined,
        repo: primary?.repo,
        branch: primary?.branch ?? undefined,
      });
    }
    onNavigate(tab);
  };

  const handleDelete = async (course: Course) => {
    if (typeof window !== "undefined" && !window.confirm(`Delete "${course.name}"? This cannot be undone.`)) return;
    setDeleteBusyId(course.id);
    setError(null);
    const result = await deleteCourseHubAction(course.id);
    setDeleteBusyId(null);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    await load({ silent: true });
  };

  // AC8: run the term/meeting/test/due/checklist sync across every course at
  // once - the direct fix for "give me a running event...for each course in
  // the course table", since courseCalendarBlockers/syncCourseCalendarAction
  // already produce that term event per course but nothing before this
  // called it for more than one course at a time. Per-course results replace
  // any prior run's results rather than accumulating, since a re-run
  // reports the calendar's current state, not a history.
  const handleSyncAllCalendars = async () => {
    setSyncingAllCalendars(true);
    setError(null);
    setCalendarSyncResult(null);
    const result = await syncAllCoursesCalendarAction();
    setSyncingAllCalendars(false);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setCalendarSyncResult(result);
  };

  const handlePreviewSyllabus = async (course: Course) => {
    if (!course.syllabusId) return;
    setPreviewSyllabusId(course.id);
    setError(null);
    const r = await previewFinalizedSyllabusAction(course.syllabusId);
    setPreviewSyllabusId(null);
    if ("error" in r) {
      setError(r.error);
      return;
    }
    setPreview({ name: r.name, paragraphs: r.paragraphs });
  };

  const handleDownloadSyllabus = async (course: Course) => {
    if (!course.syllabusId) return;
    setDownloadSyllabusId(course.id);
    setError(null);
    const r = await getFinalizedSyllabusAction(course.syllabusId);
    setDownloadSyllabusId(null);
    if ("error" in r) {
      setError(r.error);
      return;
    }
    downloadDocx(r.syllabus.content, r.syllabus.fileName);
  };

  const handleSyllabusUploaded = (course: Course, syllabusId: string) => {
    onCourseUpdated({ ...course, syllabusId });
    void reloadSyllabi();
  };

  const handleSyllabusTemplateCreated = (template: SyllabusTemplateMeta) => {
    setTemplates((prev) =>
      prev.some((t) => t.id === template.id) ? prev.map((t) => (t.id === template.id ? template : t)) : [...prev, template]
    );
  };

  return (
    <TabShell>
      <TabHeader
        eyebrow="Courses"
        title="Your courses"
        subtitle="Keep everything for a course in one place — its codebases, syllabus, textbook, organization, and Canvas link."
      />

      {error && !formState && <Typography component="p" variant="inherit" className={styles.error}>{error}</Typography>}

      {/* AC8's per-course report - which courses synced, which were skipped
          (and why - missing term dates surfaces here as well as inline per
          row, AC9), and which errored, without one bad course hiding the
          rest of the term's results. */}
      {calendarSyncResult && !formState && (
        <Box className={styles.syllabusSectionCard} style={{ marginBottom: "var(--space-4)" }}>
          <Typography component="p" variant="inherit" className={styles.syllabusSectionHeading}>
            Calendar sync - {calendarSyncResult.calendarName}
          </Typography>
          <Box className={tableStyles.stackXs}>
            {calendarSyncResult.perCourse.map((c) => (
              <Box key={c.courseId} style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", alignItems: "flex-start", gap: "var(--space-2)", alignContent: "start" }}>
                <Box component="span"
                  className={`${styles.ghBadge} ${
                    c.outcome === "synced" ? styles.ghBadgeSuccess : c.outcome === "error" ? styles.ghBadgeDanger : styles.ghBadgeNeutral
                  }`}
                >
                  {c.outcome === "synced" ? "Synced" : c.outcome === "error" ? "Error" : "Skipped"}
                </Box>
                <Box component="span" className={tableStyles.courseNameStrong}>{c.courseName}</Box>
                <Box component="span" className={styles.fieldHint}>
                  {c.outcome === "synced"
                    ? `${c.created} created, ${c.updated} updated, ${c.deleted} deleted`
                    : c.outcome === "error"
                      ? c.error
                      : c.notes.join("; ")}
                </Box>
              </Box>
            ))}
          </Box>
          <Button type="button" className={styles.linkButton} onClick={() => setCalendarSyncResult(null)}>
            Dismiss
          </Button>
        </Box>
      )}

      {/* The add/edit form opens above the table - the table (and its own
          empty/loading states) stays mounted underneath, matching the
          pre-redesign behavior where the form never hid the course list. */}
      {formState && (
        <AddCourseForm
          editing={formState.mode === "edit" ? formState.course : null}
          institutions={institutions}
          orgs={orgs}
          syllabi={syllabi}
          onSaved={async () => {
            setFormState(null);
            await load({ silent: true });
          }}
          onCancel={() => setFormState(null)}
          onReloadSyllabi={reloadSyllabi}
        />
      )}

      <CoursesTable
        courses={filteredCourses}
        highlightCourseId={highlightCourseId}
        loading={state === "loading"}
        heavyReady={heavyReady}
        refreshing={refreshing}
        onRefresh={() => void load({ silent: true })}
        onNewCourse={() => setFormState({ mode: "new" })}
        search={search}
        onSearchChange={setSearch}
        searchColumn={searchColumn}
        onSearchColumnChange={setSearchColumn}
        totalCourseCount={courses.length}
        syllabi={syllabi}
        syllabusTemplates={templates}
        ownedRepos={ownedRepos}
        googleCalendarConnected={googleCalendarConnected}
        notifByCourse={notifByCourse}
        lmsErrorByCourse={lmsErrorByCourse}
        onSyncAllCalendars={() => void handleSyncAllCalendars()}
        syncingAllCalendars={syncingAllCalendars}
        saveField={saveField}
        savePatch={savePatch}
        onCourseUpdated={onCourseUpdated}
        setError={setError}
        imports={imports}
        onNavigate={handleNavigate}
        onEdit={(course) => setFormState({ mode: "edit", course })}
        onDelete={(course) => void handleDelete(course)}
        onAskAi={(course) => setAskAiCourse(course)}
        onRecommendTextbooks={(course) => setRecommendTextbooksCourse(course)}
        onExtractTextbookPhoto={(course) => setPhotoTextbookCourse(course)}
        onPreviewProject={(course, name, text) => {
          setPreviewCourse(course);
          // Read-only: the project brief is regenerated from its definition,
          // so hand-edits to the brief would be silently lost on a rebuild.
          setDocEdit({ name, meta: "Course project", text });
        }}
        deleteBusyId={deleteBusyId}
        onPreviewCsv={(course, name, csv) => {
          setPreviewCourse(course);
          setCsvPreview({ name, csv });
        }}
        onPreviewRubric={(course, name, rubric) => {
          setPreviewCourse(course);
          setRubricPreview({ name, rubric });
        }}
        onPreviewSyllabus={(course) => void handlePreviewSyllabus(course)}
        onDownloadSyllabus={(course) => void handleDownloadSyllabus(course)}
        previewSyllabusId={previewSyllabusId}
        downloadSyllabusId={downloadSyllabusId}
        onSyllabusUploaded={handleSyllabusUploaded}
        onSyllabusTemplateCreated={handleSyllabusTemplateCreated}
      />

      {preview && (
        <SyllabusPreviewModal
          name={preview.name}
          paragraphs={preview.paragraphs}
          onEditDocument={() => {
            setDocEdit({
              name: preview.name,
              meta: "Syllabus",
              // The syllabus lives in the syllabus library as a .docx, not on
              // the course row, so there is no inline save target - the window
              // offers revision plus download instead.
              text: preview.paragraphs.map((para) => para.text).join("\n"),
            });
            setPreview(null);
          }}
          onClose={() => setPreview(null)}
        />
      )}
      {csvPreview && (
        <CsvPreviewModal
          name={csvPreview.name}
          csv={csvPreview.csv}
          onEditDocument={() => {
            const course = previewCourse;
            setDocEdit({
              name: csvPreview.name,
              meta: "Schedule of Topics",
              text: csvPreview.csv,
              onSave: course
                ? async (text) => {
                    const saved = await saveField(course, "csv", text);
                    if (!saved) throw new Error("Could not save the schedule.");
                  }
                : undefined,
            });
            setCsvPreview(null);
          }}
          onClose={() => setCsvPreview(null)}
        />
      )}
      {rubricPreview && (
        <RubricPreviewModal
          name={rubricPreview.name}
          rubric={rubricPreview.rubric}
          onEditDocument={() => {
            setDocEdit({
              name: rubricPreview.name,
              meta: "Rubric",
              text: rubricPreview.rubric,
            });
            setRubricPreview(null);
          }}
          onClose={() => setRubricPreview(null)}
        />
      )}
      {askAiCourse && <AskAiModal course={askAiCourse} onClose={() => setAskAiCourse(null)} />}
      {recommendTextbooksCourse && (
        <RecommendTextbooksModal
          course={recommendTextbooksCourse}
          onSaveTextbook={async (value) => (await saveField(recommendTextbooksCourse, "textbook", value)) !== null}
          onClose={() => setRecommendTextbooksCourse(null)}
        />
      )}
      {photoTextbookCourse && (
        <TextbookPhotoModal
          course={photoTextbookCourse}
          onSaveTextbook={async (value) => (await saveField(photoTextbookCourse, "textbook", value)) !== null}
          onClose={() => setPhotoTextbookCourse(null)}
        />
      )}
      {docEdit && (
        <DocumentPreviewModal
          name={docEdit.name}
          meta={docEdit.meta}
          text={docEdit.text}
          onSave={docEdit.onSave}
          onClose={() => setDocEdit(null)}
        />
      )}
    </TabShell>
  );
}
