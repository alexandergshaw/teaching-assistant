"use client";

import Typography from "@mui/material/Typography";
import type React from "react";
import { Box, Button, IconButton, TextField, MenuItem, Checkbox, FormControlLabel, Radio } from "@mui/material";
import type { QuizQuestionType } from "@/lib/canvas-modules";
import styles from "../../page.module.css";
import { QUIZ_TYPES, QUIZ_TYPE_LABELS } from "./constants";
import type { EditableQuestion } from "./types";
import { defaultQuizAnswers, newDraftQuestion } from "./utils";

export function DraftQuizQuestions({
  questions,
  setQuestions,
}: {
  questions: EditableQuestion[];
  setQuestions: React.Dispatch<React.SetStateAction<EditableQuestion[]>>;
}) {
  const patch = (key: string, p: Partial<EditableQuestion>) =>
    setQuestions((qs) => qs.map((q) => (q.key === key ? { ...q, ...p } : q)));

  const changeType = (key: string, type: QuizQuestionType) =>
    setQuestions((qs) =>
      qs.map((q) => {
        if (q.key !== key) return q;
        const keep = (type === "multiple_choice_question" || type === "short_answer_question") && q.answers.length > 0;
        return { ...q, type, answers: keep ? q.answers : defaultQuizAnswers(type) };
      })
    );

  const setAnswer = (key: string, idx: number, p: Partial<{ text: string; correct: boolean }>, single: boolean) =>
    setQuestions((qs) =>
      qs.map((q) => {
        if (q.key !== key) return q;
        const answers = q.answers.map((a, i) => {
          if (i === idx) return { ...a, ...p };
          if (single && p.correct === true) return { ...a, correct: false };
          return a;
        });
        return { ...q, answers };
      })
    );

  const addAnswer = (key: string) =>
    setQuestions((qs) => qs.map((q) => (q.key === key ? { ...q, answers: [...q.answers, { text: "", correct: false }] } : q)));
  const removeAnswer = (key: string, idx: number) =>
    setQuestions((qs) => qs.map((q) => (q.key === key ? { ...q, answers: q.answers.filter((_, i) => i !== idx) } : q)));

  const addQuestion = () => setQuestions((qs) => [...qs, newDraftQuestion()]);
  const removeQuestion = (key: string) => setQuestions((qs) => qs.filter((q) => q.key !== key));

  return (
    <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      {questions.length === 0 && <Typography component="p" variant="inherit" className={styles.fieldHint}>No questions yet. Add one below.</Typography>}
      {questions.map((q, qi) => {
        const single = q.type === "multiple_choice_question" || q.type === "true_false_question";
        const showAnswers = q.type !== "essay_question";
        const editableAnswers = q.type === "multiple_choice_question" || q.type === "short_answer_question";
        return (
          <Box key={q.key} style={{ border: "1px solid var(--card-border)", borderRadius: "var(--radius-sm)", padding: "var(--space-3)", display: "grid", gap: "var(--space-2)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
            <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
              <Box component="span" className={styles.ccCount}>Q{qi + 1}</Box>
              <TextField
                select
                size="small"
                sx={{ minWidth: 160 }}
                value={q.type}
                onChange={(e) => changeType(q.key, e.target.value as QuizQuestionType)}
                aria-label="Question type"
                slotProps={{ htmlInput: { "aria-label": "Question type" } }}
              >
                {QUIZ_TYPES.map((t) => (
                  <MenuItem key={t} value={t}>
                    {QUIZ_TYPE_LABELS[t]}
                  </MenuItem>
                ))}
              </TextField>
              <Box component="span" className={styles.bulkField}>
                <TextField
                  type="number"
                  size="small"
                  sx={{ width: 64 }}
                  value={q.points}
                  onChange={(e) => patch(q.key, { points: Number(e.target.value) })}
                  aria-label="Points"
                  slotProps={{ htmlInput: { "aria-label": "Points" } }}
                />
                <Box component="span" className={styles.ccCount}>pts</Box>
              </Box>
              <Box component="span" style={{ minWidth: 0 }} />
              <Button variant="outlined" size="small" color="error" onClick={() => removeQuestion(q.key)}>
                Delete
              </Button>
            </Box>
            <TextField
              fullWidth
              size="small"
              placeholder="Question title (optional)"
              value={q.name}
              onChange={(e) => patch(q.key, { name: e.target.value })}
            />
            <TextField
              fullWidth
              multiline
              minRows={4}
              placeholder="Question text"
              value={q.text}
              onChange={(e) => patch(q.key, { text: e.target.value })}
              slotProps={{
                input: {
                  spellCheck: true,
                },
              }}
            />
            {showAnswers && (
              <Box style={{ display: "grid", gap: "var(--space-1)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start", containerType: "inline-size" }}>
                <Box component="span" className={styles.ccCount}>{q.type === "short_answer_question" ? "Accepted answers" : "Answers"}</Box>
                {q.answers.map((a, ai) => (
                  <Box key={ai} sx={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridTemplateColumns: "minmax(0, 1fr)", justifyItems: "start", "& > .MuiTextField-root": { width: "100%" }, "@container (min-width: 312px)": { gridTemplateColumns: `${q.type !== "short_answer_question" ? "auto " : ""}minmax(0, 1fr)${editableAnswers && q.answers.length > 1 ? " auto" : ""}`, justifyItems: "stretch" } }}>
                    {q.type !== "short_answer_question" && (
                      single ? (
                        <Radio
                          size="small"
                          name={`${q.key}-correct`}
                          checked={a.correct}
                          onChange={(e) => setAnswer(q.key, ai, { correct: e.target.checked }, single)}
                          value={ai}
                          title="Mark correct"
                          aria-label="Correct answer"
                        />
                      ) : (
                        <FormControlLabel
                          control={
                            <Checkbox
                              size="small"
                              checked={a.correct}
                              onChange={(e) => setAnswer(q.key, ai, { correct: e.target.checked }, single)}
                              name={`${q.key}-correct`}
                            />
                          }
                          label=""
                          title="Mark correct"
                          aria-label="Correct answer"
                          sx={{ m: 0 }}
                        />
                      )
                    )}
                    <TextField
                      size="small"
                      sx={{ minWidth: 160 }}
                      value={a.text}
                      disabled={q.type === "true_false_question"}
                      placeholder={q.type === "short_answer_question" ? "An accepted answer" : "Answer choice"}
                      onChange={(e) => setAnswer(q.key, ai, { text: e.target.value }, single)}
                    />
                    {editableAnswers && q.answers.length > 1 && (
                      <IconButton
                        size="small"
                        title="Remove answer"
                        aria-label="Remove answer"
                        onClick={() => removeAnswer(q.key, ai)}
                      >
                        &times;
                      </IconButton>
                    )}
                  </Box>
                ))}
                {editableAnswers && (
                  <Button variant="outlined" size="small" sx={{ justifySelf: "start" }} onClick={() => addAnswer(q.key)}>
                    Add answer
                  </Button>
                )}
              </Box>
            )}
            {q.type === "essay_question" && (
              <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>
                Students write a free-form response; there is no answer key.
              </Typography>
            )}
          </Box>
        );
      })}
      <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
        <Button variant="contained" size="small" onClick={addQuestion}>
          Add question
        </Button>
        <Box component="span" className={styles.fieldHint} style={{ margin: 0 }}>
          Question text is plain text.
        </Box>
      </Box>
    </Box>
  );
}

