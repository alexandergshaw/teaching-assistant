"use client";

// The send half of the messaging modal (LIVE-LMS-STUDENT-MESSAGING W4): the
// MANDATORY count-labelled confirm, the progress line, and the per-student
// outcome list. It renders state owned by useLiveSend; it starts nothing by
// itself. The only control that starts an outward send is the confirm button,
// and it is rendered only in the "confirm" phase.

import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import FormLabel from "@mui/material/FormLabel";
import type { EnrollmentRow } from "@/lib/live-messaging/enrollment-aggregator";
import { OUTCOME_LABELS, PAUSED_COPY, describeDuplicate } from "@/lib/live-messaging/send-copy";
import { confirmLabel, sendKey } from "@/lib/live-messaging/send-job";
import type { useLiveSend } from "./useLiveSend";
import styles from "./SuccessTracking.module.css";
import { AppCheckbox } from "@/app/components/ui/AppFormField";
import { LoadingStatus } from "@/app/components/ui/AppLoading";

type LiveSend = ReturnType<typeof useLiveSend>;

export interface SendPanelProps {
  send: LiveSend;
  institution: string;
  students: readonly EnrollmentRow[];
}

export default function SendPanel({ send, institution, students }: SendPanelProps) {
  const { state } = send;
  const byKey = new Map(students.map((s) => [sendKey(s.courseId, s.userId), s]));
  const label = (key: string) => {
    const row = byKey.get(key);
    return row ? `${row.name} - ${row.course}` : "Student";
  };

  if (state.phase === "idle") return null;

  if (state.phase === "preparing") {
    return (
      <LoadingStatus component="p" className={styles.hintMuted}>
        Checking the messages…
      </LoadingStatus>
    );
  }

  if (state.phase === "error") {
    return (
      <Box className={styles.errorBanner} role="alert">
        {state.error ?? "Something went wrong. Nothing was sent."}
        <Box className={styles.modalActions}>
          <Button type="button" className={styles.button} onClick={send.reset}>
            Dismiss
          </Button>
        </Box>
      </Box>
    );
  }

  if (state.phase === "confirm" && state.prepared) {
    const { plan, excluded } = state.prepared;
    return (
      <Box className={styles.noticeBanner} role="group" aria-label="Confirm send">
        <Typography component="p" variant="inherit" className={styles.hint}>
          {`${plan.targets.length - excluded.length} messages are ready for ${state.prepared.institution}.`}
          {plan.unsendable > 0 ? ` ${plan.unsendable} skipped for a missing variable.` : ""}
          {plan.duplicateRows > 0 ? ` ${plan.duplicateRows} duplicate rows merged.` : ""}
        </Typography>
        {excluded.length > 0 ? (
          <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.previewList} aria-label="Already on record">
            {excluded.map((e) => (
              <ListItem disablePadding sx={{ display: "list-item" }} key={e.key} className={styles.previewItem}>
                <FormLabel className={styles.field}>
                  <Box component="span" className={styles.previewTo}>{label(e.key)}</Box>
                  <Box component="span" className={styles.hintMuted}>{describeDuplicate(e.dupStatus)}</Box>
                  <Box component="span">
                    <AppCheckbox
                      type="checkbox"
                      checked={state.overrides.has(e.key)}
                      onChange={() => send.toggleOverride(e.key)}
                    />{" "}
                    Send anyway
                  </Box>
                </FormLabel>
              </ListItem>
            ))}
          </List>
        ) : null}
        {!send.gateOpen ? (
          <Typography component="p" variant="inherit" className={styles.previewWarn} role="status">
            The messages changed after they were checked. Press Send again.
          </Typography>
        ) : null}
        <Box className={styles.modalActions}>
          <Button type="button" className={styles.button} onClick={send.reset}>
            Go back
          </Button>
          <Button
            type="button"
            className={`${styles.button} ${styles.buttonPrimary}`}
            disabled={!send.gateOpen}
            onClick={() => void send.confirmAndSend()}
          >
            {confirmLabel(send.confirmCount, state.prepared.institution)}
          </Button>
        </Box>
      </Box>
    );
  }

  if (state.phase === "retry-confirm") {
    return (
      <Box className={styles.noticeBanner} role="group" aria-label="Confirm retry">
        <Typography component="p" variant="inherit" className={styles.hint}>Canvas refused these messages. Retrying sends them again.</Typography>
        <Box className={styles.modalActions}>
          <Button type="button" className={styles.button} onClick={send.cancelRetry}>
            Go back
          </Button>
          <Button
            type="button"
            className={`${styles.button} ${styles.buttonPrimary}`}
            onClick={() => void send.confirmRetry()}
          >
            {`${confirmLabel(send.refusedCount, institution)} (retry)`}
          </Button>
        </Box>
      </Box>
    );
  }

  // starting, sending, done
  const finished = state.phase === "done";
  const processed = send.counts.accepted + send.counts.refused + send.counts.unknown;
  return (
    <Box className={styles.noticeBanner} role="group" aria-label="Send progress">
      <Typography component="p" variant="inherit" className={styles.hint} role="status" aria-live="polite">
        {finished
          ? `Finished. ${send.counts.accepted} accepted, ${send.counts.refused} refused, ${send.counts.unknown} unconfirmed, ${send.counts.notAttempted} not attempted.`
          : `Working: ${processed} of ${state.total} processed.`}
      </Typography>
      {state.halted && finished ? <Typography component="p" variant="inherit" className={styles.previewWarn}>{PAUSED_COPY}</Typography> : null}
      {!finished ? (
        <Box className={styles.modalActions}>
          <Button type="button" className={styles.button} onClick={send.stop} disabled={state.phase === "starting"}>
            Stop
          </Button>
        </Box>
      ) : null}
      {Object.keys(state.results).length > 0 ? (
        <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.previewList} aria-label="Send results">
          {Object.values(state.results).map((r) => (
            <ListItem disablePadding sx={{ display: "list-item" }} key={r.key} className={styles.previewItem}>
              <Box component="span" className={styles.previewTo}>{label(r.key)}</Box>
              <Box className={styles.previewSubject}>{OUTCOME_LABELS[r.outcome]}</Box>
            </ListItem>
          ))}
        </List>
      ) : null}
      {finished ? (
        <Box className={styles.modalActions}>
          {send.refusedCount > 0 ? (
            <Button type="button" className={styles.button} onClick={send.askRetry}>
              {`Retry ${send.refusedCount} refused`}
            </Button>
          ) : null}
          <Button type="button" className={styles.button} onClick={send.reset}>
            Done
          </Button>
        </Box>
      ) : null}
    </Box>
  );
}
