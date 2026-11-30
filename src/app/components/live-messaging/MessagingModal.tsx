"use client";

// L5 of docs/live-lms-student-messaging-scope.md: the "Messaging (N) Selected
// Students" modal. A chip list of the selected students, a Subject field, a
// Variables row of insertable tokens, a body textarea, PREVIEW and Cancel.
// Preview renders each student's OWN substituted message via renderForStudents
// (L6). THERE IS NO SEND HERE: the send action, the confirm step and the job
// are W4. The draft (subject + body) is owned by the view shell
// (useMessagingDraft), not by this modal, so it survives closing the modal, an
// institution switch and a reload.

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import FormLabel from "@mui/material/FormLabel";
import Button from "@mui/material/Button";
import { useRef, useState } from "react";
import type { EnrollmentRow } from "@/lib/live-messaging/enrollment-aggregator";
import type { MessagingDraft } from "@/lib/live-messaging/messaging-draft";
import { insertAtSelection, rowToTokenValues, tokenText } from "@/lib/live-messaging/preview-model";
import { snapshotKey, type RenderedRecipient } from "@/lib/live-messaging/send-job";
import {
  TEMPLATE_TOKENS,
  isSendable,
  renderForStudents,
  type RenderedForStudent,
} from "@/lib/live-messaging/template-substitution";
import { ModalShell } from "../ui/ModalShell";
import SendPanel from "./SendPanel";
import { useLiveSend } from "./useLiveSend";
import styles from "./SuccessTracking.module.css";
import { AppInput, AppTextarea } from "@/app/components/ui/AppFormField";

// Constant, generic accessible name for ModalShell (never built from a name or
// a count).
const MODAL_LABEL = "Message selected students";

export interface MessagingModalProps {
  /** The ONE institution this modal sends to. */
  institution: string;
  students: readonly EnrollmentRow[];
  draft: MessagingDraft;
  onDraftChange: (patch: Partial<MessagingDraft>) => void;
  onClose: () => void;
}

interface PreviewEntry {
  row: EnrollmentRow;
  rendered: RenderedForStudent;
}

export default function MessagingModal({ institution, students, draft, onDraftChange, onClose }: MessagingModalProps) {
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [previews, setPreviews] = useState<PreviewEntry[] | null>(null);

  // What a send would carry: only the rows that were previewed, rendered per
  // student. Editing the draft clears the preview, which empties this and
  // closes the confirm gate (the snapshot below no longer matches).
  const recipients: RenderedRecipient[] = (previews ?? []).map(({ row, rendered }) => ({
    rowKey: row.key,
    courseId: row.courseId,
    userId: row.userId,
    rendered,
  }));
  const send = useLiveSend({
    institution,
    recipients,
    snapshot: snapshotKey(institution, draft.subject, draft.body, recipients.map((r) => r.rowKey)),
  });
  const busy = send.state.phase === "preparing" || send.state.phase === "starting" || send.state.phase === "sending";

  // Editing the draft invalidates a rendered preview, so it is cleared.
  const edit = (patch: Partial<MessagingDraft>) => {
    setPreviews(null);
    onDraftChange(patch);
  };

  const insertToken = (token: (typeof TEMPLATE_TOKENS)[number]) => {
    const el = bodyRef.current;
    const start = el ? el.selectionStart : draft.body.length;
    const end = el ? el.selectionEnd : draft.body.length;
    const next = insertAtSelection(draft.body, tokenText(token), start, end);
    edit({ body: next.text });
    // Restore the caret after React re-renders the controlled value.
    requestAnimationFrame(() => {
      bodyRef.current?.focus();
      bodyRef.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  const runPreview = () => {
    const rendered = renderForStudents(
      draft.subject,
      draft.body,
      students.map((row) => ({ key: row.key, values: rowToTokenValues(row) }))
    );
    const byKey = new Map(students.map((row) => [row.key, row]));
    setPreviews(
      rendered.flatMap((r) => {
        const row = byKey.get(r.key);
        return row ? [{ row, rendered: r }] : [];
      })
    );
  };

  return (
    <ModalShell label={MODAL_LABEL} onDismiss={busy ? () => undefined : onClose} contentStyle={{ maxWidth: "720px" }}>
      <Box className={styles.modalBody}>
        <Typography component="h2" variant="h5" className={styles.modalTitle}>
          {`Messaging (${students.length}) Selected Students`}
        </Typography>

        <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.chipList} aria-label="Selected students">
          {students.map((s) => (
            <ListItem disablePadding sx={{ display: "list-item" }} key={s.key} className={styles.chip}>
              {`${s.name} - ${s.course}`}
            </ListItem>
          ))}
        </List>

        <FormLabel className={styles.field}>
          <Box component="span" className={styles.fieldLabel}>Subject</Box>
          <AppInput
            type="text"
            className={styles.input}
            value={draft.subject}
            onChange={(e) => edit({ subject: e.target.value })}
          />
        </FormLabel>

        <Box className={styles.field}>
          <Box component="span" className={styles.fieldLabel}>Variables</Box>
          <Box className={styles.tokenRow}>
            {TEMPLATE_TOKENS.map((token) => (
              <Button key={token} type="button" className={styles.token} onClick={() => insertToken(token)}>
                {tokenText(token)}
              </Button>
            ))}
          </Box>
        </Box>

        <FormLabel className={styles.field}>
          <Box component="span" className={styles.fieldLabel}>Message</Box>
          <AppTextarea
            ref={bodyRef}
            className={styles.textarea}
            value={draft.body}
            onChange={(e) => edit({ body: e.target.value })}
          />
        </FormLabel>

        {previews ? (
          <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.previewList} aria-label="Message preview">
            {previews.map(({ row, rendered }) => (
              <ListItem disablePadding sx={{ display: "list-item" }} key={row.key} className={styles.previewItem}>
                <Box className={styles.previewTo}>{`To: ${row.name} (${row.course})`}</Box>
                <Box className={styles.previewSubject}>{rendered.subject.text}</Box>
                <Box component="pre" className={styles.previewText}>{rendered.body.text}</Box>
                {!isSendable(rendered.subject) || !isSendable(rendered.body) ? (
                  <Box className={styles.previewWarn}>
                    This message has a missing or unrecognised variable.
                  </Box>
                ) : null}
              </ListItem>
            ))}
          </List>
        ) : null}

        <SendPanel send={send} institution={institution} students={students} />

        <Box className={styles.modalActions}>
          <Button type="button" className={styles.button} onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="button"
            className={`${styles.button} ${styles.buttonPrimary}`}
            disabled={students.length === 0 || busy}
            onClick={runPreview}
          >
            Preview
          </Button>
          <Button
            type="button"
            className={`${styles.button} ${styles.buttonPrimary}`}
            disabled={recipients.length === 0 || busy || send.state.phase !== "idle"}
            onClick={() => void send.prepare()}
          >
            Send
          </Button>
        </Box>
        <Typography component="p" variant="inherit" className={styles.hintMuted}>
          {`Send checks the previewed messages first. Nothing goes out until you confirm. Messages go to ${institution} only.`}
        </Typography>
      </Box>
    </ModalShell>
  );
}
