"use client";

import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import { Button } from "@mui/material";
import { describeScheduleCadence, type WorkflowSchedule } from "@/lib/workflow-schedules";
import { scheduleToForm, type ScheduleFormData } from "@/lib/workflow-form-helpers";
import type { WorkflowDef, RuntimeField } from "@/lib/workflows/types";
import { lastRunChip } from "./automation-inventory-logic";
import { ScheduleEditForm } from "./ScheduleEditForm";
import styles from "../../page.module.css";

interface ScheduleSectionProps {
  scheduleForm: ScheduleFormData | null;
  setScheduleForm: (form: ScheduleFormData | null | ((prev: ScheduleFormData | null) => ScheduleFormData | null)) => void;
  editingScheduleId: string | null;
  setEditingScheduleId: (id: string | null) => void;
  schedules: WorkflowSchedule[] | null;
  scheduleBusy: boolean;
  scheduleError: string | null;
  setScheduleError: (error: string | null) => void;
  scheduleRemoveConfirm: string | null;
  setScheduleRemoveConfirm: (id: string | null) => void;
  selectedDef: WorkflowDef | null;
  runtimeFields: RuntimeField[];
  hubCourses: Array<{ id: string; name: string; canvasUrl: string | null; repos: string[] }> | null;
  institutions: string[];
  activeInstitution: string | null;
  user: unknown;
  expandedError: string | null;
  isWorkflowHeadlessSafeById: (workflowId: string) => boolean;
  selectedHeadlessSafe: boolean;
  workflows: WorkflowDef[];
  onCreate: () => void;
  onSaveEdit: (scheduleId: string) => void;
  onToggle: (schedule: WorkflowSchedule) => void;
  onDelete: (scheduleId: string) => void;
}

export function ScheduleSection({
  scheduleForm,
  setScheduleForm,
  editingScheduleId,
  setEditingScheduleId,
  schedules,
  scheduleBusy,
  scheduleError,
  setScheduleError,
  scheduleRemoveConfirm,
  setScheduleRemoveConfirm,
  selectedDef,
  runtimeFields,
  hubCourses,
  institutions,
  activeInstitution,
  user,
  expandedError,
  isWorkflowHeadlessSafeById,
  selectedHeadlessSafe,
  workflows,
  onCreate,
  onSaveEdit,
  onToggle,
  onDelete,
}: ScheduleSectionProps) {
  return (
    <>
      <Typography component="h3" variant="h6" style={{ fontSize: "var(--font-size-md)", margin: "0 0 var(--space-1) 0" }}>Schedule</Typography>
      <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: "0 0 var(--space-2) 0" }}>
        Run this workflow at a set time, optionally repeating.
      </Typography>
      <Button
        variant="outlined"
        size="small"
        disabled={!user || !!expandedError}
        onClick={() =>
          setScheduleForm((prev) =>
            prev
              ? null
              : { runAt: "", repeat: "none", intervalValue: "30", intervalUnit: "minutes", courseId: "", institution: activeInstitution || "", unattended: false, daysOfWeek: [] }
          )
        }
      >
        {scheduleForm ? "Cancel schedule" : "Schedule…"}
      </Button>

      {scheduleForm && (
        <ScheduleEditForm
          scheduleForm={scheduleForm}
          setScheduleForm={setScheduleForm}
          editingScheduleId={editingScheduleId}
          setEditingScheduleId={setEditingScheduleId}
          setScheduleError={setScheduleError}
          schedules={schedules}
          scheduleBusy={scheduleBusy}
          error={null}
          selectedDef={selectedDef}
          runtimeFields={runtimeFields}
          hubCourses={hubCourses}
          institutions={institutions}
          isWorkflowHeadlessSafeById={isWorkflowHeadlessSafeById}
          selectedHeadlessSafe={selectedHeadlessSafe}
          onSaveEdit={onSaveEdit}
          onCreate={onCreate}
        />
      )}

      {scheduleError && <Typography component="p" variant="inherit" className={styles.error}>{scheduleError}</Typography>}

      {schedules && schedules.length > 0 && (
        <Box style={{ marginTop: "var(--space-5)" }}>
          <Typography component="h3" variant="h6" style={{ fontSize: "var(--font-size-md)", margin: "0 0 var(--space-2) 0" }}>Scheduled runs</Typography>
          {schedules.map((s) => {
            const courseName = s.courseId
              ? hubCourses?.find((c) => c.id === s.courseId)?.name ?? "course"
              : null;
            const attachment = [courseName, s.institution].filter(Boolean).join(", ");
            const chip = lastRunChip(s.lastRunStatus, s.lastRunAt);
            return (
              <Box key={s.id} style={{ display: "grid", gap: "var(--space-1)", padding: "var(--space-2) 0", borderTop: "1px solid var(--field-border)", fontSize: "var(--font-size-md)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
                <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                  <Box component="span" style={{ fontWeight: 600 }}>{s.workflowName}</Box>
                  {s.unattended && (
                    <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeAccent}`}>Unattended</Box>
                  )}
                  {chip.text && (
                    <Box component="span" className={`${styles.ghBadge} ${chip.class}`}>{chip.text}</Box>
                  )}
                  <Box component="span" style={{ color: "var(--text-secondary)" }}>
                    {s.enabled
                      ? `next run ${new Date(s.nextRunAt).toLocaleString()} (${describeScheduleCadence(s)})`
                      : "disabled"}
                    {attachment ? ` - ${attachment}` : ""}
                  </Box>
                  <Box component="span" style={{ marginLeft: "auto", display: "grid", gap: "var(--space-2)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
                    {workflows.find((w) => w.id === s.workflowId) ? (
                      <Button
                        type="button"
                        className={styles.linkButton}
                        onClick={() => {
                          setScheduleForm(scheduleToForm(s));
                          setEditingScheduleId(s.id);
                        }}
                      >
                        Edit
                      </Button>
                    ) : null}
                    <Button type="button" className={styles.linkButton} onClick={() => void onToggle(s)}>
                      {s.enabled ? "Disable" : "Enable"}
                    </Button>
                    <Button
                      type="button"
                      className={styles.linkButton}
                      style={{ color: "var(--danger)" }}
                      onClick={() =>
                        scheduleRemoveConfirm === s.id
                          ? void onDelete(s.id)
                          : setScheduleRemoveConfirm(s.id)
                      }
                    >
                      {scheduleRemoveConfirm === s.id ? "Confirm" : "Remove"}
                    </Button>
                  </Box>
                </Box>
                {s.lastRunDetail && (
                  <Box component="span" className={styles.fieldHint} style={{ margin: 0, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={s.lastRunDetail}>
                    {s.lastRunDetail}
                  </Box>
                )}
              </Box>
            );
          })}
        </Box>
      )}
    </>
  );
}
