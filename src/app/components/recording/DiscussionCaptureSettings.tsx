"use client";

// docs/recording-controls-ux-acceptance-criteria.md CC17: the settings block
// of the Discussion replies panel, extracted out of DiscussionRepliesPanel.tsx
// once that file was pressing on recording-split.structure.test.ts's 1000-line
// ceiling. Moved here: the Capture section (course, save-video checkbox, the
// course-loading/course-error hints), the Replies section (the audience
// toggle, the Redraft every reply arm/confirm cluster and its consequence
// line, then <DiscussionReplyControls>), and the Resources section
// (<DiscussionResourceSettings>). The Context section renders whatever the
// caller passes as `children` - the knowledge-context block's OWN markup
// stays in DiscussionRepliesPanel.tsx, because AddKnowledgePages.test.ts:
// 261-273 and discussion-knowledge-context.test.ts:376-394 both pin its
// JSX (the `{knowledgeContextLabel && (...)}` gate and the unconditional
// <AddKnowledgePages> mount) to that file by path.
//
// CC2's section shape: <fieldset className={controls.section}> with
// <legend className={controls.sectionLegend}>, imported from
// RecordingControls.module.css (group P, wave 0). This file imports
// DiscussionRepliesPanel.module.css for `.reservedSlot` only - every other
// class it needs (section/sectionLegend/fieldMd/consequence) lives in the
// shared controls stylesheet.
//
// The arming STATE, both confirmArming signatures and both
// *_CONSEQUENCE_ID constants stay in DiscussionRepliesPanel.tsx
// (discussion-table-view.test.ts:757-765 pins them there) - this component
// only takes the derived booleans/callbacks/id across the boundary.

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";
import { Checkbox, FormControlLabel, MenuItem, TextField } from "@mui/material";
import styles from "../../page.module.css";
import panelStyles from "./DiscussionRepliesPanel.module.css";
import controls from "./RecordingControls.module.css";
import SegmentedToggle, { type SegmentedToggleOption } from "../ui/SegmentedToggle";
import ConfirmArmButtons from "../ui/ConfirmArmButtons";
import type { DiscussionAudience, ReplyCompositionSettings } from "@/lib/discussion-reply-prompt";
import type { ResourceKind } from "@/lib/resource-kind";
import DiscussionReplyControls from "./DiscussionReplyControls";
import DiscussionResourceSettings from "./DiscussionResourceSettings";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

const AUDIENCE_OPTIONS: readonly SegmentedToggleOption<DiscussionAudience>[] = [
  { value: "students", label: "My students" },
  { value: "peers", label: "Fellow educators" },
];

// A20: the auto-download checkbox's disabled reason must be discoverable by
// more than sighted mouse-hover alone (docs/a20-scope.md Section 5.4).
const AUTO_DOWNLOAD_HINT_ID = "discussion-capture-auto-download-hint";

export interface DiscussionCaptureSettingsProps {
  courseId: string;
  setCourseId: (next: string) => void;
  courses: Array<{ id: string; name: string }> | null;
  coursesLoading: boolean;
  coursesError: string | null;
  saveVideo: boolean;
  setSaveVideo: (next: boolean) => void;
  /** A20 (docs/a20-scope.md): "Download automatically when recording stops". */
  autoDownload: boolean;
  setAutoDownload: (next: boolean) => void;
  audience: DiscussionAudience;
  setAudience: (next: DiscussionAudience) => void;
  /** F11: the UNFILTERED row count - gates the Redraft slot's visibility (AC61). */
  totalCount: number;
  redraftArmed: boolean;
  onArmRedraft: () => void;
  onConfirmRedraft: () => void;
  onCancelRedraft: () => void;
  redraftConsequenceId: string;
  composition: ReplyCompositionSettings;
  onChangeComposition: (next: ReplyCompositionSettings) => void;
  resourceKinds: readonly ResourceKind[];
  onChangeResourceKinds: (next: readonly ResourceKind[]) => void;
  videoLengthMinMinutes?: number;
  videoLengthMaxMinutes?: number;
  onChangeVideoLength: (min: number | undefined, max: number | undefined) => void;
  /** The Context section's body - the Knowledge-context block, whose own
   *  markup stays in DiscussionRepliesPanel.tsx (see file header). */
  children?: ReactNode;
}

export default function DiscussionCaptureSettings({
  courseId,
  setCourseId,
  courses,
  coursesLoading,
  coursesError,
  saveVideo,
  setSaveVideo,
  autoDownload,
  setAutoDownload,
  audience,
  setAudience,
  totalCount,
  redraftArmed,
  onArmRedraft,
  onConfirmRedraft,
  onCancelRedraft,
  redraftConsequenceId,
  composition,
  onChangeComposition,
  resourceKinds,
  onChangeResourceKinds,
  videoLengthMinMinutes,
  videoLengthMaxMinutes,
  onChangeVideoLength,
  children,
}: DiscussionCaptureSettingsProps) {
  return (
    <>
      <Box component="fieldset" className={controls.section}>
        <Box component="legend" className={controls.sectionLegend}>Capture</Box>
        {/* Fixer pass finding 4: pairs a 37.7px select with the "Also save
            the screen recording" checkbox + its hint paragraph (a taller
            composite block) - `.rowTop` keeps their top edges aligned
            instead of bottom-aligning to the taller block. */}
        <Box className={`${styles.adaptRow} ${panelStyles.rowTop}`}>
          <TextField
            select
            label="Course"
            size="small"
            className={controls.fieldMd}
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            disabled={coursesLoading}
          >
            <MenuItem value="">No course selected</MenuItem>
            {(courses ?? []).map((c) => (
              <MenuItem key={c.id} value={c.id}>
                {c.name}
              </MenuItem>
            ))}
          </TextField>
          <Box>
            <FormControlLabel
              control={<Checkbox size="small" checked={saveVideo} onChange={(e) => setSaveVideo(e.target.checked)} />}
              label="Also save the screen recording"
            />
            <Typography component="p" variant="inherit" className={styles.fieldHint}>Applies to the next capture.</Typography>
          </Box>
        </Box>
        <Box className={styles.adaptRow}>
          <Box>
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={autoDownload}
                  onChange={(e) => setAutoDownload(e.target.checked)}
                  disabled={!saveVideo}
                  slotProps={{ input: { "aria-describedby": AUTO_DOWNLOAD_HINT_ID } }}
                />
              }
              label="Download automatically when recording stops"
            />
            <Typography component="p" variant="inherit" id={AUTO_DOWNLOAD_HINT_ID} className={styles.fieldHint}>
              {saveVideo
                ? "Applies to the next capture."
                : 'Turn on "Also save the screen recording" first - there is nothing to download otherwise.'}
            </Typography>
          </Box>
        </Box>
        {coursesLoading && (
          <Typography component="p" variant="inherit" role="status" aria-live="polite" className={controls.loadingLine}>
            <LoadingSpinner />
            Loading your courses…
          </Typography>
        )}
        {coursesError && <Typography component="p" variant="inherit" className={styles.fieldHint}>Could not load your courses - drafting still works without one.</Typography>}
      </Box>

      <Box component="fieldset" className={controls.section}>
        <Box component="legend" className={controls.sectionLegend}>Replies</Box>
        <Box className={styles.ghActions}>
          <SegmentedToggle label="Replying to" showLabel value={audience} onChange={setAudience} options={AUDIENCE_OPTIONS} />
          {/* AC61: the slot keeps its layout box even while hidden (visibility,
              not conditional rendering) so this row does not shift sideways the
              moment the first post lands. Gated on `totalCount`, not a filtered
              count - Redraft is a whole-table action and must stay available
              (and visible) even while the current filter happens to show
              nothing. */}
          <Box className={panelStyles.reservedSlot} style={{ visibility: totalCount > 0 ? "visible" : "hidden" }} aria-hidden={totalCount === 0}>
            <ConfirmArmButtons
              armed={redraftArmed}
              idleLabel="Redraft every reply"
              confirmLabel="Confirm redraft"
              tone="warning"
              idleVariant="text"
              onArm={onArmRedraft}
              onConfirm={onConfirmRedraft}
              onCancel={onCancelRedraft}
              consequenceId={redraftConsequenceId}
            />
          </Box>
        </Box>
        {redraftArmed && (
          <Typography component="p" variant="inherit" id={redraftConsequenceId} role="status" aria-live="polite" className={controls.consequence}>
            This overwrites every reply in the table, including ones you edited by hand.
          </Typography>
        )}
        <DiscussionReplyControls composition={composition} onChange={onChangeComposition} />
      </Box>

      <Box component="fieldset" className={controls.section}>
        <Box component="legend" className={controls.sectionLegend}>Context</Box>
        {children}
      </Box>

      <Box component="fieldset" className={controls.section}>
        <Box component="legend" className={controls.sectionLegend}>Resources</Box>
        <DiscussionResourceSettings
          resourceKinds={resourceKinds}
          onChangeResourceKinds={onChangeResourceKinds}
          videoLengthMinMinutes={videoLengthMinMinutes}
          videoLengthMaxMinutes={videoLengthMaxMinutes}
          onChangeVideoLength={onChangeVideoLength}
        />
      </Box>
    </>
  );
}
