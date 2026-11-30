"use client";

// Repo Grades view - the stacked form controls (course picker, repo name
// filter + refresh, assignment instructions, rubric source + rubric)
// that used to live inline in index.tsx's returned JSX. Pulled out ONLY
// because index.tsx hit this codebase's 1000-line-per-file cap after gaining
// a feature and had nowhere left to grow - not because these controls needed
// a home of their own. They are the part of that file with no decisions in
// them: every value shown, every gate a block renders behind (`course &&
// !missingOrg`, `model && model.rows.length > 0`), and every state update all
// come in as props. This component owns no state and no effects -
// index.tsx still owns `uiState`/`setUiState` and passes `(value) =>
// setUiState((prev) => ({ ...prev, field: value }))`-style callbacks, the
// same shape it already passes to LinkUsernamesPanel as
// `onAssignmentIdChange`; the rubric-picker props below are the same
// pattern, sourced from index.tsx's `useRepoGradesRubricSource` hook call
// instead of `uiState` directly.
//
// The rubric-source `<select>` (docs/repo-grades-rubric-picker-acceptance-
// criteria.md) sits between the instructions field and the rubric textarea,
// as its own `styles.field` - a control must sit adjacent to the box whose
// editability it governs, or the textarea's read-only state reads as a bug.
// This file only renders the already-ordered, already-grouped option list
// `useRepoGradesRubricSource.ts` builds via `repoGradesRubricSource.ts`; it
// never sorts, groups, or resolves a rubric itself. Two small pure helpers
// below (`describeRubricTextareaLabel`, `describeRubricPlaceholder`) exist
// only to pick the right caption/placeholder STRING for the current source -
// they make no decision about which source is active or what its resolved
// text is.
//
// vitest in this codebase is node-env and collects only src/**/*.test.ts, so
// no component is ever rendered by a test - nothing in this file is
// exercised by any test, which is exactly why it must contain no logic worth
// testing.
import Box from "@mui/material/Box";
import { FormLabel } from "@mui/material";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import NativeSelect from "@mui/material/NativeSelect";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import type { Course } from "@/lib/supabase/courses";
import { buildCourseOptions } from "./repoGradesCoursePicker";
import Typeahead from "../ui/Typeahead";
import {
  parseRepoGradeRubricValue,
  type RepoGradeRubricOption,
  type RepoGradeRubricSource,
} from "./repoGradesRubricSource";
import type { RepoGradeRubricListHint } from "./useRepoGradesRubricSource";
import styles from "../../page.module.css";

/** One contiguous run of `RepoGradeRubricOption`s sharing the same
 * `<optgroup>` label (or `null` for a top-level option), in the order
 * `buildRepoGradeRubricOptions` already produced. This component renders
 * options only - it never re-sorts or re-groups them (AC item 3: the order
 * is fixed by that function, not by this one). */
interface RubricOptionSegment {
  group: string | null;
  options: RepoGradeRubricOption[];
}

/** Splits an already-ordered option list into the runs `<optgroup>`
 * rendering needs, without re-deriving grouping from `source` itself - the
 * same "read the field, don't re-derive it" posture
 * `RepoGradeRubricOption.group` was added for. An `<optgroup>` with zero
 * options is never produced because this only ever segments options that
 * exist (AC items 22/23: an empty group is simply absent from
 * `rubricSourceOptions` in the first place). */
function groupRubricSourceOptions(options: readonly RepoGradeRubricOption[]): RubricOptionSegment[] {
  const segments: RubricOptionSegment[] = [];
  for (const option of options) {
    const last = segments[segments.length - 1];
    if (last && last.group === option.group) {
      last.options.push(option);
    } else {
      segments.push({ group: option.group, options: [option] });
    }
  }
  return segments;
}

/** The rubric textarea's own selected title, for the `live`/`export` label
 * variants below (AC item 44's sibling requirement in the picker itself: the
 * read-only reason must NAME the rubric, not just say "read-only"). Reads
 * `rubricSourceValue` back through `parseRepoGradeRubricValue` rather than
 * trusting `RepoGradeRubricOption.label` directly, because an export
 * option's label already carries the "(from export)" suffix
 * (repoGradesRubricSource.ts's own RULE 3b) - using the parsed `title` field
 * for `export` avoids stripping that suffix back off. A `live` choice has no
 * title of its own in the parsed value (only a Canvas id), so that case
 * falls back to the matching option's label, which for `live` IS the bare
 * title. Returns `null` when the value cannot be resolved to a title at all
 * (every source other than live/export, or a stale/unparseable value) - the
 * caller substitutes a generic phrase in that case rather than rendering
 * `null`. */
function selectedRubricTitle(value: string, options: readonly RepoGradeRubricOption[]): string | null {
  const parsed = parseRepoGradeRubricValue(value);
  if (!parsed) return null;
  if (parsed.source === "export") return parsed.title;
  if (parsed.source === "live") {
    return options.find((option) => option.value === value)?.label ?? null;
  }
  return null;
}

/** The rubric textarea's caption, one per source (AC item 44's picker-side
 * counterpart in the UX pass's notes, section 4.2) - every variant states
 * WHY the box is or isn't editable and, for `live`/`export`, names the
 * rubric so the read-only reason is never just "trust me". */
function describeRubricTextareaLabel(source: RepoGradeRubricSource, title: string | null): string {
  switch (source) {
    case "generate":
      return "Rubric (generated from the instructions when you grade)";
    case "manual":
      return 'Rubric (your own text - used by every "Grade" call)';
    case "live":
      return `Rubric (read-only - from "${title ?? "the chosen Canvas rubric"}" in Canvas)`;
    case "export":
      return `Rubric (read-only - from "${title ?? "the chosen export rubric"}" in the saved course export)`;
    case "assignment":
      return "Rubric (read-only - each column uses its own assignment's rubric)";
  }
}

/** The rubric textarea's placeholder, one per source. `assignment` always
 * carries its own note (there is no single per-page preview to show - AC
 * item 14); `live`/`export` show a resolving note while the hook's own
 * `resolving` flag is true (AC item 45) - NOT while the textarea's value
 * happens to be empty. That distinction is load-bearing: a live/export
 * rubric can legitimately RESOLVE to empty text (a Canvas rubric with no
 * criteria, or a lookup that degrades to "" per AC item 13), and a value-
 * based check would then show "Resolving this rubric..." forever even
 * though the resolve already finished - `resolving` is the hook's real,
 * in-flight signal and never lies that way. `generate`/`manual` keep today's
 * placeholder unchanged. Returns `undefined`, not `""`, for the "no
 * placeholder" case so the `<textarea>` prop is omitted rather than set to
 * an empty string. */
function describeRubricPlaceholder(source: RepoGradeRubricSource, readOnly: boolean, resolving: boolean): string | undefined {
  if (source === "assignment") {
    return "Resolved from each column's mapped Canvas assignment when you grade.";
  }
  if (readOnly && resolving) {
    return "Resolving this rubric…";
  }
  if (!readOnly) {
    return "Paste a grading rubric, or leave blank to generate one from the instructions above.";
  }
  return undefined;
}

/** UX notes 1.6 - the one line, always present, that states whether the
 * picker governs every column on the page or just the one column
 * `assignment` resolves per-column. This is the only place the page states
 * that distinction, which is why `assignment` is not a silent trap (a
 * per-column source hiding behind a page-wide-looking control). Pure: reads
 * only the already-parsed source, never fetches or resolves anything. */
function describeRubricScopeHint(source: RepoGradeRubricSource): string {
  return source === "assignment"
    ? "Each column grades against its own mapped Canvas assignment's rubric - the column headers below name which."
    : "Every column on this page grades against this one rubric.";
}

export interface RepoGradesControlsProps {
  courses: Course[];
  coursesLoading: boolean;
  coursesError: string | null;
  courseId: string;
  onCourseIdChange: (value: string) => void;

  /** `course && !missingOrg` from index.tsx - gates the repo name filter block. */
  showOrgPrefixFilter: boolean;
  orgPrefix: string;
  onOrgPrefixChange: (value: string) => void;

  /** `model && model.rows.length > 0` from index.tsx - gates the
   * instructions/rubric pair, matching the two separate but
   * identically-conditioned blocks index.tsx used to render. */
  showRowDependentFields: boolean;
  instructions: string;
  onInstructionsChange: (value: string) => void;

  /** The rubric-source `<select>`'s current value (a namespaced option
   * value from `repoGradesRubricSource.ts` - `generate` | `assignment` |
   * `manual` | `live:<id>` | `export:<occurrence>:<title>`), and the
   * already-ordered, already-grouped option list to render it from. This
   * component renders and forwards a change; it never re-sorts or
   * re-resolves anything (that is `useRepoGradesRubricSource.ts`'s job). */
  rubricSourceValue: string;
  rubricSourceOptions: readonly RepoGradeRubricOption[];
  onRubricSourceChange: (value: string) => void;
  /** What the rubric textarea displays right now for the CURRENT source -
   * the effective rubric text for `manual`/`live`/`export`, or `""` for
   * `generate`/`assignment` (AC items 14/39/51: this textarea always shows
   * what will actually be sent, never a stale or fabricated preview). */
  rubricTextareaValue: string;
  /** True whenever the current source resolves the textarea itself
   * (`live`/`export`/`assignment`) rather than letting the instructor type
   * into it. `readOnly`, not `disabled`, is applied below - see this file's
   * own rendering for why. */
  rubricTextareaReadOnly: boolean;
  /** AC item 45's own real signal: true while the hook has a resolve in
   * flight, or while its per-column cache does not yet belong to the current
   * course. Drives the "Resolving this rubric..." placeholder - NEVER
   * substitute `rubricTextareaValue === ""` for this, that heuristic lies
   * for a live/export rubric that legitimately resolves to empty text. */
  rubricResolving: boolean;
  onRubricTextChange: (value: string) => void;
  /** AC item 40: non-null only right after switching to a `live`/`export`
   * source overwrote non-empty typed text with the resolved rubric. Calling
   * it restores that text and moves the source back to `manual`. Rendered
   * only when this is non-null - never shown, never disabled, the rest of
   * the time (it would otherwise be a control with nothing to do). */
  onRestoreManualRubric: (() => void) | null;
  /** AC item 21: non-null only right after a persisted rubric choice was
   * dropped because the rubric it named no longer exists (the export was
   * replaced, the Canvas rubric was deleted). The instructor must be told
   * their saved choice was degraded to "Generate from the instructions",
   * not left to notice the picker quietly changed under them. */
  rubricStaleNote: string | null;
  /** Why the "Rubrics in Canvas" / "Rubrics in the saved course export"
   * optgroups are absent or worth a note - loading, no connection/no export,
   * a load failure, or loaded-and-empty (UX notes 1.5) - or `null` when that
   * list has options and needs no hint. Computed by
   * `useRepoGradesRubricSource.ts`, which already holds every input the
   * distinction needs; this component only renders the string. */
  rubricLiveHint: RepoGradeRubricListHint | null;
  rubricExportHint: RepoGradeRubricListHint | null;

  /** When true, every "Grade" / "Grade all" call reads a folder's own README
   * as that folder's assignment instructions instead of the instructions
   * textarea below - the action falls back to the textarea only for a repo
   * whose folder has no README, and reports that fallback itself. This
   * component only renders/reports the checkbox; the persisted value lives
   * in RepoGradesUiState (repoGradesUiState.ts). */
  useReadmeInstructions: boolean;
  onUseReadmeInstructionsChange: (value: boolean) => void;

  /** Scopes a "Grade all" bulk run to the checked rows only. With nothing
   * checked, a bulk grade covers the whole column - the same "no selection
   * means everything" convention handlePostColumn already applies to a
   * column post. */
  bulkSelectionOnly: boolean;
  onBulkSelectionOnlyChange: (value: boolean) => void;

  /** Task B (docs for this feature, request 1): when true, a "Grade"/"Grade
   * all" call on the embedded deterministic engine runs each repo's code in
   * the sandbox and scores it via a "Code runs" criterion - the same thing
   * the LLM engine has always done unconditionally. Off by default so
   * turning this on is a deliberate, visible act, not a silent score change.
   * Only affects the embedded engine; shown regardless of the current
   * provider (a provider switch is a separate control, elsewhere) so the
   * instructor's choice here is not lost by switching providers and back. */
  runCodeScoring: boolean;
  onRunCodeScoringChange: (value: boolean) => void;
  /** Whether the grading prompt deducts for wrong or missing required file
   * names. Default on; applies to the LLM engine only. */
  applyNamingDeduction: boolean;
  onApplyNamingDeductionChange: (value: boolean) => void;

  /** A7 W2: whether the "Grading settings" disclosure is open. index.tsx
   * resolves it (a persisted override wins over the derived default) and the
   * toggle reports the instructor's explicit choice back. */
  settingsOpen: boolean;
  onSettingsOpenChange: (value: boolean) => void;
}

/** Overrides just the label-text typography MUI's `FormControlLabel` slot
 * inherits from `.field label` (page.module.css) - that rule styles a short
 * field CAPTION (small, bold, uppercase, letter-spaced), which reads wrong
 * next to a checkbox's own sentence-case prompt text. `FormControlLabel`
 * already handles the checkbox+text layout/gap itself, so - unlike the old
 * hand-rolled `CHECKBOX_LABEL_STYLE` this replaces - nothing here overrides
 * layout, only the four inherited caption properties. */
const CHECKBOX_LABEL_SX = {
  "& .MuiFormControlLabel-label": {
    textTransform: "none",
    letterSpacing: "normal",
    fontWeight: 500,
    fontSize: "var(--font-size-md)",
    color: "var(--text-primary)",
  },
} as const;

/** R4 regroup: each picker field fills its shared responsive grid track. */
const PICKER_FIELD_STYLE = { minWidth: 0 } as const;

export default function RepoGradesControls({
  courses,
  coursesLoading,
  coursesError,
  courseId,
  onCourseIdChange,
  showOrgPrefixFilter,
  orgPrefix,
  onOrgPrefixChange,
  showRowDependentFields,
  instructions,
  onInstructionsChange,
  rubricSourceValue,
  rubricSourceOptions,
  onRubricSourceChange,
  rubricTextareaValue,
  rubricTextareaReadOnly,
  rubricResolving,
  onRubricTextChange,
  onRestoreManualRubric,
  rubricStaleNote,
  rubricLiveHint,
  rubricExportHint,
  useReadmeInstructions,
  onUseReadmeInstructionsChange,
  bulkSelectionOnly,
  onBulkSelectionOnlyChange,
  runCodeScoring,
  onRunCodeScoringChange,
  applyNamingDeduction,
  onApplyNamingDeductionChange,
}: RepoGradesControlsProps) {
  const rubricSource = parseRepoGradeRubricValue(rubricSourceValue)?.source ?? "generate";
  const hasInstructions = instructions.trim() !== "";
  // The summary line always states the live state, including the empty-fallback
  // warning and the code-scoring "changes scores" fact the body also explains.
  const settingsSummary =
    `Instructions: ${
      useReadmeInstructions
        ? `each folder's README (fallback: ${hasInstructions ? "typed text" : "none"})`
        : hasInstructions
        ? "typed text"
        : "none yet - nothing to grade against"
    } | Rubric: ${rubricSource} | Code scoring: ${runCodeScoring ? "on (changes scores)" : "off"} | File-name deductions: ${applyNamingDeduction ? "on" : "off"}`;
  return (
    <>
      {/* A7 W3 R4: the cheap pickers (course, repo filter, folder) share one wrapping row so they sit together instead of stacking. */}
      <Box className={styles.adaptRow} style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))" }}>
        <Box className={styles.field} style={PICKER_FIELD_STYLE}>
          <FormLabel htmlFor="repo-grades-course">Course</FormLabel>
          <Typeahead
            id="repo-grades-course"
            options={buildCourseOptions(courses)}
            value={courseId}
            onChange={onCourseIdChange}
            disabled={coursesLoading || courses.length === 0}
            loading={coursesLoading}
            placeholder={
              coursesLoading
                ? "Loading courses…"
                : courses.length === 0
                ? "No courses found"
                : "Choose a course…"
            }
            noOptionsText="No courses found"
            aria-describedby={coursesError ? "repo-grades-course-error" : undefined}
          />
          {coursesError && (
            <Typography component="p" variant="inherit" id="repo-grades-course-error" className={styles.error} role="alert">
              {coursesError}
            </Typography>
          )}
        </Box>

        {showOrgPrefixFilter && (
          <Box className={styles.field} style={PICKER_FIELD_STYLE}>
            <FormLabel htmlFor="repo-grades-org-prefix">Repo name filter (optional)</FormLabel>
            <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))" }}>
              <TextField
                size="small"
                id="repo-grades-org-prefix"
                type="text"
                value={orgPrefix}
                onChange={(e) => onOrgPrefixChange(e.target.value)}
                placeholder="e.g. module"
                sx={{ minWidth: 0 }}
              />
            </Box>
          </Box>
        )}

        {/* The assignment-folder picker moved to the sticky working header
            (RepoGradesFolderPicker.tsx, via RepoGradesStickyHeader's
            folderControl slot). */}
      </Box>

      {showRowDependentFields && (
        <Box component="section" aria-label="Grading settings">
          <Typography component="p" variant="inherit">Grading settings - {settingsSummary}</Typography>
          <Box className={styles.field}>
            <FormControlLabel
              sx={CHECKBOX_LABEL_SX}
              control={
                <Checkbox
                  id="repo-grades-use-readme"
                  checked={useReadmeInstructions}
                  onChange={(e) => onUseReadmeInstructionsChange(e.target.checked)}
                />
              }
              label="Use each folder's README as the assignment instructions"
            />
          </Box>
          <Box className={styles.field}>
            <FormControlLabel
              sx={CHECKBOX_LABEL_SX}
              control={
                <Checkbox
                  id="repo-grades-bulk-selection-only"
                  checked={bulkSelectionOnly}
                  onChange={(e) => onBulkSelectionOnlyChange(e.target.checked)}
                />
              }
              label="Only the checked rows"
            />
            <Typography component="p" variant="inherit" className={styles.fieldHint}>With nothing checked, a bulk grade covers the whole column.</Typography>
          </Box>
          {/* Task B (docs for this feature, request 1) - opt-in, off by
              default (repoGradesUiState.ts's RUN_CODE_SCORING_KEY comment
              explains why it must start off). States plainly what turning it
              on does AND its one gap (SpeedGrader will not show a "Code
              runs" rubric line even though the posted total moves) right
              next to the control, not only in a tooltip or the log. */}
          <Box className={styles.field}>
            <FormControlLabel
              sx={CHECKBOX_LABEL_SX}
              control={
                <Checkbox
                  id="repo-grades-run-code-scoring"
                  checked={runCodeScoring}
                  onChange={(e) => onRunCodeScoringChange(e.target.checked)}
                />
              }
              label="Auto-run submitted code before grading"
            />
            <Typography component="p" variant="inherit" className={styles.fieldHint}>
              When on, supported source files run through the configured compiler/interpreter service and the
              result is included in grading. The deterministic engine also scores its &quot;Code runs&quot; criterion,
              which can change the total; Canvas&apos;s SpeedGrader rubric has no matching criterion. Source is
              sent to that external execution service. This setting is off by default.
            </Typography>
          </Box>
          <Box className={styles.field}>
            <FormControlLabel
              sx={CHECKBOX_LABEL_SX}
              control={
                <Checkbox
                  id="repo-grades-apply-naming-deduction"
                  checked={applyNamingDeduction}
                  onChange={(e) => onApplyNamingDeductionChange(e.target.checked)}
                />
              }
              label="Deduct for wrong file names"
            />
            <Typography component="p" variant="inherit" className={styles.fieldHint}>
              When on, an assignment that states required file names is graded with a deduction for any that are
              missing or misnamed. Turn it off to grade only the content. Applies to the LLM engine.
            </Typography>
          </Box>
          <Box className={styles.field}>
            <FormLabel htmlFor="repo-grades-instructions">
              {useReadmeInstructions
                ? "Assignment instructions (fallback - used only for a repo whose folder has no README)"
                : "Assignment instructions (used by every \"Grade\" call)"}
            </FormLabel>
            <TextField
              id="repo-grades-instructions"
              multiline fullWidth minRows={3} size="small"
              value={instructions}
              onChange={(e) => onInstructionsChange(e.target.value)}
              placeholder="Describe what a folder needs to contain to earn full credit."
            />
          </Box>
          {/* AC items 42/43 (this feature's UX pass) - a plain <select> with
              native <optgroup> grouping, sitting directly above the box
              whose editability it governs, inside its own `styles.field`
              (not folded into the textarea's field below, which would put
              two `.field label` captions in one wrapper).
              DELIBERATELY LEFT NATIVE (repo-grades UI consistency audit,
              item #1) even though this file now imports MUI for its other
              controls: MUI has no `<optgroup>` equivalent. Its nearest
              substitute, `ListSubheader`, is NOT disabled by default and
              lands in the keyboard tab sequence as a focusable no-op -
              grouping the live/export/other sources is a hard requirement
              here (`repoGradesRubricSource.ts` builds
              `RepoGradeRubricOption.group` specifically for it; see
              `groupRubricSourceOptions` above), not a nice-to-have this
              select could drop to gain MUI styling. Native `<select>` also
              gives a real OS picker sheet on mobile, which matters given
              this view's own narrow-width card reflow. Do not "fix" this to
              MUI without solving the optgroup/ListSubheader keyboard-focus
              problem first. */}
          <Box className={styles.field}>
            <FormControl fullWidth variant="standard">
            <InputLabel htmlFor="repo-grades-rubric-source">Rubric source</InputLabel>
            <NativeSelect
              inputProps={{ id: "repo-grades-rubric-source" }}
              value={rubricSourceValue}
              onChange={(e) => onRubricSourceChange(e.target.value)}
            >
              {groupRubricSourceOptions(rubricSourceOptions).map((segment, index) =>
                segment.group === null ? (
                  segment.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))
                ) : (
                  <optgroup key={`${segment.group}-${index}`} label={segment.group}>
                    {segment.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </optgroup>
                )
              )}
            </NativeSelect>
            </FormControl>
            {/* AC item 21 - a stale persisted choice is reported here, next
                to the control that would let the instructor pick again, not
                only buried in the log. `role="alert"` matches this file's
                the folder picker's `folderDropNotice` precedent. */}
            {rubricStaleNote && (
              <Typography component="p" variant="inherit" className={styles.error} role="alert">
                {rubricStaleNote}
              </Typography>
            )}
            {/* UX notes 1.5 - the live and export lists each contribute AT
                MOST ONE hint, independently: an export hint and a live hint
                can both show at once. Text and severity (hint vs error) both
                come from the hook, which already computed them from the
                exact same load state this control has no other way to see. */}
            {rubricLiveHint && (
              <Typography component="p" variant="inherit" className={rubricLiveHint.tone === "error" ? styles.error : styles.fieldHint}>{rubricLiveHint.text}</Typography>
            )}
            {rubricExportHint && (
              <Typography component="p" variant="inherit" className={rubricExportHint.tone === "error" ? styles.error : styles.fieldHint}>{rubricExportHint.text}</Typography>
            )}
            {/* UX notes 1.6 - always present, one line: the only place this
                page states whether the picker governs every column or just
                one column at a time, which is why `assignment` is not a
                silent trap. */}
            <Typography component="p" variant="inherit" className={styles.fieldHint}>
              {describeRubricScopeHint(parseRepoGradeRubricValue(rubricSourceValue)?.source ?? "generate")}
            </Typography>
          </Box>
          <Box className={styles.field}>
            <FormLabel htmlFor="repo-grades-rubric">
              {describeRubricTextareaLabel(
                parseRepoGradeRubricValue(rubricSourceValue)?.source ?? "generate",
                selectedRubricTitle(rubricSourceValue, rubricSourceOptions)
              )}
            </FormLabel>
            <TextField
              id="repo-grades-rubric"
              multiline fullWidth minRows={3} size="small"
              value={rubricTextareaValue}
              slotProps={{ input: { readOnly: rubricTextareaReadOnly } }}
              onChange={(e) => onRubricTextChange(e.target.value)}
              placeholder={describeRubricPlaceholder(
                parseRepoGradeRubricValue(rubricSourceValue)?.source ?? "generate",
                rubricTextareaReadOnly,
                rubricResolving
              )}
            />
            {/* AC item 40 - rendered ONLY on a real collision (the hook sets
                this to a function only right after an overwrite actually
                happened), so it costs zero clicks in the normal case and one
                click to recover a typed rubric that a source switch just
                replaced. */}
            {onRestoreManualRubric && (
              <>
                <Typography component="p" variant="inherit" className={styles.fieldHint}>Your own rubric text was replaced by the resolved rubric.</Typography>
                <Button type="button" size="small" onClick={() => onRestoreManualRubric()}>
                  Restore my own rubric text
                </Button>
              </>
            )}
          </Box>
          </Box>
      )}
    </>
  );
}
