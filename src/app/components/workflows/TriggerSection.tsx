"use client";

import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import { Button } from "@mui/material";
import { describeTrigger, type WorkflowTrigger } from "@/lib/workflow-triggers";
import { triggerToForm, type TriggerFormData } from "@/lib/workflow-form-helpers";
import type { WorkflowDef } from "@/lib/workflows/types";
import { lastRunChip } from "./automation-inventory-logic";
import { TriggerEditForm } from "./TriggerEditForm";
import styles from "../../page.module.css";

interface TriggerSectionProps {
  triggerForm: TriggerFormData | null;
  setTriggerForm: (form: TriggerFormData | null | ((prev: TriggerFormData | null) => TriggerFormData | null)) => void;
  editingTriggerId: string | null;
  setEditingTriggerId: (id: string | null) => void;
  triggers: WorkflowTrigger[] | null;
  triggerBusy: boolean;
  triggerError: string | null;
  setTriggerError: (error: string | null) => void;
  triggerRemoveConfirm: string | null;
  setTriggerRemoveConfirm: (id: string | null) => void;
  selectedDef: WorkflowDef | null;
  selectedWorkflowId: string;
  hubCourses: Array<{ id: string; name: string; canvasUrl: string | null; repos: string[] }> | null;
  institutions: string[];
  activeInstitution: string | null;
  user: unknown;
  expandedError: string | null;
  isWorkflowHeadlessSafeById: (workflowId: string) => boolean;
  selectedHeadlessSafe: boolean;
  webhookSetup: null | { ok: true; org: string; url: string; alreadyExisted: boolean } | { ok: false; org: string; url: string; error: string };
  setWebhookSetup: (setup: null | { ok: true; org: string; url: string; alreadyExisted: boolean } | { ok: false; org: string; url: string; error: string }) => void;
  webhookBaseUrl: string;
  orgs: string[] | null;
  orgsError: string | null;
  workflows: WorkflowDef[];
  onCreate: () => void;
  onSaveEdit: (triggerId: string) => void;
  onToggle: (trigger: WorkflowTrigger) => void;
  onDelete: (triggerId: string) => void;
}

export function TriggerSection({
  triggerForm,
  setTriggerForm,
  editingTriggerId,
  setEditingTriggerId,
  triggers,
  triggerBusy,
  triggerError,
  setTriggerError,
  triggerRemoveConfirm,
  setTriggerRemoveConfirm,
  selectedDef,
  selectedWorkflowId,
  hubCourses,
  institutions,
  activeInstitution,
  user,
  expandedError,
  isWorkflowHeadlessSafeById,
  selectedHeadlessSafe,
  webhookSetup,
  setWebhookSetup,
  webhookBaseUrl,
  orgs,
  orgsError,
  workflows,
  onCreate,
  onSaveEdit,
  onToggle,
  onDelete,
}: TriggerSectionProps) {
  return (
    <>
      <Typography component="h3" variant="h6" style={{ fontSize: "var(--font-size-md)", margin: "var(--space-6) 0 var(--space-1) 0", paddingTop: "var(--space-4)", borderTop: "1px solid var(--field-border)" }}>Triggers</Typography>
      <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: "0 0 var(--space-2) 0" }}>
        Run this workflow automatically when an event happens - a submission, a message, a repo push, another workflow finishing, or an inbound webhook.
      </Typography>
      <Button
        variant="outlined"
        size="small"
        disabled={!user || !!expandedError}
        onClick={() =>
          setTriggerForm((prev) =>
            prev
              ? null
              : {
                  eventType: "submission-received",
                  config: {},
                  courseId: "",
                  institution: activeInstitution || "",
                  unattended: false,
                }
          )
        }
      >
        {triggerForm ? "Cancel trigger" : "Trigger on event…"}
      </Button>

      {triggerForm && (
        <TriggerEditForm
          triggerForm={triggerForm}
          setTriggerForm={setTriggerForm}
          editingTriggerId={editingTriggerId}
          setEditingTriggerId={setEditingTriggerId}
          setTriggerError={setTriggerError}
          triggers={triggers}
          triggerBusy={triggerBusy}
          error={null}
          selectedDef={selectedDef}
          selectedWorkflowId={selectedWorkflowId}
          hubCourses={hubCourses}
          institutions={institutions}
          activeInstitution={activeInstitution}
          isWorkflowHeadlessSafeById={isWorkflowHeadlessSafeById}
          selectedHeadlessSafe={selectedHeadlessSafe}
          orgs={orgs}
          orgsError={orgsError}
          workflows={workflows}
          onSaveEdit={onSaveEdit}
          onCreate={onCreate}
        />
      )}

      {triggerError && <Typography component="p" variant="inherit" className={styles.error}>{triggerError}</Typography>}

      {webhookSetup && (
        <Box style={{ padding: "var(--space-3)", marginBottom: "var(--space-3)", borderRadius: "var(--radius-xs)", backgroundColor: webhookSetup.ok ? "var(--success-bg)" : "var(--field-bg)" }}>
          <Box style={{ display: "grid", justifyContent: "space-between", alignItems: "start", gap: "var(--space-3)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)" }}>
            <Typography component="p" variant="inherit" style={{ margin: 0, fontSize: "var(--font-size-md)", lineHeight: "var(--line-snug)" }}>
              {webhookSetup.ok && !webhookSetup.alreadyExisted && (
                <>Instant push webhook registered on <strong>{webhookSetup.org}</strong>. Pushes now fire this trigger immediately.</>
              )}
              {webhookSetup.ok && webhookSetup.alreadyExisted && (
                <>Instant push webhook already active on <strong>{webhookSetup.org}</strong>.</>
              )}
              {!webhookSetup.ok && (
                <>
                  Could not auto-register the instant webhook ({webhookSetup.error}). The trigger still works via the periodic poller. To enable instant firing, add a webhook under {webhookSetup.org} org settings with Payload URL <Box component="code" style={{ backgroundColor: "var(--field-bg)", padding: "var(--space-1) var(--space-2)", borderRadius: "var(--radius-xs)", wordBreak: "break-all" }}>{webhookSetup.url}</Box> (shown selectable), Content type application/json, Secret set to your GITHUB_WEBHOOK_SECRET value, and only the push event.
                </>
              )}
            </Typography>
            <Button type="submit"
              onClick={() => setWebhookSetup(null)}
              style={{
                background: "none",
                border: "none",
                color: "var(--text-secondary)",
                cursor: "pointer",
                padding: 0,
                fontSize: "var(--font-size-md)",
              }}
            >
              Dismiss
            </Button>
          </Box>
        </Box>
      )}

      {(triggers ?? []).some((t) => t.workflowId === selectedDef?.id) && (
        <Box style={{ marginTop: "var(--space-4)" }}>
          {(triggers ?? []).filter((t) => t.workflowId === selectedDef?.id).map((t) => {
            const courseName = t.courseId
              ? hubCourses?.find((c) => c.id === t.courseId)?.name ?? "course"
              : null;
            const attachment = [courseName, t.institution].filter(Boolean).join(", ");
            const webhookUrl =
              t.eventType === "webhook" && t.webhookToken
                ? `${webhookBaseUrl}/api/triggers/${t.webhookToken}`
                : null;
            const chip = lastRunChip(t.lastRunStatus, t.lastFiredAt);
            return (
              <Box key={t.id} style={{ display: "grid", gap: "var(--space-1)", padding: "var(--space-2) 0", borderTop: "1px solid var(--field-border)", fontSize: "var(--font-size-md)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
                <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                  <Box component="span" style={{ fontWeight: 600 }}>{t.workflowName}</Box>
                  {t.unattended && (
                    <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeAccent}`}>Unattended</Box>
                  )}
                  {chip.text && (
                    <Box component="span" className={`${styles.ghBadge} ${chip.class}`}>{chip.text}</Box>
                  )}
                  <Box component="span" style={{ color: "var(--text-secondary)" }}>
                    {describeTrigger(t)}
                    {t.enabled ? "" : " - disabled"}
                    {attachment ? ` - ${attachment}` : ""}
                    {t.lastFiredAt ? ` - last fired ${new Date(t.lastFiredAt).toLocaleString()}` : ""}
                  </Box>
                  <Box component="span" style={{ marginLeft: "auto", display: "grid", gap: "var(--space-2)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
                    <Button
                      type="button"
                      className={styles.linkButton}
                      onClick={() => {
                        setTriggerForm(triggerToForm(t));
                        setEditingTriggerId(t.id);
                      }}
                    >
                      Edit
                    </Button>
                    {webhookUrl && (
                      <Button type="button" className={styles.linkButton} onClick={() => void navigator.clipboard?.writeText(webhookUrl)}>
                        Copy URL
                      </Button>
                    )}
                    <Button type="button" className={styles.linkButton} onClick={() => void onToggle(t)}>
                      {t.enabled ? "Disable" : "Enable"}
                    </Button>
                    <Button
                      type="button"
                      className={styles.linkButton}
                      style={{ color: "var(--danger)" }}
                      onClick={() =>
                        triggerRemoveConfirm === t.id
                          ? void onDelete(t.id)
                          : setTriggerRemoveConfirm(t.id)
                      }
                    >
                      {triggerRemoveConfirm === t.id ? "Confirm" : "Remove"}
                    </Button>
                  </Box>
                </Box>
                {webhookUrl && (
                  <Box component="code" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)", wordBreak: "break-all", gridColumn: "1 / -1" }}>{webhookUrl}</Box>
                )}
                {t.lastRunDetail && (
                  <Box component="span" className={styles.fieldHint} style={{ margin: 0, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={t.lastRunDetail}>
                    {t.lastRunDetail}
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
