"use client";

// The add/edit course form - ported as-is from CoursesTab (panel, not
// redesigned). Opens above the table from the "New course" button, or from
// a row's "Edit" action.
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { useRef, useState } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Autocomplete from "@mui/material/Autocomplete";
import {
  createCourseHubAction,
  createFinalizedSyllabusAction,
  extractTextbookInfoAction,
  listCourseRosterAction,
} from "@/app/actions";
import { updateCourseHubAction } from "@/app/actions";
import type { Course } from "@/lib/supabase/courses";
import type { FinalizedSyllabusMeta } from "@/lib/supabase/course-syllabi";
import { EMPTY_FORM, type CourseForm, formFromCourse, inputFromCourseForm, readFileBase64 } from "@/lib/courses-tab-helpers";
import { checkFileWireBudget } from "@/lib/upload-budget";
import { getStoredProvider } from "@/lib/llm-provider";
import { COURSE_LMS_OPTIONS } from "@/lib/course-lms-options";
import { COURSE_KINDS } from "@/lib/course-kind";
import { WEEKDAYS, WEEKDAY_LABELS, parseAssignmentDueRule } from "@/lib/assignment-due-rule";
import { EMAIL_CLIENT_OPTIONS } from "@/lib/courses-table-labels";
import GithubRepoPicker from "../GithubRepoPicker";
import styles from "../../page.module.css";
import tableStyles from "./CoursesTable.module.css";

export interface AddCourseFormProps {
  editing: Course | null;
  institutions: string[];
  orgs: string[];
  syllabi: FinalizedSyllabusMeta[];
  onSaved: (course: Course) => void;
  onCancel: () => void;
  onReloadSyllabi: () => Promise<void>;
}

export default function AddCourseForm({ editing, institutions, orgs, syllabi, onSaved, onCancel, onReloadSyllabi }: AddCourseFormProps) {
  const [form, setForm] = useState<CourseForm>(() => (editing ? formFromCourse(editing) : { ...EMPTY_FORM }));
  const [formNote, setFormNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingSyllabus, setUploadingSyllabus] = useState(false);
  const [extractingTextbook, setExtractingTextbook] = useState(false);
  const [fetchingRoster, setFetchingRoster] = useState(false);
  const syllabusUploadRef = useRef<HTMLInputElement>(null);
  const textbookPhotoRef = useRef<HTMLInputElement>(null);
  const dueRule = parseAssignmentDueRule(form.assignmentDueRule);
  const dueDay = dueRule?.day ?? form.assignmentDueRule.split("|")[0];
  const dueTime = dueRule?.time ?? "";

  const update = (patch: Partial<CourseForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateRepo = (i: number, patch: Partial<{ repo: string; branch: string }>) =>
    setForm((f) => ({ ...f, repos: f.repos.map((r, idx) => (idx === i ? { ...r, ...patch } : r)) }));
  const addRepo = () => setForm((f) => ({ ...f, repos: [...f.repos, { repo: "", branch: "" }] }));
  const removeRepo = (i: number) => setForm((f) => ({ ...f, repos: f.repos.filter((_, idx) => idx !== i) }));

  const updateIntegration = (i: number, patch: Partial<{ name: string; url: string }>) =>
    setForm((f) => ({ ...f, integrations: f.integrations.map((x, idx) => (idx === i ? { ...x, ...patch } : x)) }));
  const addIntegration = () => setForm((f) => ({ ...f, integrations: [...f.integrations, { name: "", url: "" }] }));
  const removeIntegration = (i: number) => setForm((f) => ({ ...f, integrations: f.integrations.filter((_, idx) => idx !== i) }));

  const handleSave = async () => {
    const result = inputFromCourseForm(form, editing);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = form.id ? await updateCourseHubAction(form.id, result.input) : await createCourseHubAction(result.input);
      if ("error" in saved) setError(saved.error);
      else onSaved(saved.course);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the course.");
    } finally {
      setSaving(false);
    }
  };

  const handleUploadSyllabus = async (file: File) => {
    if (!/\.docx$/i.test(file.name)) {
      setError("The syllabus must be a Word .docx file.");
      return;
    }
    const sizeCheck = checkFileWireBudget(file.size, "That syllabus");
    if (!sizeCheck.ok) {
      setError(sizeCheck.error ?? "That syllabus is too large to upload.");
      return;
    }
    setUploadingSyllabus(true);
    setError(null);
    setFormNote(null);
    try {
      const base64 = await readFileBase64(file);
      const name = form.name.trim() ? `${form.name.trim()} syllabus` : file.name.replace(/\.docx$/i, "");
      const r = await createFinalizedSyllabusAction(name, file.name, base64, form.courseCode.trim() || undefined);
      if ("error" in r) {
        setError(r.error);
        return;
      }
      await onReloadSyllabi();
      update({ syllabusId: r.syllabus.id });
      setFormNote(`Uploaded and linked "${r.syllabus.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload the syllabus.");
    } finally {
      setUploadingSyllabus(false);
    }
  };

  const handleTextbookPhotos = async (files: File[]) => {
    if (files.length === 0) return;
    setError(null);
    setFormNote(null);

    // Client-side, before any bytes are read: matches the file input's own
    // accept="image/*" below, so a non-image that slips past the browser's
    // filter (e.g. a drag-and-drop) gets a specific reason instead of a
    // wasted round trip.
    if (files.some((f) => !f.type.startsWith("image/"))) {
      setError("Only image files can be used here.");
      return;
    }

    // Client-side, before any bytes are read: every file in this batch
    // travels in ONE request body (extractTextbookInfoAction takes the
    // whole set at once), so the budget check is against their combined
    // size. Above the platform's request-body cap the request never
    // reaches the server - its promise rejects rather than resolving to
    // {error} - which is what surfaced as a raw framework string.
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    const sizeCheck = checkFileWireBudget(totalBytes, "Those photos");
    if (!sizeCheck.ok) {
      setError(sizeCheck.error ?? "Those photos are too large to upload together.");
      return;
    }

    setExtractingTextbook(true);
    try {
      const images = await Promise.all(files.map(async (f) => ({ base64: await readFileBase64(f), mimeType: f.type || "image/png" })));
      const r = await extractTextbookInfoAction(images, getStoredProvider());
      if ("error" in r) {
        setError(r.error);
        return;
      }
      if (!r.text.trim()) {
        setFormNote("No textbook details were found in that image.");
        return;
      }
      update({ textbook: form.textbook.trim() ? `${form.textbook.trim()}\n\n${r.text}` : r.text });
      setFormNote("Added textbook details from the photo.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the textbook image.");
    } finally {
      setExtractingTextbook(false);
    }
  };

  const handleFetchRoster = async () => {
    const match = form.canvasUrl.match(/\/courses\/(\d+)/);
    const inst = form.institution.trim();
    if (!match || !inst) {
      setError("Set the Canvas course URL and institution first.");
      return;
    }
    setFetchingRoster(true);
    setError(null);
    setFormNote(null);
    const r = await listCourseRosterAction(inst, match[1]);
    setFetchingRoster(false);
    if ("error" in r) {
      setError(r.error);
      return;
    }
    const lines = r.students.map((s) => s.sortableName || s.name).map((s) => s.trim()).filter(Boolean);
    update({ roster: lines.join("\n") });
    setFormNote(`Fetched ${lines.length} student${lines.length === 1 ? "" : "s"} from Canvas.`);
  };

  return (
    <Box className={styles.adaptPanel}>
      <Box className={styles.adaptPanelHeader}>
        <Typography component="p" variant="inherit" className={styles.adaptPanelTitle}>{form.id ? "Edit course" : "New course"}</Typography>
        <Typography component="p" variant="inherit" className={styles.adaptPanelSubtitle}>Link the resources that belong to this course. Only the name is required.</Typography>
      </Box>

      <TextField
        label="Course name"
        size="small"
        fullWidth
        required
        placeholder="e.g. Database Management"
        value={form.name}
        onChange={(e) => update({ name: e.target.value })}
      />

      <Box className={styles.adaptFieldGrid3}>
        <TextField label="Course code" size="small" fullWidth placeholder="e.g. BIT270" value={form.courseCode} onChange={(e) => update({ courseCode: e.target.value })} />
        <TextField label="Term" size="small" fullWidth placeholder="e.g. Fall 2026" value={form.term} onChange={(e) => update({ term: e.target.value })} />
      </Box>

      <Box className={styles.field}>
        <Typography component="p" variant="inherit" className={styles.syllabusSectionHeading}>Dates and schedule</Typography>
        <Box className={styles.adaptFieldGrid3}>
          <TextField label="Start date" size="small" fullWidth type="date" value={form.startDate}
            onChange={(e) => update({ startDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField label="End date" size="small" fullWidth type="date" value={form.endDate}
            onChange={(e) => update({ endDate: e.target.value })}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: form.startDate || undefined } }} />
          <TextField label="Grades due date" size="small" fullWidth type="date" value={form.gradesDueDate}
            onChange={(e) => update(e.target.value ? { gradesDueDate: e.target.value } : { gradesDueDate: "", gradesDueTime: "" })}
            slotProps={{ inputLabel: { shrink: true } }} />
          <TextField label="Grades due time" size="small" fullWidth type="time" value={form.gradesDueTime}
            disabled={!form.gradesDueDate} onChange={(e) => update({ gradesDueTime: e.target.value })}
            slotProps={{ inputLabel: { shrink: true } }} />
          <TextField select label="Weekly assignment due day" size="small" fullWidth value={dueDay}
            onChange={(e) => update({ assignmentDueRule: e.target.value ? `${e.target.value}|${dueTime || "23:59"}` : "" })}>
            <MenuItem value="">Not set</MenuItem>
            {WEEKDAYS.map((day) => <MenuItem key={day} value={day}>{WEEKDAY_LABELS[day]}</MenuItem>)}
          </TextField>
          <TextField label="Weekly assignment due time" size="small" fullWidth type="time" value={dueTime} disabled={!dueDay}
            onChange={(e) => update({ assignmentDueRule: `${dueDay}|${e.target.value}` })}
            slotProps={{ inputLabel: { shrink: true } }} />
          <TextField label="Day/Time" size="small" fullWidth placeholder="MW 10:00-11:15" value={form.dayTime} onChange={(e) => update({ dayTime: e.target.value })} />
          <TextField label="Class length (minutes)" size="small" fullWidth type="number" value={form.classLengthMinutes}
            onChange={(e) => update({ classLengthMinutes: e.target.value })} slotProps={{ htmlInput: { min: 1, step: 1 } }} />
          <TextField label="Weeks" size="small" fullWidth type="number" value={form.weeks} onChange={(e) => update({ weeks: e.target.value })} />
          <TextField label="Tests" size="small" fullWidth type="number" value={form.tests} onChange={(e) => update({ tests: e.target.value })} />
        </Box>
        <TextField label="Breaks and holidays" size="small" fullWidth multiline minRows={2}
          placeholder="e.g. March 16-20 - Spring break" value={form.breaks} onChange={(e) => update({ breaks: e.target.value })} />
      </Box>

      <TextField
        label="Description"
        size="small"
        fullWidth
        multiline
        minRows={2}
        placeholder="Course overview, learning objectives, etc."
        value={form.description}
        onChange={(e) => update({ description: e.target.value })}
      />

      <Box className={styles.field}>
        <Typography component="p" variant="inherit" className={styles.syllabusSectionHeading}>Instructor details</Typography>
        <Box className={styles.adaptFieldGrid3}>
          <TextField label="Instructor email" size="small" fullWidth type="email" value={form.email} onChange={(e) => update({ email: e.target.value })} />
          <TextField select label="Email client" size="small" fullWidth value={form.emailClient} onChange={(e) => update({ emailClient: e.target.value })}>
            {EMAIL_CLIENT_OPTIONS.map((option) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
          </TextField>
          <TextField label="Instructor title" size="small" fullWidth value={form.instructorTitle} onChange={(e) => update({ instructorTitle: e.target.value })} />
          <TextField label="Instructor credentials" size="small" fullWidth value={form.instructorCredentials} onChange={(e) => update({ instructorCredentials: e.target.value })} />
          <TextField label="Instructor department" size="small" fullWidth value={form.instructorDepartment} onChange={(e) => update({ instructorDepartment: e.target.value })} />
        </Box>
        <TextField label="Instructor bio" size="small" fullWidth multiline minRows={2} value={form.instructorBio}
          onChange={(e) => update({ instructorBio: e.target.value })} />
      </Box>

      <Box className={styles.adaptFieldGrid3}>
        <TextField select label="LMS" size="small" fullWidth value={form.lms} onChange={(e) => update({ lms: e.target.value })}>
          <MenuItem value="">Not set</MenuItem>
          {COURSE_LMS_OPTIONS.map((opt) => (
            <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
          ))}
        </TextField>
        <TextField select label="Modality" size="small" fullWidth value={form.modality} onChange={(e) => update({ modality: e.target.value })}>
          <MenuItem value="">Not set</MenuItem>
          <MenuItem value="async">Asynchronous</MenuItem>
          <MenuItem value="sync">Synchronous</MenuItem>
        </TextField>
        <TextField
          select
          label="Course type"
          size="small"
          fullWidth
          value={form.courseKind}
          onChange={(e) => update({ courseKind: e.target.value })}
          helperText="Course Build derives a kind from the run's own source when this is not set."
        >
          <MenuItem value="">Not set - derived from source</MenuItem>
          {COURSE_KINDS.map((k) => (
            <MenuItem key={k.value} value={k.value}>{k.label}</MenuItem>
          ))}
        </TextField>
      </Box>

      <Box className={styles.adaptFieldGrid3}>
        <Autocomplete
          freeSolo
          options={institutions}
          value={form.institution}
          onInputChange={(_, v) => update({ institution: v })}
          size="small"
          fullWidth
          renderInput={(params) => <TextField {...params} label="Institution" placeholder="e.g. MCC" />}
        />
      </Box>

      <TextField
        label="Canvas course URL"
        size="small"
        fullWidth
        placeholder="https://canvas…/courses/123"
        value={form.canvasUrl}
        onChange={(e) => update({ canvasUrl: e.target.value })}
      />

      <Box className={styles.field}>
        <FormLabel>Organization (GitHub)</FormLabel>
        <Autocomplete
          freeSolo
          options={orgs}
          value={form.githubOrg}
          onInputChange={(_, v) => update({ githubOrg: v })}
          size="small"
          fullWidth
          renderInput={(params) => <TextField {...params} placeholder="e.g. my-university-org" />}
        />
      </Box>

      <Box className={styles.field}>
        <FormLabel>Course codebases (GitHub)</FormLabel>
        {form.repos.length === 0 && <Typography component="p" variant="inherit" className={styles.fieldHint}>No repositories linked yet.</Typography>}
        {form.repos.map((r, i) => (
          <Box key={i} className={styles.courseRepoRow}>
            <Box className={tableStyles.itemBody}>
              <GithubRepoPicker value={r.repo} onChange={(v) => updateRepo(i, { repo: v })} branch={r.branch} onBranchChange={(v) => updateRepo(i, { branch: v })} />
            </Box>
            <Button variant="text" size="small" color="error" onClick={() => removeRepo(i)} title="Remove this repository">
              Remove
            </Button>
          </Box>
        ))}
        <Box>
          <Button variant="outlined" size="small" onClick={addRepo}>
            Add repository
          </Button>
        </Box>
      </Box>

      <Box className={styles.field}>
        <FormLabel>Syllabus</FormLabel>
        <Box className={styles.courseRepoRow}>
          <TextField select size="small" fullWidth value={form.syllabusId} onChange={(e) => update({ syllabusId: e.target.value })}>
            <MenuItem value="">No syllabus linked</MenuItem>
            {syllabi.map((s) => (
              <MenuItem key={s.id} value={s.id}>{s.name}</MenuItem>
            ))}
          </TextField>
          <Button variant="outlined" size="small" loading={uploadingSyllabus} loadingPosition="start" disabled={uploadingSyllabus} onClick={() => syllabusUploadRef.current?.click()}>
            {uploadingSyllabus ? "Uploading…" : "Upload .docx"}
          </Button>
          <input
            ref={syllabusUploadRef}
            type="file"
            accept=".docx"
            className={tableStyles.hiddenInput}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUploadSyllabus(f);
              e.target.value = "";
            }}
          />
        </Box>
        <Typography component="p" variant="inherit" className={styles.fieldHint}>Pick a saved syllabus, or upload a .docx to save and link it here.</Typography>
      </Box>

      <Box className={styles.field}>
        <FormLabel>Textbook / required materials</FormLabel>
        <TextField
          size="small"
          fullWidth
          multiline
          minRows={2}
          placeholder="Title, author, edition, ISBN…"
          value={form.textbook}
          onChange={(e) => update({ textbook: e.target.value })}
        />
        <Box>
          <Button variant="outlined" size="small" disabled={extractingTextbook} onClick={() => textbookPhotoRef.current?.click()}>
            {extractingTextbook ? "Reading photo…" : "Extract from photo"}
          </Button>
          <input
            ref={textbookPhotoRef}
            type="file"
            accept="image/*"
            multiple
            className={tableStyles.hiddenInput}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length) void handleTextbookPhotos(files);
              e.target.value = "";
            }}
          />
        </Box>
      </Box>

      <Box className={styles.field}>
        <FormLabel>Roster</FormLabel>
        <TextField
          size="small"
          fullWidth
          multiline
          minRows={3}
          placeholder="One student per line. Add a GitHub username with a pipe: Smith, John | jsmith-gh"
          value={form.roster}
          onChange={(e) => update({ roster: e.target.value })}
        />
        <Box>
          <Button variant="outlined" size="small" loading={fetchingRoster} loadingPosition="start" disabled={fetchingRoster} onClick={() => void handleFetchRoster()}>
            {fetchingRoster ? "Fetching…" : "Fetch from Canvas"}
          </Button>
        </Box>
        <Typography component="p" variant="inherit" className={styles.fieldHint}>Fetching replaces the list with the course&apos;s Canvas enrollment (Last, First per line). Append | github-username to a line to link that student&apos;s GitHub account.</Typography>
      </Box>

      <Box className={styles.field}>
        <FormLabel>Topics</FormLabel>
        <TextField size="small" fullWidth multiline minRows={3} placeholder="One topic per line." value={form.topics} onChange={(e) => update({ topics: e.target.value })} />
        <Typography component="p" variant="inherit" className={styles.fieldHint}>One topic per line. Used to describe what the course covers.</Typography>
      </Box>

      <Box className={styles.field}>
        <FormLabel>Integrations</FormLabel>
        {form.integrations.length === 0 && <Typography component="p" variant="inherit" className={styles.fieldHint}>No integrations linked yet (e.g. Cengage, McGraw-Hill Connect, Pearson).</Typography>}
        {form.integrations.map((it, i) => (
          <Box key={i} className={styles.courseRepoRow}>
            <TextField size="small" label="Name" placeholder="e.g. Cengage" value={it.name} onChange={(e) => updateIntegration(i, { name: e.target.value })} sx={{ flex: "0 0 200px" }} />
            <TextField size="small" fullWidth label="Link" placeholder="https://…" value={it.url} onChange={(e) => updateIntegration(i, { url: e.target.value })} sx={{ flex: 1 }} />
            <Button variant="text" size="small" color="error" onClick={() => removeIntegration(i)} title="Remove this integration">
              Remove
            </Button>
          </Box>
        ))}
        <Box>
          <Button variant="outlined" size="small" onClick={addIntegration}>
            Add integration
          </Button>
        </Box>
      </Box>

      <TextField label="Notes" size="small" fullWidth multiline minRows={2} placeholder="Anything else worth keeping with this course." value={form.notes} onChange={(e) => update({ notes: e.target.value })} />

      {formNote && <Typography component="p" variant="inherit" className={styles.fieldHint}>{formNote}</Typography>}
      {error && <Typography component="p" variant="inherit" role="alert" className={styles.error}>{error}</Typography>}

      {/* marginTop: 0 overrides page.module.css's .adaptActionBar (margin-top:
          14px) - see CoursesTable.tsx's identical override for why this
          stays inline rather than a same-specificity CSS class. */}
      <Box className={styles.adaptActionBar} style={{ marginTop: 0 }}>
        <Button variant="contained" size="small" onClick={() => void handleSave()} loading={saving} loadingPosition="start" disabled={saving || !form.name.trim()}>
          {saving ? "Saving…" : form.id ? "Save changes" : "Create course"}
        </Button>
        <Button variant="text" size="small" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </Box>
    </Box>
  );
}
