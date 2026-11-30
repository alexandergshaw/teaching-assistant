"use client";

// The merged Workflows page for a selected workflow: configure it (scope,
// step toggles, edit/duplicate/delete), run it (inputs, run button,
// progress), and schedule/trigger it - one scroll, no inner tab strip. This
// replaces the old three-way Build/Run/Automate tab strip (see
// workflow-panel-migration.ts for how a returning user's persisted tab
// choice maps onto this page's two disclosures).
//
// Layout (AC1/AC2): the run form is the page's primary, always-visible
// content - it's what most visits are for. "Steps" (workflow configuration)
// and "Schedule & trigger" are the least frequently touched, so both are
// disclosures collapsed by default, each labelled with a live summary (step
// counts; schedule/trigger counts) so the closed state alone answers "is
// anything set up here" without opening it. This reclaims real estate that
// the old Build tab always spent on the full scope control + step list, and
// the old Automate tab always spent on the schedule/trigger forms and their
// lists, even on a visit that only wanted to hit Run.
//
// A third disclosure, "Run history", sits right after the run form/Run
// Progress block and before "Schedule & trigger": placing it before the run
// form (alongside "Steps") would push that primary content further down the
// page on every visit; placing it here costs nothing when collapsed (the
// default) and reads in a coherent order - configure (Steps), do (run form +
// progress), review what already happened (Run history), automate what
// happens next (Schedule & trigger). It reuses AutomationRunsSection exactly
// as the Automations hub does, filtered by workflowId instead of triggerRef so
// a manually-run workflow's log - unreachable from Automations, since that
// tab only ever shows runs a schedule/trigger caused - is finally reachable
// from the workflow that produced it. Lazy like the other two: it only
// fetches once opened (see WorkflowsTab's runHistoryOpen).
//
// AC3: editing steps (or scheduling/triggering) mid-run is incoherent, the
// same reason the old Build/Automate tabs were disabled outright during a
// run. On one page that content can no longer simply be hidden - the run's
// own progress lives right below it - so LockableSection below renders a
// visible reason and wraps the affordances in a <fieldset disabled>, which
// natively disables every nested input/button/select without threading a
// `disabled` prop through WorkflowScopeControl, StepOverviewRow,
// ScheduleEditForm and TriggerEditForm individually.

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { Fragment, type ReactNode } from "react";
import { Button } from "@mui/material";
import WorkflowBuilder from "../WorkflowBuilder";
import WorkflowScopeControl from "../WorkflowScopeControl";
import { StepOverviewRow } from "./StepOverviewRow";
import { DisclosureToggle } from "./DisclosureToggle";
import { WorkflowDescription } from "./WorkflowDescription";
import { RunFormFields } from "./RunFormFields";
import { RunStepCard } from "./RunStepCard";
import { RunInputPrompt } from "./RunInputPrompt";
import { RunProgressSidebar } from "./RunProgressSidebar";
import { ScheduleSection } from "./ScheduleSection";
import { TriggerSection } from "./TriggerSection";
import { AutomationRunsSection } from "./AutomationRunsSection";
import { SummaryView, csvCell, tableGradeIssue, GradeBadge, DetailSectionsView } from "./run-results";
import { buildCourseFanoutSummary, countOkCourses, describeInstitutionFanoutProgress, type RunStateGroup } from "./attended-fanout";
import { composedGroupLabel } from "@/lib/workflows/fanout";
import type { ActiveStepLocation } from "./run-progress-sidebar";
import { upsertWorkflowDef, deleteWorkflowDef } from "@/lib/workflow-defs";
import { describeWorkflowScope, upsertWorkflowDefById } from "@/lib/workflows/types";
import { describeWorkflowScopeWithCounts } from "./resolved-scope-badge";
import { describeStepsToggle } from "./toggle-steps-summary";
import { buildWorkflowDeletePlan, armedWorkflowDeleteLabel } from "./workflow-delete-plan";
import { buildAbortRunConfirmMessage } from "./run-stop";
import { describeAutomationSummary } from "./workflow-panel-migration";
import { getStepDefinition as getStepDefinitionImpl } from "@/lib/workflows/registry";
import { getPresetDef } from "@/lib/workflows/presets";
import { toStoredDef } from "@/lib/workflows/preset-overrides";
import { isFieldVisible } from "@/lib/workflow-field-visibility";
import type { WorkflowDef, RuntimeField, WorkflowStepConfig, WorkflowScope } from "@/lib/workflows/types";
import type { UseWorkflowRunReturn } from "./useWorkflowRun";
import type { UseAutomationReturn } from "./useAutomation";
import type { User } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import styles from "../../page.module.css";
import panelStyles from "./WorkflowPanel.module.css";

interface WorkflowOptions {
  orgs: string[] | null;
  orgsError: string | null;
  hubCourses: Array<{ id: string; name: string; canvasUrl: string | null; repos: string[] }> | null;
  hubCoursesError: string | null;
  lmsCourseOptions: Array<{ url: string; name: string }> | null;
  lmsCourseOptionsError: string | null;
  lmsModuleOptions: Array<{ value: string; label: string }>;
  lmsModuleError: string | null;
  lmsModuleFromExport: boolean;
  deckTemplates: Array<{ id: string; name: string }> | null;
  deckTemplatesError: string | null;
  assignmentTemplates: Array<{ id: string; name: string }> | null;
  assignmentTemplatesError: string | null;
  testTemplates: Array<{ id: string; name: string }> | null;
  testTemplatesError: string | null;
  classSessionTemplates: Array<{ id: string; name: string }> | null;
  classSessionTemplatesError: string | null;
  institutions: string[];
  activeInstitution: string | null;
}

interface WorkflowPanelProps {
  selectedDef: WorkflowDef;
  expandedError: string | null;

  // Steps / configure
  editing: boolean;
  setEditing: (editing: boolean) => void;
  deleteArmed: boolean;
  setDeleteArmed: (armed: boolean) => void;
  expanded: { steps: WorkflowStepConfig[]; origins: Array<string | null>; topIndices: number[]; error: string | null };
  disabledSteps: Set<number>;
  setDisabledSteps: (steps: Set<number> | ((prev: Set<number>) => Set<number>)) => void;
  disabledStepsWithEnabledDependents: Set<number>;
  user: User | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any, "public", any> | null;
  custom: WorkflowDef[];
  workflows: WorkflowDef[];
  updateCustom: (defs: WorkflowDef[]) => void;
  handleWorkflowChange: (id: string) => void;
  handleScopeChange: (scope: WorkflowScope) => void;
  pendingDefRef: React.MutableRefObject<WorkflowDef | null>;
  saveTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;

  // Run lifecycle - running/runPause/runInput together drive the AC3 lock
  // for Steps and Schedule & trigger (runPause/runInput also render their
  // own prompts within Run Progress below).
  running: boolean;
  runPause: UseWorkflowRunReturn["runPause"];
  runInput: UseWorkflowRunReturn["runInput"];

  // Run form
  selectedWorkflowId: string;
  runtimeFields: RuntimeField[];
  values: Record<string, string>;
  onValueChange: (fieldKey: string, value: string) => void;
  validationError: string | null;
  runState: RunStateGroup[];
  stopRequested: boolean;
  onStopAfterCourse: () => void;
  // B4: a reachable stop for EVERY run, not just a course fan-out (the only
  // case stopRequested/onStopAfterCourse above ever covered) - see
  // run-stop.ts and useWorkflowRun.ts's abortRequestedRef for the "never
  // mid-step, always between steps" semantics.
  abortRequested: boolean;
  onAbortRun: () => void;
  pauseResolverRef: React.MutableRefObject<{ resolve: (go: boolean) => void } | null>;
  inputResolverRef: React.MutableRefObject<{ resolve: (value: string | Record<string, string>[] | File[] | null) => void } | null>;
  onRunClick: () => void;
  allStepsDisabled: boolean;
  uploadFiles: Record<string, File[]>;
  onUploadFilesChange: (files: Record<string, File[]> | ((prev: Record<string, File[]>) => Record<string, File[]>)) => void;
  optionsForFields: WorkflowOptions;
  tableHasGrade: boolean;
  initialRunInputRows: Array<Record<string, string>>;

  // Schedule & trigger
  isWorkflowHeadlessSafeById: (workflowId: string) => boolean;
  selectedHeadlessSafe: boolean;
  automation: UseAutomationReturn;

  // Disclosure open state is owned by WorkflowsTab (not this component) so
  // useWorkflowOptions can gate its eager-loading on "is Steps open" the same
  // way it used to gate on `panel === "build"`, and so the Automations tab's
  // "jump to this workflow's automation section" navigation (which writes
  // the legacy `ta-workflows-panel` key) can force it open on every click,
  // not just once - see WorkflowsTab and workflow-panel-migration.ts.
  stepsOpen: boolean;
  onToggleSteps: () => void;
  runHistoryOpen: boolean;
  onToggleRunHistory: () => void;
  automationOpen: boolean;
  onToggleAutomation: () => void;
}

/** Wraps editing affordances that must go read-only during a run (AC3): a
 * visible reason plus a native <fieldset disabled>, which disables every
 * nested input/button/select without threading a `disabled` prop through
 * each of WorkflowScopeControl/StepOverviewRow/ScheduleEditForm/
 * TriggerEditForm's many internal controls. */
function LockableSection({ locked, reason, children }: { locked: boolean; reason: string; children: ReactNode }) {
  return (
    <Box style={{ padding: "var(--space-2) 0 var(--space-1)" }}>
      {locked && (
        <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: "0 0 var(--space-2) 0", fontStyle: "italic" }}>
          {reason}
        </Typography>
      )}
      <Box component="fieldset"
        disabled={locked}
        style={{
          border: "none",
          margin: 0,
          padding: 0,
          opacity: locked ? 0.6 : 1,
          pointerEvents: locked ? "none" : undefined,
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

export function WorkflowPanel({
  selectedDef,
  expandedError,
  editing,
  setEditing,
  deleteArmed,
  setDeleteArmed,
  expanded,
  disabledSteps,
  setDisabledSteps,
  disabledStepsWithEnabledDependents,
  user,
  supabase,
  custom,
  workflows,
  updateCustom,
  handleWorkflowChange,
  handleScopeChange,
  pendingDefRef,
  saveTimerRef,
  running,
  runPause,
  runInput,
  selectedWorkflowId,
  runtimeFields,
  values,
  onValueChange,
  validationError,
  runState,
  stopRequested,
  onStopAfterCourse,
  abortRequested,
  onAbortRun,
  pauseResolverRef,
  inputResolverRef,
  onRunClick,
  allStepsDisabled,
  uploadFiles,
  onUploadFilesChange,
  optionsForFields,
  tableHasGrade,
  initialRunInputRows,
  isWorkflowHeadlessSafeById,
  selectedHeadlessSafe,
  automation,
  stepsOpen,
  onToggleSteps,
  runHistoryOpen,
  onToggleRunHistory,
  automationOpen,
  onToggleAutomation,
}: WorkflowPanelProps) {
  const getStepDefinition = getStepDefinitionImpl;

  // Editing a workflow's steps force-opens the Steps disclosure so
  // WorkflowBuilder is never hidden behind a collapsed toggle.
  const stepsUiOpen = stepsOpen || editing;

  // AC3: the same run-in-progress signal that used to disable the whole
  // Build/Automate tab now locks only the editing affordances within each
  // disclosure, with the reason stated inline rather than a dead control.
  const editingLocked = running || !!runPause || !!runInput;

  // Display name for each step, parallel to every runState group's own
  // `steps` array (every group shares the same step list, just run against
  // a different scope - see attended-fanout.ts). Computed once here, the
  // same lookup the per-step RunStepCard below already does inline, so
  // RunProgressSidebar can show identical step names without importing the
  // step registry itself.
  const stepDisplayNames = expanded.steps.map((step) => getStepDefinition(step.type)?.name ?? step.type);

  const workflowSchedules = (automation.schedules ?? []).filter((s) => s.workflowId === selectedDef.id);
  const workflowTriggers = (automation.triggers ?? []).filter((t) => t.workflowId === selectedDef.id);

  // B5: workflow_schedules.workflow_id / workflow_triggers.workflow_id carry
  // no FK/cascade (see workflow-delete-plan.ts's header) - this is what a
  // delete of selectedDef must ALSO remove so nothing survives, still
  // enabled, once its workflow is gone.
  const deletePlan = buildWorkflowDeletePlan(selectedDef.id, automation.schedules ?? [], automation.triggers ?? []);

  // A field whose StepInputSpec declared visibleWhen (types.ts - e.g.
  // course-schedule-from-source's per-source repo/cartridge/syllabus/
  // lmsCourse inputs) is dropped from the run form entirely while its
  // controlling field holds a different value - never rendered, so it can
  // never block submission while required (see the matching guard in
  // validate-run-form.ts) and never visible to accidentally re-fill with a
  // value meant for a different choice. Its stored value in `values`/
  // `uploadFiles` is untouched here - only rendering is filtered - so
  // switching the controlling field back restores what was previously
  // entered; useWorkflowRun.ts's own visibility check is what keeps a value
  // left over from an earlier choice from actually reaching the step.
  const visibleRuntimeFields = runtimeFields.filter((f) => isFieldVisible(f, values));
  const isCourseFanoutRun = runState.some((grp) => !!grp.courseId);

  // Collapses runPause/runInput (two differently-shaped hooks' own pause
  // states - see useWorkflowRun.ts) into the one {groupIndex, stepIndex}
  // shape RunProgressSidebar needs to flag "this step needs you" - it stays
  // decoupled from both hooks' richer types this way.
  const waitingFor: ActiveStepLocation | null = runPause
    ? { groupIndex: runPause.groupIndex, stepIndex: runPause.stepIndex }
    : runInput
    ? { groupIndex: runInput.groupIndex, stepIndex: runInput.stepIndex }
    : null;

  const fieldOptions = {
    orgs: optionsForFields.orgs,
    orgsError: optionsForFields.orgsError,
    hubCourses: optionsForFields.hubCourses,
    hubCoursesError: optionsForFields.hubCoursesError,
    lmsCourseOptions: optionsForFields.lmsCourseOptions,
    lmsCourseOptionsError: optionsForFields.lmsCourseOptionsError,
    lmsModuleOptions: optionsForFields.lmsModuleOptions,
    lmsModuleError: optionsForFields.lmsModuleError,
    lmsModuleFromExport: optionsForFields.lmsModuleFromExport,
    lmsModuleCanvasUrl: "",
    deckTemplates: optionsForFields.deckTemplates,
    deckTemplatesError: optionsForFields.deckTemplatesError,
    assignmentTemplates: optionsForFields.assignmentTemplates,
    assignmentTemplatesError: optionsForFields.assignmentTemplatesError,
    testTemplates: optionsForFields.testTemplates,
    testTemplatesError: optionsForFields.testTemplatesError,
    classSessionTemplates: optionsForFields.classSessionTemplates,
    classSessionTemplatesError: optionsForFields.classSessionTemplatesError,
    institutions: optionsForFields.institutions,
    activeInstitution: optionsForFields.activeInstitution,
  };

  return (
    <>
      {/* Shared header - name/description/scope badge used to be rendered
          once by Build (description) and once by Run (name + description +
          scope badge); now rendered exactly once (AC2). */}
      <Box style={{ marginBottom: "var(--space-3)" }}>
        <Typography component="h2" variant="h5" style={{ fontSize: "var(--font-size-lg)", margin: "0 0 var(--space-1) 0" }}>{selectedDef.name}</Typography>
        {selectedDef.description && <WorkflowDescription description={selectedDef.description} />}
        {describeWorkflowScope(selectedDef.scope) && (
          <Box className={styles.ghBadge} style={{ display: "inline-block", fontSize: "var(--font-size-md)", padding: "var(--space-1) var(--space-2)" }}>
            {/* B3(c): a "*" scope used to read "all Canvas courses" with no
                count - resolved here from the SAME option lists the run form
                already loaded (fieldOptions, below), so the badge answers
                "how many" before Run is ever clicked. */}
            Scoped: {describeWorkflowScopeWithCounts(selectedDef.scope, {
              institutionCount: fieldOptions.institutions.length,
              hubCourseCount: fieldOptions.hubCourses?.length ?? null,
              lmsCourseCount: fieldOptions.lmsCourseOptions?.length ?? null,
            })}
          </Box>
        )}
      </Box>

      {expandedError && <Typography component="p" variant="inherit" className={styles.error}>{expandedError}</Typography>}

      {/* Steps / configure - collapsed by default (AC2); force-open while
          editing so WorkflowBuilder is never hidden. */}
      <DisclosureToggle open={stepsUiOpen} onClick={onToggleSteps}>
        {/* B3(b): naming the steps that will actually run - not just a bare
            enabled/total count - so the CLOSED state alone answers "what
            will this workflow do" without opening it. */}
        {describeStepsToggle(
          expanded.steps.map((step, i) => ({
            name: stepDisplayNames[i] ?? step.type,
            enabled: !disabledSteps.has(expanded.topIndices[i]),
          }))
        )}
      </DisclosureToggle>
      {stepsUiOpen && (
        <LockableSection locked={editingLocked} reason="Editing steps is locked while this workflow is running.">
          {selectedDef.preset && selectedDef.presetOverride?.diverged && (
            <Typography component="p" variant="inherit" className={styles.error} style={{ marginBottom: "var(--space-2)" }}>
              This workflow has diverged from its preset: steps were added,
              removed, or reordered, so it now has its own step list and will
              NOT automatically pick up new preset steps. Reset to shipped to
              discard your edits and return to the current preset.
            </Typography>
          )}
          {selectedDef.preset && selectedDef.presetOverride && !selectedDef.presetOverride.diverged && (
            <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginBottom: "var(--space-2)" }}>
              This preset has been customized - your changes merge with any
              future preset updates automatically.
            </Typography>
          )}
          {selectedDef.preset && !selectedDef.presetOverride && (
            <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginBottom: "var(--space-2)" }}>
              This is a preset - editing scope or steps below saves your
              changes directly to it, for you only.
            </Typography>
          )}
          <WorkflowScopeControl
            scope={selectedDef.scope ?? {}}
            onChange={handleScopeChange}
            hubCourses={fieldOptions.hubCourses}
            institutions={fieldOptions.institutions}
            orgs={fieldOptions.orgs}
            lmsCourseOptions={fieldOptions.lmsCourseOptions}
            activeInstitution={fieldOptions.activeInstitution || null}
          />

          {!editing && (
            <Box className={styles.fieldHint}>
              <Box style={{ margin: "var(--space-2) 0" }}>
                Turn a step off to skip it in your own runs - this only
                affects you; the workflow itself (and other users) is
                unchanged.
              </Box>
              {expanded.steps.map((step, i) => {
                const stepDef = getStepDefinition(step.type);
                const topIndex = expanded.topIndices[i];
                const isDisabled = disabledSteps.has(topIndex);
                return (
                  <StepOverviewRow
                    key={i}
                    step={step}
                    index={i}
                    disabled={isDisabled}
                    origin={expanded.origins[i] ?? undefined}
                    dependencyWarning={disabledStepsWithEnabledDependents.has(topIndex)}
                    onToggle={() => {
                      setDisabledSteps((prev: Set<number>) => {
                        const next = new Set(prev);
                        if (next.has(topIndex)) next.delete(topIndex);
                        else next.add(topIndex);
                        return next;
                      });
                    }}
                    stepDef={stepDef}
                  />
                );
              })}
            </Box>
          )}

          <Box style={{ display: "grid", gap: "var(--space-2)", marginTop: "var(--space-2)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
            <Button size="small" variant="outlined" onClick={() => setEditing(true)}>
              Edit
            </Button>

            {!selectedDef.preset && (
              <Button
                size="small"
                variant="outlined"
                onClick={() => {
                  if (!deleteArmed) {
                    setDeleteArmed(true);
                  } else {
                    // B5: remove every schedule/trigger that targets this
                    // workflow FIRST, via the same handlers the Schedule &
                    // trigger disclosure's own "Remove" buttons use
                    // (automation.handleDeleteSchedule/handleDeleteTrigger),
                    // so none of them survive - still enabled, still firing
                    // server-side - once the workflow def row below is gone.
                    for (const id of deletePlan.scheduleIds) {
                      void automation.handleDeleteSchedule(id);
                    }
                    for (const id of deletePlan.triggerIds) {
                      void automation.handleDeleteTrigger(id);
                    }
                    if (user && supabase) {
                      void deleteWorkflowDef(supabase, selectedDef.id).catch(console.error);
                    }
                    updateCustom(custom.filter((w) => w.id !== selectedDef.id));
                    try {
                      localStorage.removeItem(`ta-workflow-values-${selectedDef.id}`);
                    } catch {
                      // Ignore storage failures; the key is best-effort cleanup.
                    }
                    const next = workflows.find((w) => w.id !== selectedDef.id);
                    const newId = next?.id ?? workflows[0]?.id;
                    if (newId) handleWorkflowChange(newId);
                  }
                }}
              >
                {deleteArmed ? armedWorkflowDeleteLabel(selectedDef.name, deletePlan) : "Delete"}
              </Button>
            )}

            {/* A preset has nothing to "delete" (the preset itself is code,
                always available) - once it has a saved override, "Reset to
                shipped" is the equivalent destructive action: discard the
                override and go back to the preset exactly as shipped (AC6).
                Reuses deleteArmed/setDeleteArmed - the two buttons never
                render for the same selectedDef, so the confirm state can't
                cross-contaminate between them. */}
            {selectedDef.preset && selectedDef.presetOverride && (
              <Button
                size="small"
                variant="outlined"
                onClick={() => {
                  if (!deleteArmed) {
                    setDeleteArmed(true);
                  } else {
                    if (user && supabase) {
                      void deleteWorkflowDef(supabase, selectedDef.id).catch(console.error);
                    }
                    updateCustom(custom.filter((w) => w.id !== selectedDef.id));
                    setDeleteArmed(false);
                  }
                }}
              >
                {deleteArmed ? "Confirm reset" : "Reset to shipped"}
              </Button>
            )}
          </Box>

          {editing && (
            <WorkflowBuilder
              def={selectedDef}
              others={workflows.filter((w) => w.id !== selectedDef.id)}
              picker={{ hubCourses: fieldOptions.hubCourses, institutions: fieldOptions.institutions, orgs: fieldOptions.orgs }}
              onChange={(next) => {
                // Saves against `next.id`'s OWN identity: for a preset id
                // this computes the delta over the CURRENT code preset
                // (toStoredDef -> diffAgainstPreset) instead of freezing a
                // full copy; for a plain custom workflow it is unchanged
                // from before (see docs/REGRESSION.md #153). upsertWorkflowDefById
                // (not a plain .map) is required here because the FIRST edit
                // to a never-before-customized preset has no existing entry
                // in `custom` to replace.
                const stored = toStoredDef(next, getPresetDef);
                updateCustom(upsertWorkflowDefById(custom, stored));
                if (user && supabase) {
                  pendingDefRef.current = stored;
                  if (saveTimerRef.current) {
                    clearTimeout(saveTimerRef.current);
                  }
                  saveTimerRef.current = setTimeout(() => {
                    if (pendingDefRef.current) {
                      void upsertWorkflowDef(supabase, user.id, pendingDefRef.current).catch(console.error);
                    }
                    pendingDefRef.current = null;
                  }, 800);
                }
              }}
              onDone={() => {
                if (user && supabase && saveTimerRef.current) {
                  clearTimeout(saveTimerRef.current);
                  if (pendingDefRef.current) {
                    void upsertWorkflowDef(supabase, user.id, pendingDefRef.current).catch(console.error);
                  }
                  pendingDefRef.current = null;
                }
                setEditing(false);
              }}
            />
          )}
        </LockableSection>
      )}

      {/* Run form - the page's primary content, always visible. Field
          layout (which fields sit in the always-visible primary column vs.
          the secondary "More settings" tabs) is RunFormFields.tsx's own
          concern (see its header comment for the full layout rationale);
          this component still owns the Run button and Run Progress, passed
          down as `afterPrimary` so they land right after the primary column
          and before the deferred secondary tabs - reaching Run never costs
          a scroll past settings most runs never touch. */}
      <Box style={{ marginTop: "var(--space-4)" }}>
        <RunFormFields
          fields={visibleRuntimeFields}
          values={values}
          onValueChange={onValueChange}
          options={fieldOptions}
          uploads={{ files: uploadFiles, setFiles: onUploadFilesChange }}
          scope={selectedDef.scope}
          afterPrimary={
            <>
              {validationError && <Typography component="p" variant="inherit" className={styles.error}>{validationError}</Typography>}

              <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", marginTop: "var(--space-2)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                <Button
                  variant="contained"
                  onClick={onRunClick}
                  loading={running}
                  loadingPosition="start"
                  disabled={running || !!runPause || !!runInput || !!expandedError || allStepsDisabled}
                  size="small"
                >
                  {running ? "Running…" : "Run"}
                </Button>
                {allStepsDisabled && (
                  <Box component="span" className={styles.fieldHint} style={{ color: "var(--danger)" }}>
                    Enable at least one step.
                  </Box>
                )}
              </Box>

              {/* Run Progress: the main column keeps every step's full
                  OUTPUT (progress text, errors, summaries, pause/input
                  prompts, the post-run course table) exactly as before;
                  RunProgressSidebar is the persistent step LIST + status
                  that used to only exist as each RunStepCard's own header,
                  scrolling out of view along with the rest of that card.
                  See WorkflowPanel.module.css's .runProgressLayout for the
                  two-column/stacked-on-narrow layout rationale. */}
              {runState.length > 0 && (
                <Box className={panelStyles.runProgressLayout}>
                <Box className={panelStyles.runProgressMain}>
                  <Typography component="h2" variant="h5" style={{ fontSize: "var(--font-size-lg)", marginBottom: "var(--space-4)" }}>Run Progress</Typography>
                  {(runState.some((grp) => grp.institution !== null) || isCourseFanoutRun) && (
                    <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: "0 0 var(--space-3) 0" }}>
                      {/* C1: a course fan-out already reports only SETTLED
                          courses via countOkCourses (courseStatus is set
                          once a course actually finishes - see attended-
                          fanout.ts). describeInstitutionFanoutProgress gives
                          the institution-fanout branch the same discipline -
                          a group whose steps are all still "pending" is NOT
                          ok, so this can never read e.g. "5/5 ok" the
                          instant Run is clicked. */}
                      {isCourseFanoutRun
                        ? `${countOkCourses(runState)}/${runState.length} courses ok`
                        : describeInstitutionFanoutProgress(runState)}
                    </Typography>
                  )}
                  {/* B4: EVERY run gets a reachable stop, not only a course
                      fan-out. "Stop after this course" (below) stays
                      course-fanout-only and waits for the current course to
                      finish; "Abort run" is available for every run and
                      checks the stop flag between STEPS as well - the
                      control an instructor running against the wrong single
                      course previously had no way to reach at all. */}
                  {running && (
                    <Box style={{ marginBottom: "var(--space-3)", display: "grid", gap: "var(--space-2)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                      {isCourseFanoutRun && (
                        <Button size="small" variant="outlined" onClick={onStopAfterCourse} disabled={stopRequested}>
                          {stopRequested ? "Stopping after this course…" : "Stop after this course"}
                        </Button>
                      )}
                      <Button
                        size="small"
                        variant="outlined"
                        color="error"
                        disabled={abortRequested}
                        onClick={() => {
                          if (window.confirm(buildAbortRunConfirmMessage())) {
                            onAbortRun();
                          }
                        }}
                      >
                        {abortRequested ? "Stopping…" : "Abort run"}
                      </Button>
                    </Box>
                  )}
                  {!running && abortRequested && (
                    <Typography component="p" variant="inherit" role="status" className={styles.error} style={{ margin: "0 0 var(--space-3) 0" }}>
                      Stopped before finishing - steps already completed were
                      left as they were (not undone); every step after the
                      stop was skipped, not run. This run&apos;s record shows
                      it was stopped.
                    </Typography>
                  )}
                  {runState.map((group, g) => (
                    <Fragment key={group.courseId ?? group.institution ?? g}>
                      {group.institution && !group.courseId && (
                        <Typography component="h3" variant="h6" style={{ fontSize: "var(--font-size-md)", fontWeight: 600, margin: g === 0 ? "0 0 var(--space-1) 0" : "var(--space-5) 0 var(--space-1) 0", color: "var(--hint-text)" }}>
                          {group.institution}
                        </Typography>
                      )}
                      {group.courseId && (
                        <Typography component="h3" variant="h6" style={{ fontSize: "var(--font-size-md)", fontWeight: 600, margin: g === 0 ? "0 0 var(--space-1) 0" : "var(--space-5) 0 var(--space-1) 0", color: "var(--hint-text)" }}>
                          Course {g + 1} of {runState.length}: {composedGroupLabel(group.courseName ?? "", group.institution)}
                        </Typography>
                      )}
                      {group.steps.map((state, i) => {
                        const stepDef = getStepDefinition(expanded.steps[i]?.type ?? "");
                        return (
                          <RunStepCard
                            key={i}
                            index={i}
                            stepDef={stepDef}
                            origin={expanded.origins[i] ?? undefined}
                            state={state}
                            summary={state.summary ? <SummaryView summary={state.summary} /> : undefined}
                          >
                            {runPause && runPause.groupIndex === g && runPause.stepIndex === i && (
                              <Box style={{ marginTop: "var(--space-3)" }}>
                                <Typography component="p" variant="inherit" className={styles.fieldHint}>{runPause.message}</Typography>
                                <Box style={{ display: "grid", gap: "var(--space-2)", marginTop: "var(--space-2)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
                                  <Button
                                    size="small"
                                    variant="contained"
                                    onClick={() => {
                                      pauseResolverRef.current?.resolve(true);
                                    }}
                                  >
                                    Continue
                                  </Button>
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    onClick={() => {
                                      pauseResolverRef.current?.resolve(false);
                                    }}
                                  >
                                    Cancel run
                                  </Button>
                                </Box>
                              </Box>
                            )}

                            {runInput && runInput.groupIndex === g && runInput.stepIndex === i && (
                              <RunInputPrompt
                                runInput={runInput}
                                onSubmit={(value) => {
                                  inputResolverRef.current?.resolve(value as string | Record<string, string>[] | File[] | null);
                                }}
                                onSkip={() => {
                                  inputResolverRef.current?.resolve(null);
                                }}
                                tableHasGrade={tableHasGrade}
                                tableGradeIssue={tableGradeIssue}
                                csvCell={csvCell}
                                initialRows={initialRunInputRows}
                                GradeBadge={GradeBadge}
                                DetailSectionsView={DetailSectionsView}
                              />
                            )}
                          </RunStepCard>
                        );
                      })}
                    </Fragment>
                  ))}

                  {!running && isCourseFanoutRun && (
                    <Box style={{ marginTop: "var(--space-5)" }}>
                      {runState.map((group, g) => {
                        const status = group.courseStatus ?? "skipped";
                        const badgeClass =
                          status === "ok" ? styles.ghBadgeSuccess : status === "failed" ? styles.ghBadgeDanger : styles.ghBadgeNeutral;
                        const label = status === "ok" ? "OK" : status === "failed" ? "Failed" : "Skipped";
                        return (
                          <Box
                            key={group.courseId ?? g}
                            style={{
                              display: "grid",
                              justifyContent: "space-between",
                              alignItems: "center",
                              padding: "var(--space-2) 0",
                              borderBottom: "1px solid var(--field-border)",
                              gridAutoFlow: "column",
                              gridAutoColumns: "minmax(0, max-content)",
                            }}
                          >
                            <Box component="span">{group.courseName}</Box>
                            <Box component="span" className={`${styles.ghBadge} ${badgeClass}`}>{label}</Box>
                          </Box>
                        );
                      })}
                      <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginTop: "var(--space-3)", fontWeight: 600 }}>
                        {buildCourseFanoutSummary(
                          runState.map((group) => ({
                            courseId: group.courseId ?? "",
                            courseName: group.courseName ?? "",
                            status: group.courseStatus ?? "skipped",
                          }))
                        )}
                      </Typography>
                    </Box>
                  )}
                </Box>

                <RunProgressSidebar groups={runState} stepNames={stepDisplayNames} waitingFor={waitingFor} />
                </Box>
              )}
            </>
          }
        />
      </Box>

      {/* Run history - collapsed by default, placed after the run form
          (rather than beside Steps, before it) so it never pushes the run
          form down the page - see this file's header comment for the full
          placement rationale. No live count in the toggle label: unlike
          Steps/Schedule & trigger, whose counts come from state already
          loaded for other reasons, a run count would mean fetching runs
          just to render the closed disclosure - exactly the eager query
          AC4 rules out. */}
      <DisclosureToggle open={runHistoryOpen} onClick={onToggleRunHistory}>
        Run history
      </DisclosureToggle>
      {runHistoryOpen && (
        <Box style={{ padding: "var(--space-2) 0 var(--space-1)" }}>
          <AutomationRunsSection
            workflowId={selectedDef.id}
            workflowName={selectedDef.name}
            emptyMessage="This workflow has not been run yet."
          />
        </Box>
      )}

      {/* Schedule & trigger - collapsed by default (AC2), summarized so the
          common "nothing set up" case is visible without opening it. */}
      <DisclosureToggle open={automationOpen} onClick={onToggleAutomation}>
        Schedule &amp; trigger ({describeAutomationSummary(workflowSchedules.length, workflowTriggers.length)})
      </DisclosureToggle>
      {automationOpen && (
        <LockableSection locked={editingLocked} reason="Scheduling and triggers are locked while this workflow is running.">
          <ScheduleSection
            scheduleForm={automation.scheduleForm}
            setScheduleForm={automation.setScheduleForm}
            editingScheduleId={automation.editingScheduleId}
            setEditingScheduleId={automation.setEditingScheduleId}
            schedules={automation.schedules}
            scheduleBusy={automation.scheduleBusy}
            scheduleError={automation.scheduleError}
            setScheduleError={automation.setScheduleError}
            scheduleRemoveConfirm={automation.scheduleRemoveConfirm}
            setScheduleRemoveConfirm={automation.setScheduleRemoveConfirm}
            selectedDef={selectedDef}
            runtimeFields={runtimeFields}
            hubCourses={fieldOptions.hubCourses}
            institutions={fieldOptions.institutions}
            activeInstitution={fieldOptions.activeInstitution}
            user={user}
            expandedError={expandedError}
            isWorkflowHeadlessSafeById={isWorkflowHeadlessSafeById}
            selectedHeadlessSafe={selectedHeadlessSafe}
            workflows={workflows}
            onCreate={automation.handleCreateSchedule}
            onSaveEdit={automation.handleSaveEditSchedule}
            onToggle={automation.handleToggleSchedule}
            onDelete={automation.handleDeleteSchedule}
          />

          <TriggerSection
            triggerForm={automation.triggerForm}
            setTriggerForm={automation.setTriggerForm}
            editingTriggerId={automation.editingTriggerId}
            setEditingTriggerId={automation.setEditingTriggerId}
            triggers={automation.triggers}
            triggerBusy={automation.triggerBusy}
            triggerError={automation.triggerError}
            setTriggerError={automation.setTriggerError}
            triggerRemoveConfirm={automation.triggerRemoveConfirm}
            setTriggerRemoveConfirm={automation.setTriggerRemoveConfirm}
            selectedDef={selectedDef}
            selectedWorkflowId={selectedWorkflowId}
            hubCourses={fieldOptions.hubCourses}
            institutions={fieldOptions.institutions}
            activeInstitution={fieldOptions.activeInstitution}
            user={user}
            expandedError={expandedError}
            isWorkflowHeadlessSafeById={isWorkflowHeadlessSafeById}
            selectedHeadlessSafe={selectedHeadlessSafe}
            webhookSetup={automation.webhookSetup}
            setWebhookSetup={automation.setWebhookSetup}
            webhookBaseUrl={automation.webhookBaseUrl}
            orgs={fieldOptions.orgs}
            orgsError={fieldOptions.orgsError}
            workflows={workflows}
            onCreate={automation.handleCreateTrigger}
            onSaveEdit={automation.handleSaveEditTrigger}
            onToggle={automation.handleToggleTrigger}
            onDelete={automation.handleDeleteTrigger}
          />
        </LockableSection>
      )}
    </>
  );
}
