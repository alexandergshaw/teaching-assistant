"use client";

// The "Ask AI" window opened from a course row: a question box answered
// against the facts the app already holds for that course.

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useState, type RefObject } from "react";
import { Button, TextField } from "@mui/material";
import { askAboutCourseAction } from "@/app/actions";
import { getStoredProvider } from "@/lib/llm-provider";
import { renderCourseFacts } from "@/lib/course-facts";
import type { Course } from "@/lib/supabase/courses";
import styles from "../../page.module.css";
import tableStyles from "./CoursesTable.module.css";
import { ModalShell } from "../ui/ModalShell";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

const SUGGESTIONS = [
  "What is this course missing before the term starts?",
  "Suggest three assessments that fit this schedule.",
  "Where is this schedule too heavy or too light?",
  "Draft a welcome announcement for this course.",
  // This chip's text is a literal member of the closed list of
  // schedule-arithmetic questions askAboutCourseAction answers from a
  // computed value with no model call (see week-numbering.ts's
  // ASK_AI_CLOSED_LIST_QUESTIONS) - kept here so that mechanism is always
  // reachable from the UI, not just from a test. Pinned by a source-text
  // structure test in llm-content.test.ts; if this string and the closed
  // list ever drift apart, that test fails.
  "What week are we in?",
];

export default function AskAiModal({
  course,
  onClose,
  restoreFocusRef,
  fallbackFocusRefs,
}: {
  course: Course;
  onClose: () => void;
  /** The opener to return focus to on close, forwarded to ModalShell. */
  restoreFocusRef?: RefObject<HTMLElement | null>;
  /** Ordered fallbacks tried after `restoreFocusRef`. */
  fallbackFocusRefs?: readonly RefObject<HTMLElement | null>[];
}) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    setAnswer("");
    const result = await askAboutCourseAction(
      renderCourseFacts(course, { includeStudentData: true }),
      trimmed,
      { startDate: course.startDate, endDate: course.endDate, weeks: course.weeks },
      getStoredProvider()
    );
    setBusy(false);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setAnswer(result.answer);
  };

  return (
    <ModalShell
      label={`Ask AI about ${course.name}`}
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      fallbackFocusRefs={fallbackFocusRefs}
    >
        <Box className={styles.previewHeader}>
          <Box>
            <Typography component="h3" variant="h6">Ask AI</Typography>
            <Typography component="p" variant="inherit" className={styles.previewMeta}>{course.name}</Typography>
          </Box>
          <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
            Close
          </Button>
        </Box>

        <Box style={{ padding: "0 var(--space-4)" }}>
          <TextField
            size="small"
            fullWidth
            multiline
            minRows={2}
            label="Question"
            placeholder="Ask anything about this course"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={busy}
          />
          <Typography component="p" variant="inherit" className={`${styles.previewMeta} ${tableStyles.mt2}`}>
            This course&apos;s recorded facts - its schedule, dates, textbook, and description,
            plus its roster, weekly checklist, and grades-due date, each only when set - are
            included and used where the question calls for them. General teaching questions draw
            on that same information plus standard practice.
          </Typography>
          <Box className={`${tableStyles.rowSm} ${tableStyles.mt2}`}>
            {SUGGESTIONS.map((s) => (
              <Button
                key={s}
                type="button"
                className={styles.linkButton}
                disabled={busy}
                onClick={() => {
                  setQuestion(s);
                  void ask(s);
                }}
              >
                {s}
              </Button>
            ))}
          </Box>
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-3)", marginTop: "var(--space-3)" }}>
            <Button
              size="small"
              variant="contained"
              disabled={busy || question.trim() === ""}
              onClick={() => void ask(question)}
              sx={{ textTransform: "none" }}
            >
              Ask
            </Button>
            {busy && (
              <>
                <LoadingSpinner size={18} />
                <Box component="span" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>Asking…</Box>
              </>
            )}
          </Box>
          {error && (
            <Typography component="p" variant="inherit" className={`${styles.previewMeta} ${tableStyles.dangerLink} ${tableStyles.mt2}`}>
              {error}
            </Typography>
          )}
        </Box>

        <Box className={styles.previewContent} style={{ overflow: "auto" }}>
          {answer && (
            <Box component="pre" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: "var(--font-size-md)" }}>
              {answer}
            </Box>
          )}
        </Box>
    </ModalShell>
  );
}
