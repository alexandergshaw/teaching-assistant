"use client";

// One schedule/trigger row in the Automations hub table (AutomationsPanel):
// a summary <tr> (name, fires, last run, next run, enabled, unattended,
// actions) plus - when expanded - a full-width detail <tr> beneath it (a
// "Details" disclosure showing every field on the row, or the SAME
// ScheduleEditForm/TriggerEditForm the per-workflow Automate panel uses when
// editing). Delete is intentionally not offered here - the per-workflow
// Automate panel remains the place for that.
//
// The detail <tr> spans every column (colSpan={AUTOMATION_TABLE_COLUMN_COUNT})
// rather than being squeezed into one - AutomationRunsSection (the lazily-
// loaded recent-runs table) and the edit forms both need real width.

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { useState } from "react";
import { describeScheduleCadence, type WorkflowSchedule } from "@/lib/workflow-schedules";
import {
  describeTrigger,
  getEventSource,
  parseInstitutionsConfig,
  type WorkflowTrigger,
} from "@/lib/workflow-triggers";
import type { ScheduleFormData, TriggerFormData } from "@/lib/workflow-form-helpers";
import type { WorkflowDef } from "@/lib/workflows/types";
import { lastRunChip, resolveCourseName, formatFieldValues } from "./automation-inventory-logic";
import { AutomationRunsSection } from "./AutomationRunsSection";
import { AutomationRunNow } from "./AutomationRunNow";
import { ScheduleEditForm } from "./ScheduleEditForm";
import { TriggerEditForm } from "./TriggerEditForm";
import styles from "../../page.module.css";
import tableStyles from "./AutomationsTable.module.css";
import { TableCell as MuiTableCell, TableRow as MuiTableRow } from "@mui/material";

type HubCourse = { id: string; name: string; canvasUrl: string | null; repos: string[] };

/** Name, Fires, Status, Last run, Next run, Enabled, Unattended, Actions -
 * kept as a constant so the summary row's cell count and the detail row's
 * colSpan can never drift apart. Status and Last run are two separate
 * columns (Status = lastRunStatus, Last run = lastRunAt timestamp only) -
 * see automations-table-helpers.ts's AutomationSortField. */
export const AUTOMATION_TABLE_COLUMN_COUNT = 8;

function DetailLine({ label, value }: { label: string; value: string }) {
  return (
    <Box className={styles.fieldHint} style={{ margin: 0 }}>
      <Box component="span" style={{ fontWeight: 600 }}>{label}:</Box> {value}
    </Box>
  );
}

function FieldValuesSnapshot({ fieldValues }: { fieldValues: Record<string, string> }) {
  const entries = formatFieldValues(fieldValues);
  if (entries.length === 0) return null;
  return (
    <DetailLine
      label="Field values"
      value={entries.map(({ key, value }) => `${key}: ${value}`).join(", ")}
    />
  );
}

const detailBoxStyle: React.CSSProperties = {
  border: "1px solid var(--field-border)",
  borderRadius: "var(--radius-sm)",
  padding: "var(--space-3)",
  display: "grid",
  gap: "var(--space-1)",
  gridTemplateColumns: "minmax(0, 1fr)",
        alignContent: "start"};

/** Name cell: the workflow link plus its category badge, if any. Repeats per
 * row (one row per schedule/trigger, not per workflow) now that grouping is
 * Scheduled/Triggered rather than by workflow. */
function NameCell({
  workflowId,
  workflowName,
  workflows,
  onSelectWorkflow,
}: {
  workflowId: string;
  workflowName: string;
  workflows: WorkflowDef[];
  onSelectWorkflow: (workflowId: string, panel: "automate") => void;
}) {
  const category = workflows.find((w) => w.id === workflowId)?.category;
  return (
    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">
      <Box style={{ display: "grid", gap: "var(--space-1)", alignItems: "flex-start", gridTemplateColumns: "minmax(0, 1fr)", justifyItems: "start", alignContent: "start" }}>
        <Button
          type="button"
          className={styles.linkButton}
          onClick={() => onSelectWorkflow(workflowId, "automate")}
          style={{ fontWeight: 600 }}
        >
          {workflowName}
        </Button>
        {category && (
          <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeNeutral}`} style={{ fontSize: "var(--font-size-xs)" }}>
            {category}
          </Box>
        )}
      </Box>
    </MuiTableCell>
  );
}

/** The Status column: the run outcome badge only (ok/error/skipped/running/
 * did-not-finish), text-first via lastRunChip so status is never conveyed by
 * colour alone. Split from the timestamp (LastRunAtCell) so each is
 * independently sortable - see automations-table-helpers.ts's
 * "lastRunStatus"/"lastRunAt" sort fields. */
function StatusCell({
  status,
  runAt,
  detail,
}: {
  status: string | null;
  runAt: string | null;
  detail: string | null;
}) {
  const chip = lastRunChip(status, runAt);
  return (
    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" title={detail ?? undefined}>
      {chip.text ? (
        <Box component="span" className={`${styles.ghBadge} ${chip.class}`}>{chip.text}</Box>
      ) : (
        <Box component="span" className={styles.fieldHint} style={{ margin: 0 }}>
          Never run
        </Box>
      )}
    </MuiTableCell>
  );
}

/** The Last run column: the timestamp only, no status badge - see
 * StatusCell above for the split rationale. */
function LastRunAtCell({ runAt }: { runAt: string | null }) {
  return <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{runAt ? new Date(runAt).toLocaleString() : "—"}</MuiTableCell>;
}

function EnabledCell({ enabled }: { enabled: boolean }) {
  return (
    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">
      <Box component="span" className={`${styles.ghBadge} ${enabled ? styles.ghBadgeSuccess : styles.ghBadgeNeutral}`}>
        {enabled ? "Enabled" : "Disabled"}
      </Box>
    </MuiTableCell>
  );
}

function UnattendedCell({ unattended }: { unattended: boolean }) {
  return <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" style={{ color: "var(--text-secondary)" }}>{unattended ? "Yes" : "No"}</MuiTableCell>;
}

function ActionsCell({
  expanded,
  onToggleExpanded,
  enabled,
  onToggle,
  runNow,
}: {
  expanded: boolean;
  onToggleExpanded: () => void;
  enabled: boolean;
  onToggle: () => void;
  /** The row's AutomationRunNow control - rendered as a peer of Details/
   * Enable so AC1's "must not crowd out Details/Edit" holds via the SAME
   * flex-wrap the other two buttons already rely on for narrow viewports. */
  runNow: React.ReactNode;
}) {
  return (
    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">
      <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "flex-start", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
        <Button type="button" className={styles.linkButton} onClick={onToggleExpanded}>
          {expanded ? "Hide" : "Details"}
        </Button>
        <Button type="button" className={styles.linkButton} onClick={onToggle}>
          {enabled ? "Disable" : "Enable"}
        </Button>
        {runNow}
      </Box>
    </MuiTableCell>
  );
}

export interface ScheduleRowProps {
  schedule: WorkflowSchedule;
  schedules: WorkflowSchedule[] | null;
  workflows: WorkflowDef[];
  onSelectWorkflow: (workflowId: string, panel: "automate") => void;
  hubCourses: HubCourse[] | null;
  institutions: string[];
  isWorkflowHeadlessSafeById: (workflowId: string) => boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  isEditing: boolean;
  editForm: ScheduleFormData | null;
  setEditForm: (form: ScheduleFormData | null | ((prev: ScheduleFormData | null) => ScheduleFormData | null)) => void;
  editBusy: boolean;
  editError: string | null;
  onStartEdit: () => void;
  onSaveEdit: (scheduleId: string) => void;
  onCancelEdit: () => void;
  onToggle: (schedule: WorkflowSchedule) => void;
}

export function ScheduleRow({
  schedule,
  schedules,
  workflows,
  onSelectWorkflow,
  hubCourses,
  institutions,
  isWorkflowHeadlessSafeById,
  expanded,
  onToggleExpanded,
  isEditing,
  editForm,
  setEditForm,
  editBusy,
  editError,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onToggle,
}: ScheduleRowProps) {
  const courseName = resolveCourseName(schedule.courseId, hubCourses);
  // Bumped after a manual "Run now" finishes so the Recent runs table below
  // (only mounted while `expanded`) refetches and shows the new run (AC5).
  const [runsRefreshToken, setRunsRefreshToken] = useState(0);

  return (
    <>
      <MuiTableRow>
        <NameCell workflowId={schedule.workflowId} workflowName={schedule.workflowName} workflows={workflows} onSelectWorkflow={onSelectWorkflow} />
        <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{describeScheduleCadence(schedule)}</MuiTableCell>
        <StatusCell status={schedule.lastRunStatus} runAt={schedule.lastRunAt} detail={schedule.lastRunDetail} />
        <LastRunAtCell runAt={schedule.lastRunAt} />
        <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{schedule.enabled ? new Date(schedule.nextRunAt).toLocaleString() : "—"}</MuiTableCell>
        <EnabledCell enabled={schedule.enabled} />
        <UnattendedCell unattended={schedule.unattended} />
        <ActionsCell
          expanded={expanded}
          onToggleExpanded={onToggleExpanded}
          enabled={schedule.enabled}
          onToggle={() => void onToggle(schedule)}
          runNow={
            <AutomationRunNow
              kind="schedule"
              id={schedule.id}
              workflowId={schedule.workflowId}
              workflows={workflows}
              isWorkflowHeadlessSafeById={isWorkflowHeadlessSafeById}
              onRunFinished={() => setRunsRefreshToken((n) => n + 1)}
            />
          }
        />
      </MuiTableRow>

      {expanded && !isEditing && (
        <MuiTableRow className={tableStyles.detailRow}>
          <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" colSpan={AUTOMATION_TABLE_COLUMN_COUNT}>
            <Box style={detailBoxStyle}>
              <DetailLine label="First run" value={new Date(schedule.nextRunAt).toLocaleString()} />
              <DetailLine label="Repeat" value={describeScheduleCadence(schedule)} />
              {schedule.repeat === "interval" && schedule.intervalMinutes !== null && (
                <DetailLine label="Interval" value={`${schedule.intervalMinutes} minutes`} />
              )}
              <DetailLine label="Course" value={courseName ?? "None"} />
              <DetailLine label="Institution" value={schedule.institution ?? "None"} />
              <DetailLine label="Unattended" value={schedule.unattended ? "Yes" : "No"} />
              <DetailLine
                label="Last run"
                value={
                  schedule.lastRunStatus
                    ? `${schedule.lastRunStatus}${schedule.lastRunAt ? ` at ${new Date(schedule.lastRunAt).toLocaleString()}` : ""}${schedule.lastRunDetail ? ` - ${schedule.lastRunDetail}` : ""}`
                    : "Never"
                }
              />
              <FieldValuesSnapshot fieldValues={schedule.fieldValues} />
              <Box>
                <Button type="button" className={styles.linkButton} onClick={onStartEdit}>
                  Edit
                </Button>
              </Box>
              <AutomationRunsSection triggerRef={schedule.id} workflowName={schedule.workflowName} refreshToken={runsRefreshToken} />
            </Box>
          </MuiTableCell>
        </MuiTableRow>
      )}

      {isEditing && editForm && (
        <MuiTableRow className={tableStyles.detailRow}>
          <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" colSpan={AUTOMATION_TABLE_COLUMN_COUNT}>
            <ScheduleEditForm
              scheduleForm={editForm}
              setScheduleForm={setEditForm}
              editingScheduleId={schedule.id}
              setEditingScheduleId={onCancelEdit}
              setScheduleError={() => {}}
              schedules={schedules}
              scheduleBusy={editBusy}
              error={editError}
              selectedDef={null}
              runtimeFields={[]}
              hubCourses={hubCourses}
              institutions={institutions}
              isWorkflowHeadlessSafeById={isWorkflowHeadlessSafeById}
              selectedHeadlessSafe={false}
              onSaveEdit={onSaveEdit}
              onCreate={() => {}}
            />
          </MuiTableCell>
        </MuiTableRow>
      )}
    </>
  );
}

export interface TriggerRowProps {
  trigger: WorkflowTrigger;
  triggers: WorkflowTrigger[] | null;
  workflows: WorkflowDef[];
  onSelectWorkflow: (workflowId: string, panel: "automate") => void;
  hubCourses: HubCourse[] | null;
  institutions: string[];
  activeInstitution: string | null;
  isWorkflowHeadlessSafeById: (workflowId: string) => boolean;
  orgs: string[] | null;
  orgsError: string | null;
  expanded: boolean;
  onToggleExpanded: () => void;
  isEditing: boolean;
  editForm: TriggerFormData | null;
  setEditForm: (form: TriggerFormData | null | ((prev: TriggerFormData | null) => TriggerFormData | null)) => void;
  editBusy: boolean;
  editError: string | null;
  onStartEdit: () => void;
  onSaveEdit: (triggerId: string) => void;
  onCancelEdit: () => void;
  onToggle: (trigger: WorkflowTrigger) => void;
}

export function TriggerRow({
  trigger,
  triggers,
  workflows,
  onSelectWorkflow,
  hubCourses,
  institutions,
  activeInstitution,
  isWorkflowHeadlessSafeById,
  orgs,
  orgsError,
  expanded,
  onToggleExpanded,
  isEditing,
  editForm,
  setEditForm,
  editBusy,
  editError,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onToggle,
}: TriggerRowProps) {
  const courseName = resolveCourseName(trigger.courseId, hubCourses);
  const source = getEventSource(trigger.eventType);
  // Bumped after a manual "Run now" finishes so the Recent runs table below
  // (only mounted while `expanded`) refetches and shows the new run (AC5).
  const [runsRefreshToken, setRunsRefreshToken] = useState(0);

  return (
    <>
      <MuiTableRow>
        <NameCell workflowId={trigger.workflowId} workflowName={trigger.workflowName} workflows={workflows} onSelectWorkflow={onSelectWorkflow} />
        <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{describeTrigger(trigger)}</MuiTableCell>
        <StatusCell status={trigger.lastRunStatus} runAt={trigger.lastFiredAt} detail={trigger.lastRunDetail} />
        <LastRunAtCell runAt={trigger.lastFiredAt} />
        <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" title="Event-driven - no fixed next run">{"—"}</MuiTableCell>
        <EnabledCell enabled={trigger.enabled} />
        <UnattendedCell unattended={trigger.unattended} />
        <ActionsCell
          expanded={expanded}
          onToggleExpanded={onToggleExpanded}
          enabled={trigger.enabled}
          onToggle={() => void onToggle(trigger)}
          runNow={
            <AutomationRunNow
              kind="trigger"
              id={trigger.id}
              workflowId={trigger.workflowId}
              workflows={workflows}
              isWorkflowHeadlessSafeById={isWorkflowHeadlessSafeById}
              onRunFinished={() => setRunsRefreshToken((n) => n + 1)}
            />
          }
        />
      </MuiTableRow>

      {expanded && !isEditing && (
        <MuiTableRow className={tableStyles.detailRow}>
          <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" colSpan={AUTOMATION_TABLE_COLUMN_COUNT}>
            <Box style={detailBoxStyle}>
              <DetailLine label="Event" value={source?.label ?? trigger.eventType} />
              {(source?.configFields ?? []).map((field) => {
                const raw = trigger.eventConfig[field.key] ?? "";
                if (!raw) return null;
                let display = raw;
                if (field.type === "boolean") {
                  display = raw === "1" ? "Yes" : "No";
                } else if (field.type === "institutions") {
                  const parsed = parseInstitutionsConfig({ institutions: raw });
                  display = parsed.all ? "All institutions" : parsed.list.join(", ") || "(none)";
                } else if (field.type === "course") {
                  display = resolveCourseName(raw, hubCourses) ?? raw;
                } else if (field.type === "workflow") {
                  display = raw === "*" ? "Any workflow" : workflows.find((w) => w.id === raw)?.name ?? raw;
                }
                return <DetailLine key={field.key} label={field.label} value={display} />;
              })}
              <DetailLine label="Course" value={courseName ?? "None"} />
              <DetailLine label="Institution" value={trigger.institution ?? "None"} />
              <DetailLine label="Unattended" value={trigger.unattended ? "Yes" : "No"} />
              <DetailLine
                label="Last run"
                value={
                  trigger.lastRunStatus
                    ? `${trigger.lastRunStatus}${trigger.lastFiredAt ? ` at ${new Date(trigger.lastFiredAt).toLocaleString()}` : ""}${trigger.lastRunDetail ? ` - ${trigger.lastRunDetail}` : ""}`
                    : "Never"
                }
              />
              <FieldValuesSnapshot fieldValues={trigger.fieldValues} />
              <Box>
                <Button type="button" className={styles.linkButton} onClick={onStartEdit}>
                  Edit
                </Button>
              </Box>
              <AutomationRunsSection triggerRef={trigger.id} workflowName={trigger.workflowName} refreshToken={runsRefreshToken} />
            </Box>
          </MuiTableCell>
        </MuiTableRow>
      )}

      {isEditing && editForm && (
        <MuiTableRow className={tableStyles.detailRow}>
          <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" colSpan={AUTOMATION_TABLE_COLUMN_COUNT}>
            <TriggerEditForm
              triggerForm={editForm}
              setTriggerForm={setEditForm}
              editingTriggerId={trigger.id}
              setEditingTriggerId={onCancelEdit}
              setTriggerError={() => {}}
              triggers={triggers}
              triggerBusy={editBusy}
              error={editError}
              selectedDef={null}
              selectedWorkflowId={trigger.workflowId}
              hubCourses={hubCourses}
              institutions={institutions}
              activeInstitution={activeInstitution}
              isWorkflowHeadlessSafeById={isWorkflowHeadlessSafeById}
              selectedHeadlessSafe={false}
              orgs={orgs}
              orgsError={orgsError}
              workflows={workflows}
              onSaveEdit={onSaveEdit}
              onCreate={() => {}}
            />
          </MuiTableCell>
        </MuiTableRow>
      )}
    </>
  );
}
