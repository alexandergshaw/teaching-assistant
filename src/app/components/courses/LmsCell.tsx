"use client";

// The LMS scalar column's cell editor: select (Canvas/Blackboard/Not set) +
// a searchable picker of the institution's connected LMS courses. Ported
// from CoursesTab's tileLmsEditor.
import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import FormLabel from "@mui/material/FormLabel";
import Typography from "@mui/material/Typography";
import { useEffect, useId, useState, type ReactNode } from "react";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Button from "@mui/material/Button";
import { listCoursesAction } from "@/app/actions";
import type { Course, CourseInput } from "@/lib/supabase/courses";
import { useInstitutionSelection } from "@/lib/institutions";
import { parseCanvasCourseId } from "@/lib/canvas-url";
import { COURSE_LMS_OPTIONS, courseLmsLabel } from "@/lib/course-lms-options";
import { lmsConnectionStatusFor, type LmsConnectionStatus } from "@/lib/courses-table-helpers";
import Typeahead from "../ui/Typeahead";
import styles from "../../page.module.css";
import tableStyles from "./CoursesTable.module.css";
import { TableCell as MuiTableCell } from "@mui/material";

export interface LmsCellProps {
  course: Course;
  onSave: (rawValue: string, extra?: Partial<CourseInput>) => Promise<boolean | null>;
  /** F1/F2: this course's live Canvas check (ok) and/or error, forwarded from
   * useCoursesData via CoursesTable/CourseRow, both keyed by course.id there
   * - see lmsConnectionStatusFor's own doc comment for what each state means
   * and why "no live result yet" is reported as "unknown", never as
   * "connected". */
  liveCheck?: { needsGrading: number; unread: number };
  liveError?: string;
  /** F3: the column's hamburger menu, rendered top-right of the display
   * (non-editing) cell only. Undefined renders nothing - purely additive. */
  menu?: ReactNode;
}

/** F1: the honest status pill - text always carries the state (WCAG 1.4.1),
 * colour is only reinforcement. Uses page.module.css's existing ghBadge
 * family (the same idiom CourseRow.tsx's own calendar-blocker pill uses at
 * :558-566) rather than any new class, so this needed zero additions to
 * CoursesTable.module.css (already at 938/950 lines). Deliberately reports
 * the LIVE path (canvasUrl + institution + the live check) and never
 * course.lms - see course-lms-options.ts's own comment: the `lms` select is
 * a label, "does not create a live integration". */
function LmsStatusPill({ status }: { status: LmsConnectionStatus }) {
  const badgeClass = `${styles.ghBadge} ${tableStyles.badgeBlock} ${tableStyles.mt1Only}`;
  switch (status.kind) {
    case "not-linked":
      return <Box component="span" className={`${badgeClass} ${styles.ghBadgeNeutral}`}>Not linked</Box>;
    case "needs-institution":
      return (
        <Box component="span" className={`${badgeClass} ${styles.ghBadgeWarning}`}>
          Needs an institution before LMS actions work
        </Box>
      );
    case "unknown":
      return <Box component="span" className={`${badgeClass} ${styles.ghBadgeNeutral}`}>Connection not yet checked</Box>;
    case "connected": {
      const total = status.needsGrading + status.unread;
      return (
        <Box component="span" className={`${badgeClass} ${styles.ghBadgeSuccess}`}>
          {total > 0 ? `Connected - ${total} item${total === 1 ? "" : "s"} need attention` : "Connected"}
        </Box>
      );
    }
    case "failed":
      return <Box component="span" className={`${badgeClass} ${styles.ghBadgeDanger}`}>Connection failed: {status.reason}</Box>;
  }
}

export default function LmsCell({ course, onSave, liveCheck, liveError, menu }: LmsCellProps) {
  const { active: activeInstitution } = useInstitutionSelection();
  const [editing, setEditing] = useState(false);
  const [lmsDraft, setLmsDraft] = useState(course.lms ?? "");
  const [canvasUrlDraft, setCanvasUrlDraft] = useState<string | null>(null);
  const [opts, setOpts] = useState<Array<{ url: string; name: string }> | null>(null);
  const [optsError, setOptsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const institution = course.institution || activeInstitution;
  // F4: stable base for this cell's field ids (label htmlFor / aria-
  // describedby) - one useId per cell instance, never recomputed per render.
  const baseId = useId();
  const lmsSelectId = `${baseId}-lms-select`;
  const lmsHintId = `${lmsSelectId}-hint`;
  const courseFieldId = `${baseId}-lms-course`;
  const courseErrorId = `${courseFieldId}-error`;

  useEffect(() => {
    if (!editing || !institution) return;
    let cancelled = false;
    (async () => {
      const result = await listCoursesAction(institution);
      if (cancelled) return;
      if ("error" in result) {
        setOptsError(result.error);
        setOpts([]);
        return;
      }
      setOpts(result.courses.map((c) => ({ url: `/courses/${c.id}`, name: c.name })));
      setOptsError(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [editing, institution]);

  const startEdit = () => {
    setLmsDraft(course.lms ?? "");
    setCanvasUrlDraft(null);
    setOpts(null);
    setOptsError(null);
    setEditing(true);
  };

  const commit = async () => {
    setSaving(true);
    const ok = await onSave(lmsDraft, canvasUrlDraft !== null ? { canvasUrl: canvasUrlDraft || null } : {});
    setSaving(false);
    if (ok !== false && ok !== null) setEditing(false);
  };

  if (!editing) {
    // F1: the pill reports the LIVE path (canvasUrl + institution + the live
    // check), independent of whether course.lms itself is set - a course can
    // have a working Canvas connection with no `lms` label chosen, or an
    // `lms` label with no working connection, and the pill must be right
    // either way (course-lms-options.ts: `lms` "does not create a live
    // integration").
    const status = lmsConnectionStatusFor(course, liveCheck, liveError);
    return (
      <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" onClick={startEdit} title="Click to edit" className={tableStyles.clickToEdit}>
        {course.lms ? (
          <>
            <Box component="span" className={styles.courseResourceValue}>{courseLmsLabel(course.lms)}</Box>
            {course.canvasUrl && (
              course.canvasUrl.startsWith("http") ? (
                <Link className={styles.courseResourceValue} style={{ display: "block" }} href={course.canvasUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                  Open LMS course
                </Link>
              ) : (
                <Box component="span" className={styles.courseResourceValue} style={{ display: "block" }}>Course {parseCanvasCourseId(course.canvasUrl)} linked</Box>
              )
            )}
          </>
        ) : (
          <Box component="span" className={styles.courseResourceEmpty}>Not set</Box>
        )}
        <LmsStatusPill status={status} />
        {menu && <Box component="span" className={tableStyles.cellMenu}>{menu}</Box>}
      </MuiTableCell>
    );
  }

  const typeaheadOpts = (opts ?? []).map((opt) => ({ value: opt.url, label: opt.name }));
  const rawUrl = canvasUrlDraft ?? (course.canvasUrl ?? "");
  const currentId = rawUrl ? parseCanvasCourseId(rawUrl) : null;
  const matched = currentId ? typeaheadOpts.find((opt) => opt.value === `/courses/${currentId}`) : undefined;
  const currentUrl = matched ? matched.value : rawUrl;
  if (currentUrl && !matched && !typeaheadOpts.some((opt) => opt.value === currentUrl)) {
    typeaheadOpts.push({ value: currentUrl, label: currentUrl });
  }

  return (
    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" data-cell-editing="true" style={{ minWidth: 220 }}>
      <Box className={styles.tileEditor}>
        {/* F4: label/hint/control association via styles.field - the same
         * shell shape as workflows/FieldShell.tsx (not the component itself,
         * which is bound to Pick<RuntimeField,...>): a real <label htmlFor>
         * pointing at the control, and the hint tied on via aria-describedby
         * rather than only sitting visually below it. styles.field's own
         * label rule already IS the pinned micro-label idiom (font-size-2xs
         * / 700 / 0.06em / text-secondary - page.module.css:154-160), so no
         * new CSS is needed for it. */}
        <Box className={styles.field}>
          <FormLabel htmlFor={lmsSelectId}>LMS course</FormLabel>
          <TextField
            id={lmsSelectId}
            select
            size="small"
            fullWidth
            value={lmsDraft}
            onChange={(e) => setLmsDraft(e.target.value)}
            // Select mode renders through MUI's own Select component (not a
            // plain <input>) - slotProps.select is the channel that reaches
            // its actual root element; slotProps.htmlInput would not apply
            // here (same reasoning as RuntimeFieldInput.tsx's own select
            // branch).
            slotProps={{ select: { "aria-describedby": lmsHintId } }}
          >
            <MenuItem value="">Not set</MenuItem>
            {COURSE_LMS_OPTIONS.map((opt) => (
              <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
            ))}
          </TextField>
          <Typography component="p" variant="inherit" id={lmsHintId} className={styles.fieldHint}>Optional - a label only, not itself a live connection.</Typography>
        </Box>
        {institution ? (
          <Box className={styles.field}>
            <FormLabel htmlFor={courseFieldId}>Connected course</FormLabel>
            <Typeahead
              id={courseFieldId}
              options={typeaheadOpts}
              value={currentUrl}
              onChange={setCanvasUrlDraft}
              placeholder={opts === null ? "Loading courses…" : "Choose a connected course…"}
              loading={opts === null}
              noOptionsText="No connected courses"
              aria-describedby={optsError ? courseErrorId : undefined}
            />
            {optsError && <Typography component="p" variant="inherit" id={courseErrorId} className={styles.error}>{optsError}</Typography>}
          </Box>
        ) : (
          <Typography component="p" variant="inherit" className={styles.fieldHint}>Add an institution to pick a connected course.</Typography>
        )}
        <Box className={styles.tileEditorActions}>
          <Button variant="contained" size="small" loading={saving} loadingPosition="start" disabled={saving} onClick={() => void commit()}>
            {saving ? "Saving…" : "Save"}
          </Button>
          <Button variant="text" size="small" disabled={saving} onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </Box>
      </Box>
    </MuiTableCell>
  );
}
