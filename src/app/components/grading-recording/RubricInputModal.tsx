"use client";

// REACHABILITY NOTICE - READ BEFORE CHANGING HOW THIS MODAL IS WIRED.
//
// This modal IS reachable, as of the assembly wave that wired grading-via-
// recording together: src/app/components/grading-recording/
// GradingRecordingPanel.tsx (grading-via-recording's own inner view, reached
// from Manual > Recording > "Grading (from a recording)") renders it behind
// an "Add rubric"/"Edit rubric" button, and it also opens automatically the
// moment an instructor lands there from the Knowledge base's "Grade via
// recording" bulk-bar button (src/app/components/KnowledgeTab.tsx, via
// `openRecordingTool({ view: "grading", openRubric: true, ... })` -
// see src/lib/recording-launch.ts's own RecordingLaunch.openRubric doc
// comment). Grep the repo and confirm before trusting any comment, including
// this one, if that ever changes again - this repo has been bitten by a
// stale reachability claim before (LegibilityProbeModal.tsx's own notice
// documents the same discipline).
//
// The two conditions this file used to wait on (R1/R1b's legibility
// measurement passing, and a grading-via-recording view existing to host it)
// are both satisfied: the owner ran the legibility probe against a real
// submission and reported it legible (see grading-row.ts's own header), and
// GradingRecordingPanel.tsx is that view.
//
// What this modal DOES do: it ONLY collects and lets the
// instructor review rubric text; it does not capture a recording, does not
// grade anything, and does not render a table - those are separate, later
// pieces. Per requirement 5, the text is handed to the caller via onSubmit -
// this modal itself still holds and persists nothing on its own.
//
// A39 wave 3b (docs/owner-decisions-2026-09-23.md DECISION 3): the policy
// this comment used to assert here - that nothing about a rubric lingers
// once the instructor moves on - is DROPPED. A caller of this modal now MAY
// save the reviewed text through src/lib/grade/rubric-memory.ts the moment
// it is confirmed, under its own scoped ta- key so a stored rubric can never
// silently apply to the wrong assignment: SnapshotGradingPanel.tsx's caller
// does this today (`ta-snap-rubric` / `ta-snap-assignment`, canary in
// snapshot-grading.structure.test.ts). GradingRecordingPanel.tsx's own
// caller does this too, under `ta-rec-grade-rubric`, scoped by course and
// assessment, with the key inside that directory's exact-set canary in
// grading-rows.test.ts. (This sentence previously said that caller did NOT
// persist, because it was at the 1000-line ceiling; an extraction cleared
// the room and path F landed. Kept as a correction rather than a silent
// edit, since a comment asserting the opposite of the code is exactly what
// DECISION 3 was about.) What survives regardless: a
// SHOT (an actual screen capture) and its transcribed text are not what
// this modal or DECISION 3 are about, and neither persists.
//
// R2a - PLAIN-TEXT PASTE IS THE PRIMARY PATH. The textarea below works with
// zero uploads: type or paste, "Use this rubric" enables the moment there is
// non-blank text (rubric-input.ts's isRubricTextUsable/canSubmitRubric).
// Upload is a convenience that FILLS THE SAME TEXTAREA rather than a
// competing, separately-submitted mode - so "the extracted text is shown for
// review before it is used" (R2c) falls out of the one control the
// instructor already has to look at to submit anything, and an instructor
// who wants to fix a mangled extraction edits it right there, in place,
// rather than starting over.
//
// REUSE, NOT NEW MACHINERY (see this feature's reuse survey):
//  - `validateFileUpload` (src/lib/syllabus-upload-validation.ts) - the same
//    pure gate SyllabusUploadControl.tsx runs client-side before a byte
//    uploads, and extractSyllabusTextAction runs again server-side, so this
//    control cannot accept anything either of those would refuse.
//  - The direct-to-Storage upload idiom SyllabusUploadControl.tsx uses:
//    upload straight to the private "course-files" bucket, never through a
//    server action body.
//  - `extractSyllabusTextAction` (src/app/actions/syllabus-upload.ts),
//    reused WHOLE and unmodified: it downloads the object, extracts text,
//    and ALWAYS deletes the object afterwards (success or failure) - a
//    rubric gets the identical "extract, then forget" lifecycle a syllabus
//    gets, and none of that download/extract/delete code is duplicated here.
//    The storage path below is still built with `syllabusUploadStoragePath`
//    (src/lib/syllabus-upload-source.ts) - reusing the ACTION whole means
//    reusing that one path builder too - but passed its own
//    `"rubric-uploads"` segment rather than the default `"syllabus-uploads"`,
//    so the object this control writes lives somewhere honestly named for
//    a rubric rather than under a path segment named for a different
//    feature. `withUploadedSyllabusFile`'s path guard, `isKnownUploadPath`,
//    accepts both segments (and only those two - see
//    UPLOAD_PATH_SEGMENTS in syllabus-upload-source.ts), so this control
//    cannot accidentally invent a third.
//
// NOT BUILT THIS WAVE: the scanned-PDF vision-model fallback R2b describes
// (sending the PDF inline to the vision model when extraction comes back
// empty - llm-files.ts's isGeminiInlineSupported already passes
// "application/pdf" through as inline data, so the capability exists). The
// AC explicitly allows deferring it ("If you judge the vision fallback too
// large for this wave, say so and make the empty-extraction message
// specific and actionable instead") and this wave takes that option: a real
// vision call needs its own server action, its own wire-budget check
// against the file bytes (the object is already deleted by the time
// extraction comes back empty, so the fallback would need the browser to
// resend the original File's bytes, not re-read from Storage), and its own
// failure handling - more than an assembly wave over already-shipped pieces
// should add. Instead, an empty or near-empty extraction gets a SPECIFIC,
// actionable message (rubric-input.ts's describeExtractionErrorMessage /
// describeSuspiciousExtractionMessage) that names the scanned-PDF
// possibility, states plainly that this app has no OCR, and tells the
// instructor to paste the text directly instead - never a generic failure.
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { useCallback, useId, useRef, useState, type ChangeEvent, type DragEvent, type RefObject } from "react";
import Button from "@mui/material/Button";
import { extractSyllabusTextAction } from "@/app/actions";
import { useSupabase } from "@/context/SupabaseProvider";
import { validateFileUpload } from "@/lib/syllabus-upload-validation";
import { SYLLABUS_UPLOAD_BUCKET, syllabusUploadStoragePath } from "@/lib/syllabus-upload-source";
import { ModalShell } from "../ui/ModalShell";
import styles from "../../page.module.css";
// docs/recording-controls-ux-acceptance-criteria.md CC15: the shared
// upload-label class (the `:has(:focus-visible)` ring) and, per CC13, this
// file's own plain body/drop-zone/disabled-textarea classes live in the
// sibling table stylesheet - this modal has no CSS module of its own.
import controls from "../recording/RecordingControls.module.css";
import sharedStyles from "./GradingTable.module.css";
import { visuallyHidden } from "../ui/visuallyHidden";
import {
  canSubmitRubric,
  describeRubricSourceLabel,
  describeStorageUploadFailureMessage,
  deriveUploadOutcomeNotice,
  NOT_SIGNED_IN_MESSAGE,
  type RubricTextSource,
  type RubricUploadNotice,
} from "./rubric-input";
import { AppTextarea } from "@/app/components/ui/AppFormField";

export interface RubricInputModalProps {
  /** Called once, with the reviewed rubric text (already non-blank -
   * enforced by the disabled state of the submit button), when the
   * instructor confirms. This modal never persists the text itself
   * (requirement 5) - a caller now may, through src/lib/grade/rubric-
   * memory.ts (A39 wave 3b, DECISION 3): this callback is where a caller
   * that persists saves the just-confirmed text under its own scoped key,
   * the same place it already applies the text to its own state. */
  onSubmit: (rubricText: string) => void;
  onClose: () => void;
  /** Forwarded to ModalShell - see its own props for the capture/connected
   * rules every caller follows. */
  restoreFocusRef?: RefObject<HTMLElement | null>;
  fallbackFocusRefs?: readonly RefObject<HTMLElement | null>[];
}

const ACCEPTED_EXTENSIONS = ".docx,.pdf,.txt,.md";

export function RubricInputModal({
  onSubmit,
  onClose,
  restoreFocusRef,
  fallbackFocusRefs,
}: RubricInputModalProps): React.ReactNode {
  const { supabase, user } = useSupabase();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaId = useId();

  const [rubricText, setRubricText] = useState("");
  const [source, setSource] = useState<RubricTextSource>("paste");
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<RubricUploadNotice | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const handleTextChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>) => {
    setRubricText(event.target.value);
    // Typing after an upload means the instructor is editing what came
    // back (or starting over) - the source label should track what is
    // ACTUALLY in the box, not what filled it a moment ago.
    setSource("paste");
  }, []);

  const handleFile = useCallback(
    async (file: File) => {
      setNotice(null);

      // Client-side gate BEFORE a single byte uploads - the exact same
      // pure check the server runs again after downloading
      // (extractSyllabusTextAction -> validateAndExtractSyllabusText), so
      // the two gates can never disagree on what a rubric upload accepts.
      const validation = validateFileUpload(file.name, file.type, file.size);
      if (!validation.valid) {
        setNotice({ kind: "error", text: validation.error });
        if (fileInputRef.current) fileInputRef.current.value = "";
        return;
      }

      if (!user) {
        setNotice({ kind: "error", text: NOT_SIGNED_IN_MESSAGE });
        return;
      }

      setBusy(true);
      try {
        const uploadId = crypto.randomUUID();
        // Reuses the syllabus upload's own path builder - see this file's
        // header comment - but with the "rubric-uploads" segment, which
        // extractSyllabusTextAction's internal path guard (isKnownUploadPath)
        // also accepts, so this object lives under its own honestly-named
        // path rather than a "syllabus-uploads" one.
        const storagePath = syllabusUploadStoragePath(user.id, uploadId, validation.extension, "rubric-uploads");

        const { error: uploadError } = await supabase.storage
          .from(SYLLABUS_UPLOAD_BUCKET)
          .upload(storagePath, file, { contentType: file.type || undefined, upsert: false });

        if (uploadError) {
          setNotice({ kind: "error", text: describeStorageUploadFailureMessage(file.name) });
          return;
        }

        const result = await extractSyllabusTextAction({
          name: file.name,
          storagePath,
          mimeType: file.type,
        });

        const outcome = deriveUploadOutcomeNotice(file.name, validation.extension.replace(/^\./, ""), result);
        setNotice(outcome);

        if ("text" in result) {
          // R2c: the extracted text is shown for review, editable, before
          // it is used - even a suspiciously-short ("warning") result is
          // populated rather than swallowed, so the instructor sees
          // exactly what came back instead of taking this app's word for
          // it.
          setRubricText(result.text);
          setSource("upload");
          setUploadedFileName(file.name);
        }
      } catch (err) {
        setNotice({
          kind: "error",
          text: err instanceof Error ? err.message : "Could not read that file.",
        });
      } finally {
        setBusy(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [supabase, user]
  );

  const handleFileInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) void handleFile(file);
    },
    [handleFile]
  );

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragOver(false);
      const file = event.dataTransfer.files?.[0];
      if (file) void handleFile(file);
    },
    [handleFile]
  );

  const handleSubmit = useCallback(() => {
    if (!canSubmitRubric(rubricText, busy)) return;
    onSubmit(rubricText.trim());
  }, [rubricText, busy, onSubmit]);

  const canSubmit = canSubmitRubric(rubricText, busy);

  return (
    <ModalShell
      label="Paste or upload a rubric"
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      fallbackFocusRefs={fallbackFocusRefs}
      contentStyle={{ width: "min(720px, 95vw)", maxWidth: "none" }}
    >
      <Box className={styles.previewHeader}>
        <Box>
          <Typography component="h3" variant="h6">Paste or upload a rubric</Typography>
          <Typography component="p" variant="inherit" className={styles.previewMeta}>
            Paste the rubric text below, or upload a file to fill it in - either way, review the text before
            continuing.
          </Typography>
        </Box>
        <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
          Close
        </Button>
      </Box>

      {/* CC15: a plain body container, not the pre-wrap .previewContent
          preview box - this is live form controls, not extracted text. */}
      <Box className={sharedStyles.modalBody}>
        <Box
          className={`${sharedStyles.dropZone} ${dragOver ? sharedStyles.dropZoneActive : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
        >
          {/* CC15: MUI's own `component="label"` recipe - the <input> keeps
              its natural tab stop (visually hidden, never display:none), so
              the control is reachable and operable by keyboard alone
              instead of only through the pointer-only drop zone.

              Fixer pass finding 6: with a string `component`, ButtonBase
              still defaults its own `role="button"` unless told otherwise -
              a NESTED duplicate control, since the real, natively-focusable
              control here is the wrapped <input type="file">, not this
              <label>. `role={undefined}` removes ButtonBase's role so a
              screen reader announces the actual file input once, not a
              "button" wrapping an unlabelled "choose file" input. `loading`
              mirrors the label swap this button already had while the
              upload/extraction round trip is in flight. */}
          <Button
            component="label"
            role={undefined}
            tabIndex={-1}
            className={controls.uploadLabel}
            variant="outlined"
            size="small"
            loading={busy}
            loadingPosition="start"
          >
            {busy ? "Reading file…" : "Choose a file"}
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_EXTENSIONS}
              onChange={handleFileInputChange}
              disabled={busy}
              style={visuallyHidden}
              aria-describedby={`${textareaId}-file-hint`}
            />
          </Button>
          <Box component="span" id={`${textareaId}-file-hint`} className={styles.fieldHint}>
            or drop it here - .docx, .pdf, .txt or .md, up to 25 MB
          </Box>
        </Box>

        {notice && (
          // CC11: "warning" (a suspiciously-short extraction, R1a/R2b) gets
          // the noticeWarning notice shape, not the noticeDanger a hard
          // "error" gets - it must still visually read as "look at this
          // before trusting it", never as the same quiet confirmation a
          // clean extraction gets, but it is not styled identically to an
          // error. Its urgency differs the same way its shape does: an error
          // is announced immediately (role="alert"), a warning politely
          // (role="status"), since the extraction did technically complete
          // and the instructor is not blocked from continuing. "success" is
          // ordinary information, not a notice.
          notice.kind === "success" ? (
            <Typography component="p" variant="inherit" className={styles.fieldHint} role="status" aria-live="polite">
              {notice.text}
            </Typography>
          ) : (
            <Typography component="p" variant="inherit"
              className={`${controls.notice} ${notice.kind === "error" ? controls.noticeDanger : controls.noticeWarning}`}
              role={notice.kind === "error" ? "alert" : "status"}
              aria-live={notice.kind === "error" ? "assertive" : "polite"}
            >
              {notice.text}
            </Typography>
          )
        )}

        <Box className={styles.field}>
          <FormLabel htmlFor={textareaId}>
            Rubric text - {describeRubricSourceLabel(source, uploadedFileName)}
          </FormLabel>
          <AppTextarea
            id={textareaId}
            value={rubricText}
            onChange={handleTextChange}
            disabled={busy}
            rows={14}
            placeholder="Paste the grading rubric here, or use the upload above."
            className={sharedStyles.rubricTextarea}
          />
        </Box>
      </Box>

      <Box className={styles.previewFooter}>
        <Button variant="outlined" size="small" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="contained" size="small" onClick={handleSubmit} disabled={!canSubmit}>
          Use this rubric
        </Button>
      </Box>
    </ModalShell>
  );
}
