"use client";

import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import FormLabel from "@mui/material/FormLabel";
import type { RefObject } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import styles from "../../page.module.css";
import SyllabusTemplateLibrary from "../SyllabusTemplateLibrary";
import FinalizedSyllabusLibrary from "../FinalizedSyllabusLibrary";
import GithubRepoPicker from "../GithubRepoPicker";
import { RichTextSectionEditor } from "../RichTextSectionEditor";
import { spansToPlainText } from "../RichTextEditor";
import type { AdaptSection } from "./types";
import { LS_KEYS } from "./types";
import AppDisclosure from "@/app/components/ui/AppDisclosure";
import { AppInput } from "@/app/components/ui/AppFormField";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

type PickedTemplate = { id: string; name: string; fileName: string; base64: string } | null;

interface SyllabusModeProps {
  adaptSyllabusRef: RefObject<HTMLInputElement | null>;
  adaptZipRef: RefObject<HTMLInputElement | null>;
  textbookImagesRef: RefObject<HTMLInputElement | null>;
  pickedTemplate: PickedTemplate;
  onPickedTemplateChange: (template: PickedTemplate) => void;
  adaptSyllabusName: string;
  adaptTextbookText: string;
  onAdaptTextbookTextChange: (value: string) => void;
  adaptSections: AdaptSection[] | null;
  adaptStatus: "idle" | "analyzing" | "building";
  adaptError: string | null;
  adaptCourseName: string;
  onAdaptCourseNameChange: (value: string) => void;
  adaptCourseCode: string;
  onAdaptCourseCodeChange: (value: string) => void;
  adaptInstructorName: string;
  onAdaptInstructorNameChange: (value: string) => void;
  adaptInstructorEmail: string;
  onAdaptInstructorEmailChange: (value: string) => void;
  adaptDescription: string;
  onAdaptDescriptionChange: (value: string) => void;
  adaptStartDate: string;
  onAdaptStartDateChange: (value: string) => void;
  adaptMeetingDays: string;
  onAdaptMeetingDaysChange: (value: string) => void;
  adaptMeetingTimes: string;
  onAdaptMeetingTimesChange: (value: string) => void;
  adaptLocation: string;
  onAdaptLocationChange: (value: string) => void;
  adaptRegenKey: string | null;
  adaptRepo: string;
  onAdaptRepoChange: (value: string) => void;
  adaptBranch: string;
  onAdaptBranchChange: (value: string) => void;
  onJumpToNextField: () => void;
  onUpdateSection: (key: string, patch: Partial<AdaptSection>) => void;
  onDeleteSection: (key: string) => void;
  onAddSectionAfter: (key: string) => void;
  onAnalyzeSyllabus: () => Promise<void>;
  onRegenerateAdaptSection: (section: AdaptSection) => Promise<void>;
  onBuildAdaptedSyllabus: () => Promise<void>;
  saveBusy: boolean;
  saveNote: { kind: "error" | "success"; text: string } | null;
  savedReloadToken: number;
  savingCourse: boolean;
  placeCourseUrl: string;
  onPlaceCourseUrlChange: (value: string) => void;
  placeModules: Array<{ id: number; name: string }> | null;
  placeModuleId: number | "";
  onPlaceModuleIdChange: (id: number | "") => void;
  placePosition: string;
  onPlacePositionChange: (value: string) => void;
  placeBusy: "idle" | "loading" | "adding";
  placeNote: { kind: "error" | "success"; text: string } | null;
  onLoadPlaceModules: () => Promise<void>;
  onAddToModule: () => Promise<void>;
  onSaveFinalized: (name: string) => Promise<void>;
  onSaveAsCourse: () => Promise<void>;
}

export default function SyllabusMode({
  adaptSyllabusRef,
  adaptZipRef,
  textbookImagesRef,
  pickedTemplate,
  onPickedTemplateChange,
  adaptSyllabusName,
  adaptTextbookText,
  onAdaptTextbookTextChange,
  adaptSections,
  adaptStatus,
  adaptError,
  adaptCourseName,
  onAdaptCourseNameChange,
  adaptCourseCode,
  onAdaptCourseCodeChange,
  adaptInstructorName,
  onAdaptInstructorNameChange,
  adaptInstructorEmail,
  onAdaptInstructorEmailChange,
  adaptDescription,
  onAdaptDescriptionChange,
  adaptStartDate,
  onAdaptStartDateChange,
  adaptMeetingDays,
  onAdaptMeetingDaysChange,
  adaptMeetingTimes,
  onAdaptMeetingTimesChange,
  adaptLocation,
  onAdaptLocationChange,
  adaptRegenKey,
  adaptRepo,
  onAdaptRepoChange,
  adaptBranch,
  onAdaptBranchChange,
  onJumpToNextField,
  onUpdateSection,
  onDeleteSection,
  onAddSectionAfter,
  onAnalyzeSyllabus,
  onRegenerateAdaptSection,
  onBuildAdaptedSyllabus,
  saveBusy,
  saveNote,
  savedReloadToken,
  savingCourse,
  placeCourseUrl,
  onPlaceCourseUrlChange,
  placeModules,
  placeModuleId,
  onPlaceModuleIdChange,
  placePosition,
  onPlacePositionChange,
  placeBusy,
  placeNote,
  onLoadPlaceModules,
  onAddToModule,
  onSaveFinalized,
  onSaveAsCourse,
}: SyllabusModeProps) {
  return (
    <>
      <Typography component="p" variant="inherit" className={styles.adaptIntro}>
        Upload a previous offering&apos;s syllabus and (optionally) a zip of the course&apos;s codebase.
        The AI finds the class-specific parts that need your input, you confirm or edit them, and the new
        syllabus is written back into the original Word file — so its formatting matches exactly.
      </Typography>

      <Box className={styles.adaptPanel}>
        <Box className={styles.adaptPanelHeader}>
          <Typography component="p" variant="inherit" className={styles.adaptPanelTitle}>
            <Box component="span" className={styles.adaptPanelStep}>1</Box> Start from a base
          </Typography>
          <Typography component="p" variant="inherit" className={styles.adaptPanelSubtitle}>
            Reuse a saved template or upload a former syllabus. Its exact formatting is preserved — only class-specific text changes.
          </Typography>
        </Box>

        <Box className={styles.field}>
          <FormLabel>Syllabus template</FormLabel>
          <SyllabusTemplateLibrary
            activeTemplateId={pickedTemplate?.id ?? null}
            onUse={(t) => {
              onPickedTemplateChange(t);
              if (adaptSyllabusRef.current) adaptSyllabusRef.current.value = "";
            }}
          />
          {pickedTemplate && (
            <Typography component="p" variant="inherit" className={styles.adaptTemplateNote}>
              Using template: <strong>{pickedTemplate.name}</strong>{" "}
              <Button type="button" className={styles.linkButton} onClick={() => onPickedTemplateChange(null)}>
                clear
              </Button>
            </Typography>
          )}
        </Box>

        <Box className={styles.field}>
          <FormLabel htmlFor="adaptSyllabusFile">Or upload a former syllabus (.docx)</FormLabel>
          <Box className={styles.fileField}>
            <AppInput
              id="adaptSyllabusFile"
              type="file"
              accept=".docx"
              ref={adaptSyllabusRef}
              onChange={() => {
                if (adaptSyllabusRef.current?.files?.[0]) onPickedTemplateChange(null);
              }}
            />
            <Typography component="p" variant="inherit">Word .docx only. The new syllabus keeps its exact formatting; only class-specific text changes.</Typography>
          </Box>
        </Box>
      </Box>

      <Box className={styles.adaptPanel}>
        <Box className={styles.adaptPanelHeader}>
          <Typography component="p" variant="inherit" className={styles.adaptPanelTitle}>
            <Box component="span" className={styles.adaptPanelStep}>2</Box> Course details
          </Typography>
          <Typography component="p" variant="inherit" className={styles.adaptPanelSubtitle}>
            All optional — but the more you fill in, the less you&apos;ll need to edit afterward.
          </Typography>
        </Box>

        <Box className={styles.adaptFieldGrid2}>
          <TextField
            id="adaptCourseName"
            label="Course name"
            type="text"
            size="small"
            fullWidth
            placeholder="e.g. Database Management"
            value={adaptCourseName}
            onChange={(e) => {
              onAdaptCourseNameChange(e.target.value);
              localStorage.setItem(LS_KEYS.adaptCourseName, e.target.value);
            }}
          />
          <TextField
            id="adaptCourseCode"
            label="Course code"
            type="text"
            size="small"
            fullWidth
            placeholder="e.g. BIT270"
            value={adaptCourseCode}
            onChange={(e) => {
              onAdaptCourseCodeChange(e.target.value);
              localStorage.setItem(LS_KEYS.adaptCourseCode, e.target.value);
            }}
          />
        </Box>

        <Box className={styles.adaptFieldGrid2}>
          <TextField
            id="adaptInstructorName"
            label="Instructor name"
            type="text"
            size="small"
            fullWidth
            placeholder="e.g. Jane Doe"
            value={adaptInstructorName}
            onChange={(e) => {
              onAdaptInstructorNameChange(e.target.value);
              localStorage.setItem(LS_KEYS.adaptInstructorName, e.target.value);
            }}
          />
          <TextField
            id="adaptInstructorEmail"
            label="Instructor email"
            type="email"
            size="small"
            fullWidth
            placeholder="e.g. shaw@university.edu"
            value={adaptInstructorEmail}
            onChange={(e) => {
              onAdaptInstructorEmailChange(e.target.value);
              localStorage.setItem(LS_KEYS.adaptInstructorEmail, e.target.value);
            }}
          />
        </Box>

        <TextField
          id="adaptDescription"
          label="Official course description"
          multiline
          minRows={4}
          size="small"
          fullWidth
          placeholder="Paste the official catalog description — used verbatim for the course description section."
          value={adaptDescription}
          onChange={(e) => {
            onAdaptDescriptionChange(e.target.value);
            localStorage.setItem(LS_KEYS.adaptDescription, e.target.value);
          }}
        />

        <Box className={styles.field}>
          <TextField
            id="adaptStartDate"
            label="Course start date"
            type="date"
            size="small"
            fullWidth
            value={adaptStartDate}
            onChange={(e) => {
              onAdaptStartDateChange(e.target.value);
              localStorage.setItem(LS_KEYS.adaptStartDate, e.target.value);
            }}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <Typography component="p" variant="inherit" className={styles.fieldHint}>
            Include the year — used to compute the schedule. Not assumed from the old syllabus.
          </Typography>
        </Box>

        <Box className={styles.adaptFieldGrid3}>
          <TextField
            id="adaptMeetingDays"
            label="Meeting days"
            type="text"
            size="small"
            fullWidth
            placeholder="e.g. Mon / Wed / Fri"
            value={adaptMeetingDays}
            onChange={(e) => {
              onAdaptMeetingDaysChange(e.target.value);
              localStorage.setItem(LS_KEYS.adaptMeetingDays, e.target.value);
            }}
          />
          <TextField
            id="adaptMeetingTimes"
            label="Meeting times"
            type="text"
            size="small"
            fullWidth
            placeholder="e.g. 9:00–10:15am"
            value={adaptMeetingTimes}
            onChange={(e) => {
              onAdaptMeetingTimesChange(e.target.value);
              localStorage.setItem(LS_KEYS.adaptMeetingTimes, e.target.value);
            }}
          />
          <TextField
            id="adaptLocation"
            label="Meeting location"
            type="text"
            size="small"
            fullWidth
            placeholder="e.g. Room 204, Science Hall"
            value={adaptLocation}
            onChange={(e) => {
              onAdaptLocationChange(e.target.value);
              localStorage.setItem(LS_KEYS.adaptLocation, e.target.value);
            }}
          />
        </Box>
      </Box>

      <Box className={styles.adaptPanel}>
        <Box className={styles.adaptPanelHeader}>
          <Typography component="p" variant="inherit" className={styles.adaptPanelTitle}>
            <Box component="span" className={styles.adaptPanelStep}>3</Box> Supporting materials
          </Typography>
          <Typography component="p" variant="inherit" className={styles.adaptPanelSubtitle}>
            Optional. Give the AI the textbook details and the course codebase so its suggestions are accurate and class-specific.
          </Typography>
        </Box>

        <Box className={styles.field}>
          <FormLabel htmlFor="adaptTextbookImages">Textbook / required materials</FormLabel>
          <Box className={styles.fileField}>
            <AppInput id="adaptTextbookImages" type="file" accept="image/*" multiple ref={textbookImagesRef} />
            <Typography component="p" variant="inherit">Upload one or more screenshots of the textbook / required-materials details; the AI reads them and fills the syllabus textbook section.</Typography>
          </Box>
          <TextField
            id="adaptTextbookText"
            label="…or paste the details as text"
            multiline
            minRows={3}
            size="small"
            fullWidth
            placeholder="Paste or type the textbook / required-materials details; combined with any screenshot above."
            value={adaptTextbookText}
            onChange={(e) => {
              onAdaptTextbookTextChange(e.target.value);
              localStorage.setItem(LS_KEYS.adaptTextbookText, e.target.value);
            }}
          />
        </Box>

        <Box className={styles.field}>
          <FormLabel htmlFor="adaptZipFile">Course codebase</FormLabel>
          <Box className={styles.fileField}>
            <AppInput id="adaptZipFile" type="file" accept=".zip" ref={adaptZipRef} disabled={!!adaptRepo.trim()} />
            <Typography component="p" variant="inherit">A zip of the course&apos;s codebase so the AI can suggest accurate, class-specific values.</Typography>
          </Box>
          <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginTop: "var(--space-2)" }}>or select one of your GitHub repositories:</Typography>
          <GithubRepoPicker value={adaptRepo} onChange={onAdaptRepoChange} disabled={adaptStatus === "analyzing"} branch={adaptBranch} onBranchChange={onAdaptBranchChange} />
        </Box>
      </Box>

      {adaptError && !adaptSections && <Typography component="p" variant="inherit" className={styles.error}>{adaptError}</Typography>}

      {adaptStatus === "analyzing" && (
        <Box className={styles.loadingState} role="status" aria-live="polite">
          <LoadingSpinner />
          <Box>
            <Typography component="p" variant="inherit" className={styles.loadingTitle}>Analyzing your syllabus…</Typography>
            <Typography component="p" variant="inherit" className={styles.loadingText}>
              Reading the document, scanning any codebase you provided, and drafting the class-specific fields. This can take a moment.
            </Typography>
          </Box>
        </Box>
      )}

      <Button
        variant="contained"
        size="small"
        onClick={onAnalyzeSyllabus}
        disabled={adaptStatus !== "idle"}
      >
        {adaptStatus === "analyzing" ? "Analyzing…" : adaptSections ? "Re-analyze" : "Analyze syllabus"}
      </Button>

      {adaptSections && adaptSections.length > 0 && (
        <>
          <Box className={styles.adaptSectionsHeader}>
            <Typography component="p" variant="inherit" className={styles.adaptSectionsHeading}>
              {adaptSections.length} section{adaptSections.length === 1 ? "" : "s"} — edit, regenerate with AI, add, or delete any of them
            </Typography>
            {adaptSections.some((s) => s.isField) && (
              <Button variant="outlined" size="small" onClick={onJumpToNextField}>
                Jump to next field ({adaptSections.filter((s) => s.isField).length})
              </Button>
            )}
          </Box>

          <RichTextSectionEditor
            bordered
            maxHeight="65vh"
            onChange={(key, spans) => onUpdateSection(key, { spans })}
            sections={adaptSections.map((s) => ({
              key: s.key,
              id: s.isField ? `syllabus-field-${s.key}` : undefined,
              spans: s.spans,
              changed: s.isField || spansToPlainText(s.spans) !== s.original,
              placeholder: "(empty section)",
              label: s.isField ? s.label : undefined,
              ariaLabel: s.isField ? s.label : "Syllabus section",
              actions: [
                {
                  key: "ai",
                  label: adaptRegenKey === s.key ? "…" : "AI",
                  title: "Regenerate this section with AI",
                  tone: "accent",
                  onClick: () => onRegenerateAdaptSection(s),
                  disabled: adaptRegenKey !== null,
                  style: { opacity: adaptRegenKey !== null && adaptRegenKey !== s.key ? 0.5 : 1 },
                },
                {
                  key: "add",
                  label: "+",
                  title: "Add a section below",
                  onClick: () => onAddSectionAfter(s.key),
                },
                {
                  key: "del",
                  label: "×",
                  title: "Delete this section",
                  tone: "danger",
                  onClick: () => onDeleteSection(s.key),
                },
              ],
            }))}
          />

          <Box className={styles.adaptActionBar}>
            <Button
              variant="contained"
              size="small"
              onClick={onBuildAdaptedSyllabus}
              disabled={adaptStatus !== "idle"}
            >
              {adaptStatus === "building" ? "Building…" : "Download adapted syllabus (.docx)"}
            </Button>
            <Button
              variant="outlined"
              size="small"
              onClick={() => onSaveFinalized((adaptCourseCode.trim() && adaptCourseName.trim()) ? `${adaptCourseCode.trim()} ${adaptCourseName.trim()}` : adaptSyllabusName.replace(/\.docx$/i, "") || "Syllabus")}
              loading={saveBusy}
              loadingPosition="start"
              disabled={saveBusy || adaptStatus !== "idle"}
            >
              {saveBusy ? "Saving…" : "Save to library"}
            </Button>
            <Button
              variant="outlined"
              size="small"
              onClick={onSaveAsCourse}
              loading={savingCourse}
              loadingPosition="start"
              disabled={savingCourse || adaptStatus !== "idle"}
              title="Save this syllabus and create a Course pre-filled from these fields"
            >
              {savingCourse ? "Saving…" : "Save as course"}
            </Button>
          </Box>

          {saveNote && (
            <Typography component="p" variant="inherit" className={saveNote.kind === "error" ? styles.error : styles.fieldHint}>{saveNote.text}</Typography>
          )}
          {adaptError && <Typography component="p" variant="inherit" className={styles.error}>{adaptError}</Typography>}

          <AppDisclosure className={styles.adaptDisclosure} summary={<>Add to a Canvas module</>}>

            <Box className={styles.adaptDisclosureBody}>
              <Box className={styles.adaptRow}>
                <Box className={styles.field} style={{ flex: "1 1 280px", margin: 0 }}>
                  <TextField
                    id="placeCourseUrl"
                    label="Course URL"
                    type="text"
                    size="small"
                    fullWidth
                    placeholder="https://canvas…/courses/123"
                    value={placeCourseUrl}
                    onChange={(e) => onPlaceCourseUrlChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !(placeBusy !== "idle")) {
                        e.preventDefault();
                        void onLoadPlaceModules();
                      }
                    }}
                  />
                </Box>
                <Button variant="contained" size="small" onClick={onLoadPlaceModules} disabled={placeBusy !== "idle"}>
                  {placeBusy === "loading" ? "Loading…" : "Load modules"}
                </Button>
              </Box>
              {placeModules && (
                <Box className={styles.adaptRow}>
                  <Box className={styles.field} style={{ flex: "1 1 240px", margin: 0 }}>
                    <TextField
                      id="placeModule"
                      label="Module"
                      select
                      size="small"
                      fullWidth
                      value={placeModuleId}
                      onChange={(e) => onPlaceModuleIdChange(Number(e.target.value))}
                    >
                      {placeModules.length === 0 && <MenuItem value="">No modules in this course</MenuItem>}
                      {placeModules.map((m) => (
                        <MenuItem key={m.id} value={m.id}>{m.name}</MenuItem>
                      ))}
                    </TextField>
                  </Box>
                  <Box className={styles.field} style={{ width: 110, margin: 0 }}>
                    <TextField
                      id="placePosition"
                      label="Position"
                      type="number"
                      size="small"
                      fullWidth
                      slotProps={{ htmlInput: { min: 1 } }}
                      placeholder="End"
                      value={placePosition}
                      onChange={(e) => onPlacePositionChange(e.target.value)}
                    />
                  </Box>
                  <Button
                    variant="contained"
                    size="small"
                    onClick={onAddToModule}
                    disabled={placeBusy !== "idle" || placeModuleId === ""}
                  >
                    {placeBusy === "adding" ? "Adding…" : "Add to module"}
                  </Button>
                </Box>
              )}
              {placeNote && (
                <Typography component="p" variant="inherit" className={placeNote.kind === "error" ? styles.error : styles.fieldHint} style={{ marginTop: "var(--space-2)" }}>
                  {placeNote.text}
                </Typography>
              )}
            </Box>
          </AppDisclosure>
        </>
      )}

      <Box className={styles.adaptPanel}>
        <Box className={styles.adaptPanelHeader}>
          <Typography component="p" variant="inherit" className={styles.adaptPanelTitle}>Finalized syllabi</Typography>
          <Typography component="p" variant="inherit" className={styles.adaptPanelSubtitle}>
            Your saved, completed syllabi. Download or remove them any time — use &ldquo;Save to library&rdquo; above to add the one you just built.
          </Typography>
        </Box>
        <FinalizedSyllabusLibrary reloadToken={savedReloadToken} />
      </Box>
    </>
  );
}
