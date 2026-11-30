"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { TextField, MenuItem, FormControlLabel, Checkbox, Button, IconButton } from "@mui/material";
import {
  TECHNICAL_APTITUDES,
  TEST_FORMATS,
  TEST_MODES,
  TEST_QUESTION_KINDS,
  testTotalPoints,
  testQuestionCount,
  type TestSpec,
  type TestSectionSpec,
} from "@/lib/artifact-templates/types";
import ListFieldEditor from "./ListFieldEditor";

interface TestSpecEditorProps {
  spec: TestSpec;
  disabled: boolean;
  onChange: (next: TestSpec) => void;
}

export default function TestSpecEditor({ spec, disabled, onChange }: TestSpecEditorProps) {
  const set = <K extends keyof TestSpec>(key: K, value: TestSpec[K]) =>
    onChange({ ...spec, [key]: value });

  const setSection = (index: number, next: Partial<TestSectionSpec>) =>
    set(
      "sections",
      spec.sections.map((s, i) => (i === index ? { ...s, ...next } : s))
    );

  const aptitudeHint = TECHNICAL_APTITUDES.find((a) => a.value === spec.aptitude)?.hint ?? "";
  const formatHint = TEST_FORMATS.find((f) => f.value === spec.format)?.hint ?? "";
  const modeHint = TEST_MODES.find((m) => m.value === spec.mode)?.hint ?? "";

  return (
    <Box style={{ display: "grid", gap: "var(--space-4)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      <TextField
        label="Goal"
        size="small"
        fullWidth
        multiline
        minRows={2}
        disabled={disabled}
        value={spec.goal}
        onChange={(e) => set("goal", e.target.value)}
        helperText="What the test must measure."
      />

      <TextField
        label="Coverage"
        size="small"
        fullWidth
        multiline
        minRows={2}
        disabled={disabled}
        value={spec.coverage}
        onChange={(e) => set("coverage", e.target.value)}
        helperText="Which topics or weeks it draws from."
      />

      <TextField
        select
        label="Hands-on or written"
        size="small"
        fullWidth
        disabled={disabled}
        value={spec.mode}
        onChange={(e) => set("mode", e.target.value as TestSpec["mode"])}
        helperText={modeHint}
      >
        {TEST_MODES.map((m) => (
          <MenuItem key={m.value} value={m.value}>
            {m.label}
          </MenuItem>
        ))}
      </TextField>

      <Box style={{ display: "grid", gap: "var(--space-4)", gridAutoFlow: "column", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)", justifyContent: "start" }}>
        <TextField
          select
          label="Technical aptitude"
          size="small"
          fullWidth
          disabled={disabled}
          value={spec.aptitude}
          onChange={(e) => set("aptitude", e.target.value as TestSpec["aptitude"])}
          helperText={aptitudeHint}
        >
          {TECHNICAL_APTITUDES.map((a) => (
            <MenuItem key={a.value} value={a.value}>
              {a.label}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          label="Format"
          size="small"
          fullWidth
          disabled={disabled}
          value={spec.format}
          onChange={(e) => set("format", e.target.value as TestSpec["format"])}
          helperText={formatHint}
        >
          {TEST_FORMATS.map((f) => (
            <MenuItem key={f.value} value={f.value}>
              {f.label}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          label="Minutes"
          size="small"
          type="number"
          fullWidth
          disabled={disabled}
          value={spec.minutes}
          onChange={(e) => set("minutes", Math.max(0, Number(e.target.value) || 0))}
          helperText="Time allowed."
        />
      </Box>

      <Box>
        <Box
          style={{
            display: "grid",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: "var(--space-2)",
            gridAutoFlow: "column",
            gridAutoColumns: "minmax(0, max-content)",
          }}
        >
          <Typography component="h4" variant="subtitle1"
            style={{
              margin: 0,
              fontSize: "var(--font-size-2xs)",
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--text-secondary)",
            }}
          >
            Sections
          </Typography>
          <Box component="span" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)" }}>
            {testQuestionCount(spec)} question(s), {testTotalPoints(spec)} point(s) total
          </Box>
        </Box>

        {spec.sections.length === 0 && (
          <Box style={{ fontSize: "var(--font-size-md)", color: "var(--text-muted)", textAlign: "center", padding: "var(--space-4) 0", marginBottom: "var(--space-2)" }}>
            No sections yet - a test with no sections generates no questions.
          </Box>
        )}

        {spec.sections.map((section, i) => (
          <Box key={i} style={{ display: "grid", gap: "var(--space-2)", marginBottom: "var(--space-2)", alignItems: "center", gridAutoFlow: "column", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) auto", justifyContent: "start" }}>
            <TextField
              select
              label="Question kind"
              size="small"
              sx={{ minWidth: 0 }}
              disabled={disabled}
              value={section.kind}
              onChange={(e) => setSection(i, { kind: e.target.value as TestSectionSpec["kind"] })}
            >
              {TEST_QUESTION_KINDS.map((k) => (
                <MenuItem key={k.value} value={k.value}>
                  {k.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="How many"
              size="small"
              type="number"
              sx={{ minWidth: 0 }}
              disabled={disabled}
              value={section.count}
              // Counts must stay whole numbers: coerceTestSpec DROPS a section
              // whose count is not an integer, which would silently delete the
              // section on reload.
              onChange={(e) => setSection(i, { count: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
            />
            <TextField
              label="Points each"
              size="small"
              type="number"
              sx={{ minWidth: 0 }}
              disabled={disabled}
              value={section.pointsEach}
              onChange={(e) => setSection(i, { pointsEach: Math.max(0, Number(e.target.value) || 0) })}
            />
            <IconButton
              size="small"
              disabled={disabled}
              aria-label="Remove section"
              title="Remove section"
              onClick={() =>
                set(
                  "sections",
                  spec.sections.filter((_, index) => index !== i)
                )
              }
            >
              x
            </IconButton>
          </Box>
        ))}

        <Button
          size="small"
          variant="outlined"
          disabled={disabled}
          sx={{ textTransform: "none" }}
          onClick={() =>
            set("sections", [...spec.sections, { kind: "multiple_choice", count: 5, pointsEach: 2 }])
          }
        >
          Add section
        </Button>
      </Box>

      <ListFieldEditor
        label="Allowed resources"
        helperText='What students may use, e.g. "open book". One per line.'
        disabled={disabled}
        items={spec.allowedResources}
        onChange={(items) => set("allowedResources", items)}
      />

      <Box style={{ display: "grid", gap: "var(--space-6)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
        <FormControlLabel
          control={
            <Checkbox
              disabled={disabled}
              checked={spec.includeAnswerKey}
              onChange={(e) => set("includeAnswerKey", e.target.checked)}
            />
          }
          label="Include an answer key"
        />
        <FormControlLabel
          control={
            <Checkbox
              disabled={disabled}
              checked={spec.includeStudyGuide}
              onChange={(e) => set("includeStudyGuide", e.target.checked)}
            />
          }
          label="Include a study guide"
        />
      </Box>
    </Box>
  );
}
