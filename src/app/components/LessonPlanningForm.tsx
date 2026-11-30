"use client";

import Box from "@mui/material/Box";
import FormLabel from "@mui/material/FormLabel";
import Typography from "@mui/material/Typography";
import type { ReactNode, RefObject } from "react";
import TabHeader from "./TabHeader";
import styles from "../page.module.css";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { AppInput } from "@/app/components/ui/AppFormField";

type LessonPlanningFormProps = {
  /** The Build Courses subtab switcher (New Build / Pre Built), shown under the header. */
  innerTabs?: ReactNode;
  moduleObjectives: string;
  onModuleObjectivesChange: (value: string) => void;
  moduleTitle: string;
  onModuleTitleChange: (value: string) => void;
  // True when the Course Engine ("other") provider is active. Gates the
  // Module Title control (only that endpoint uses it) and tailors the Context
  // file hint (the file seeds the deck on Course Engine vs. adds context on Gemini).
  isCourseEngine: boolean;
  lessonContext: string;
  onLessonContextChange: (value: string) => void;
  contextFileRef: RefObject<HTMLInputElement | null>;
  homeworkText: string;
  onHomeworkTextChange: (value: string) => void;
  homeworkFileRef: RefObject<HTMLInputElement | null>;
  lessonError: string | null;
  isGeneratingLesson: boolean;
  onGenerate: (trigger: HTMLButtonElement) => void;
};

export default function LessonPlanningForm({
  innerTabs,
  moduleObjectives,
  onModuleObjectivesChange,
  moduleTitle,
  onModuleTitleChange,
  isCourseEngine,
  lessonContext,
  onLessonContextChange,
  contextFileRef,
  homeworkText,
  onHomeworkTextChange,
  homeworkFileRef,
  lessonError,
  isGeneratingLesson,
  onGenerate,
}: LessonPlanningFormProps) {
  return (
    <Box component="section" className={styles.card}>
      <TabHeader
        eyebrow="Build Courses"
        title="Plan a lesson"
        subtitle="Plan and generate lesson content with AI assistance."
      />
      {innerTabs}
      {isCourseEngine && (
        <Box className={styles.field}>
          <FormLabel htmlFor="moduleTitle">Module Title</FormLabel>
          <TextField
            id="moduleTitle"
            type="text"
            size="small"
            fullWidth
            placeholder="e.g. Introduction to Python"
            value={moduleTitle}
            onChange={(e) => onModuleTitleChange(e.target.value)}
          />
          <Typography component="p" variant="inherit" className={styles.fieldHint}>
            Titles the lecture deck and biases source retrieval (e.g. resolves
            &ldquo;for loop&rdquo; to the programming sense). Defaults to
            &ldquo;Module Lecture&rdquo; if left blank.
          </Typography>
        </Box>
      )}
      <Box className={styles.field}>
        <FormLabel htmlFor="moduleObjectives">Module Objectives</FormLabel>
        <TextField
          id="moduleObjectives"
          multiline
          minRows={12}
          fullWidth
          placeholder="Describe the learning objectives for this module…"
          value={moduleObjectives}
          onChange={(e) => onModuleObjectivesChange(e.target.value)}
        />
      </Box>
      <Box className={styles.field}>
        <FormLabel htmlFor="lessonContext">Context</FormLabel>
        <TextField
          id="lessonContext"
          multiline
          minRows={8}
          fullWidth
          placeholder="Add any background context, notes, or relevant information…"
          value={lessonContext}
          onChange={(e) => onLessonContextChange(e.target.value)}
        />
        <Box className={styles.fileField}>
          <AppInput id="lessonContextFile" type="file" multiple ref={contextFileRef} aria-label="Attach lesson context files" aria-describedby="lessonContextFileHint" />
          <Typography component="p" variant="inherit" id="lessonContextFileHint">
            {isCourseEngine
              ? "Optionally attach an existing deck or document to base this lecture on (the first file is used as the source; .pptx, .docx, .pdf… up to ~4.5 MB)."
              : "Optionally attach any files for additional context."}
          </Typography>
        </Box>
      </Box>
      <Box className={styles.field}>
        <FormLabel htmlFor="homeworkAssignment">Homework Assignment (optional)</FormLabel>
        <TextField
          id="homeworkAssignment"
          multiline
          minRows={8}
          fullWidth
          placeholder="Paste the homework assignment students will complete after this lecture…"
          value={homeworkText}
          onChange={(e) => onHomeworkTextChange(e.target.value)}
        />
        <Box className={styles.fileField}>
          <AppInput id="homeworkFile" type="file" ref={homeworkFileRef} aria-label="Attach homework assignment" aria-describedby="homeworkFileHint" />
          <Typography component="p" variant="inherit" id="homeworkFileHint">Optionally attach the assignment file (.pdf, .docx, .pptx, .txt…).</Typography>
        </Box>
        <Typography component="p" variant="inherit" className={styles.fieldHint}>
          The slides will teach everything students need to complete this
          assignment, without restating its questions or giving away the
          answers.
        </Typography>
      </Box>
      {lessonError && <Typography component="p" variant="inherit" className={styles.error}>{lessonError}</Typography>}
      <Button
        variant="contained"
        size="small"
        onClick={(event) => onGenerate(event.currentTarget)}
        loading={isGeneratingLesson}
        loadingPosition="start"
        disabled={isGeneratingLesson}
      >
        {isGeneratingLesson ? "Generating…" : "Generate"}
      </Button>
    </Box>
  );
}
