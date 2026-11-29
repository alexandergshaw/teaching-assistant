"use client";

import { useRef, useState, type ReactNode } from "react";
import RecordingControlsDialog from "./RecordingControlsDialog";
import type { LectureEditorKind } from "./LecturePartEditor";
import { Box, Button, Checkbox, FormControl, FormControlLabel, FormLabel, MenuItem, Paper, Radio, RadioGroup, TextField, Typography } from "@mui/material";
import { UploadButton } from "./lectureControls";
import { missingCueVoices, partName, usesNarratedCaptionVideo, type LecturePart, type LectureProject, type LectureVideoOutputMode } from "./lectureProject";
import type { LectureOutputActions } from "./lecture-output-actions";
import type { useLectureOutputInputs } from "./useLectureOutputInputs";
import { lectureDownloads } from "./lecture-downloads";
import { LectureDownloadButton } from "./LectureDownloads";
import { lectureAnnouncementDownload } from "./lecture-output-downloads";
import { LECTURE_VIDEO_ACCEPT } from "./lectureMedia";
import type { LectureAutomaticOutput, LectureAutomaticProgress } from "./lecture-automatic-outputs";
import { narrationDelivery, type NarrationDelivery } from "@/lib/lecture-narration-delivery";
import { LectureNarrationDeliverySetting } from "./LectureNarrationDelivery";

export default function LectureOutputChoices({ active, project, disabled, actions, inputs, openContext, renderPartEditor, announcementEditor, narrationBatchActions, announcementScope, setAnnouncementScope, setVideoOutputMode, setNarrationDelivery, draftAnnouncement, onSlides, onAnnouncement, clearSlides, clearAnnouncement, automaticProgress, setAutomaticOutput }: {
  active: boolean;
  project: LectureProject;
  disabled: boolean;
  actions: LectureOutputActions;
  inputs: ReturnType<typeof useLectureOutputInputs>;
  renderPartEditor: (kind: LectureEditorKind, part: LecturePart) => ReactNode;
  announcementEditor: ReactNode;
  narrationBatchActions?: ReactNode;
  openContext: (trigger: HTMLElement) => void;
  announcementScope: string;
  setAnnouncementScope: (scope: string) => void;
  setVideoOutputMode: (mode: LectureVideoOutputMode) => void;
  setNarrationDelivery: (value: NarrationDelivery) => void;
  draftAnnouncement: (trigger: HTMLElement) => void;
  onSlides: (file: File) => void;
  onAnnouncement: (file: File) => void;
  clearSlides: () => void;
  clearAnnouncement: () => void;
  automaticProgress?: LectureAutomaticProgress;
  setAutomaticOutput: (kind: LectureAutomaticOutput, checked: boolean) => void;
}) {
  const [editor, setEditor] = useState<LectureEditorKind>();
  const [lastActive, setLastActive] = useState(active);
  if (active !== lastActive) {
    setLastActive(active);
    if (!active) setEditor(undefined);
  }
  const editorTrigger = useRef<HTMLButtonElement | null>(null);
  function openEditor(kind: LectureEditorKind, button: HTMLButtonElement) {
    editorTrigger.current = button;
    setEditor(kind);
  }
  const selected = project.parts.find((part) => part.id === project.selectedId);
  const mode = project.videoOutputMode ?? "captions";
  const delivery = narrationDelivery(project.narrationDelivery);
  const editedPart = editor === "narration" ? inputs.narrationPart : editor === "captions" ? inputs.captionPart : selected;
  const files = (part = selected) => part ? lectureDownloads(part, Math.max(0, project.parts.indexOf(part))) : [];
  const captionDownload = files(inputs.captionPart).find((file) => file.kind === "captioned-narrated") ?? files(inputs.captionPart).find((file) => file.kind === "captioned-original");
  const sameSource = !!inputs.captionPart && inputs.captionPart.id === inputs.narrationPart?.id;
  const recentRecording = project.parts.find((part) => part.id === automaticProgress?.recordingId);
  const componentFiles = new Map<string, ReturnType<typeof lectureDownloads>[number]>();
  for (const part of [mode !== "captions" && inputs.narrationPart, mode !== "narration" && inputs.captionPart]) {
    if (!part) continue;
    for (const file of files(part)) {
      if (["narration", "transcript", "captions"].includes(file.kind)) componentFiles.set(file.id, file);
    }
  }
  const automaticFiles = files(recentRecording ?? selected);
  const automaticCaptionFile = automaticFiles.find((file) => file.kind === "captioned-narrated") ?? automaticFiles.find((file) => file.kind === "captioned-original");
  const capabilities = [
    { id: "narration", show: mode !== "captions", part: inputs.narrationPart, settings: "Edit narration", download: files(inputs.narrationPart).find((file) => file.kind === "narrated") },
    { id: "captions", show: mode !== "narration", part: inputs.captionPart, settings: "Edit captions", download: captionDownload },
  ] as const;
  const outputs = [
    { id: "video", label: mode === "narration" ? actions.narrationLabel : mode === "captions" ? "Generate captions" : "Generate narration + CC",
      action: mode === "narration" ? actions.narration : mode === "captions" ? actions.captions : actions.narrationAndCaptions,
      blocker: mode === "narration" ? actions.narrationBlocker : mode === "captions" ? actions.captionsBlocker : actions.narrationBlocker || actions.captionsBlocker },
    { id: "slides", label: "Generate PowerPoint", action: actions.slides, blocker: actions.slidesBlocker },
    { id: "announcement", label: "Draft announcement", action: draftAnnouncement, blocker: !project.parts.length || (announcementScope === "selected" && !selected) ? "Select a recording." : undefined },
  ] as const;
  return <Box component="section" aria-label="Recording outputs" sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))", md: "repeat(3, minmax(0, 1fr))" }, gap: 1.5, alignItems: "start" }}>
    {outputs.map((output) => {
      const directFile = output.id === "slides" ? files().find((file) => file.kind === "slides") : output.id === "announcement" ? lectureAnnouncementDownload(project) : undefined;
      const shownIds = output.id === "video" ? capabilities.filter((item) => item.show).map((item) => item.download?.id) : [directFile?.id];
      const autoFiles = automaticFiles.filter((file) => (output.id === "video" ? (mode !== "captions" && file.kind === "narrated") || (mode !== "narration" && file.id === automaticCaptionFile?.id) : file.kind === output.id) && !shownIds.includes(file.id));
      const autoMessage = automaticProgress?.outputs[output.id];
      return <Paper key={output.id} component="section" aria-label={output.id === "video" ? "Narration and captions" : output.id === "slides" ? "PowerPoint" : "Announcement"} variant="outlined" sx={{ overflowWrap: "anywhere", p: 1.5, minWidth: 0, gridColumn: output.id === "video" ? { sm: "span 2", md: "auto" } : undefined }}>
        <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 1, "& .MuiButton-root": { textTransform: "none", minWidth: 0, whiteSpace: "normal" }, "& label.MuiButton-root": { justifySelf: "stretch" } }}>
          <Button variant="contained" fullWidth disabled={disabled || Boolean(output.blocker)} onClick={(event) => output.action(event.currentTarget)} sx={{ minHeight: 48 }}>{output.label}</Button>
          <FormControlLabel sx={{ m: 0, pb: 0.5, borderBottom: 1, borderColor: "divider" }} label={<Typography variant="body2">Auto-generate on record or upload</Typography>}
            control={<Checkbox size="small" checked={Boolean(project.autoGenerate?.[output.id])} disabled={disabled}
              onChange={(_, checked) => setAutomaticOutput(output.id, checked)}
              slotProps={{ input: { "aria-label": `Auto-generate on record or upload: ${output.id === "video" ? "Video" : output.label}` } }} />} />
          {output.blocker && project.parts.length > 0 && <Typography variant="caption">{output.blocker}</Typography>}
          {autoMessage && recentRecording && <Typography variant="caption" role="status" sx={{ overflowWrap: "anywhere" }}>{partName(recentRecording, project.parts.indexOf(recentRecording))} · {autoMessage}</Typography>}
          {directFile && <LectureDownloadButton file={directFile} label={output.id === "slides" ? "Download PowerPoint"
            : recentRecording && !project.announcementPartIds?.includes(recentRecording.id) ? "Download previous announcement (.md)" : "Download announcement (.md)"} disabled={disabled} />}
          {autoFiles.map((file) => <LectureDownloadButton key={file.id} file={file} label={`Download recording’s ${file.label}`} disabled={disabled} />)}
          {output.id === "video" && <FormControl component="fieldset" disabled={disabled}>
            <FormLabel component="legend" id="lecture-video-output-mode">Video output</FormLabel>
            <RadioGroup row aria-labelledby="lecture-video-output-mode" value={mode}
              onChange={(event) => setVideoOutputMode(event.target.value as LectureVideoOutputMode)}>
              <FormControlLabel value="narration" control={<Radio size="small" />} label="Narration" />
              <FormControlLabel value="captions" control={<Radio size="small" />} label="CC" />
              <FormControlLabel value="both" control={<Radio size="small" />} label="Both" />
            </RadioGroup>
          </FormControl>}
          {output.id === "video" && mode !== "captions" && <LectureNarrationDeliverySetting delivery={delivery}
            disabled={disabled} onChange={setNarrationDelivery} />}
          {output.id === "video" && <>
            {mode !== "captions" && narrationBatchActions}
            {mode !== "captions" && <Button size="small" aria-haspopup="dialog" disabled={disabled} onClick={(event) => openContext(event.currentTarget)}>{project.voiceSelectionRequired ? "Choose replacement voice" : "Voice and speaking style"}</Button>}
            <Typography variant="caption">{mode === "both"
              ? sameSource ? "Downloads a narrated video and a copy with CC." : "Downloads a separate video for each source."
              : "Creates and downloads a video."}</Typography>
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", md: "1fr" }, gap: 1 }}>
              {capabilities.filter((item) => item.show).map((item) => <Box key={item.id} sx={{ display: "grid", gap: 0.5, minWidth: 0 }}>
                <Button size="small" aria-haspopup="dialog" disabled={disabled || !item.part}
                  onClick={(event) => openEditor(item.id, event.currentTarget)}>{item.settings}</Button>
                {item.download && <LectureDownloadButton file={item.download} label={item.id === "narration"
                  ? item.part?.audioMode === "cues" && missingCueVoices(item.part, project.narrationDelivery).some((cue) => cue.audio) ? "Download previous narrated video" : "Download narrated video"
                  : item.download.kind === "captioned-narrated" ? "Download narrated video with CC" : "Download original video with CC"} disabled={disabled} />}
                <UploadButton label={`Upload ${item.id === "captions" ? "caption" : "narration"} video`} accept={LECTURE_VIDEO_ACCEPT} disabled={disabled} onFiles={([file]) => inputs.upload(item.id, file)} />
                <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>{item.id === "captions" ? "CC" : "Narration"} source: {item.part?.source.name ?? "Selected recording"}
                  {item.id === "captions" && item.part ? mode === "both" && sameSource ? " (new narration)" : usesNarratedCaptionVideo(item.part) ? " (rendered narration)" : " (original video)" : ""}
                </Typography>
                {project.outputInputIds?.[item.id] && <Button size="small" disabled={disabled} onClick={() => inputs.clear(item.id)}>Use selected recording</Button>}
                {item.id === "captions" && item.part?.captionBasis && <Typography variant="caption">{item.part.captionBasis === "speech" ? "Captions transcribe spoken audio." : "Captions describe visible events."}</Typography>}
              </Box>)}
            </Box>
            {Array.from(componentFiles.values(), (file) => <LectureDownloadButton key={file.id} file={file} label={`Download ${mode === "both" && !sameSource ? file.fileName : file.label}`} disabled={disabled} />)}
          </>}
          {output.id === "slides" && <>
            <UploadButton label={project.slideDeckExemplar ? "Replace PowerPoint exemplar" : "Upload PowerPoint exemplar"} accept=".pptx,.potx" disabled={disabled} onFiles={([file]) => onSlides(file)} />
            <Typography variant="caption">Template: {project.slideDeckExemplar?.name ?? project.slideDeckBranding?.fileName ?? "Standard PowerPoint"}</Typography>
            {project.slideDeckExemplar && <Button size="small" disabled={disabled} onClick={clearSlides}>Clear PowerPoint exemplar</Button>}
            <Button size="small" aria-haspopup="dialog" disabled={disabled || !selected} onClick={(event) => openEditor("slides", event.currentTarget)}>Slide deck settings</Button>
          </>}
          {output.id === "announcement" && <>
            <UploadButton label={project.announcementExemplar ? "Replace announcement exemplar" : "Upload announcement exemplar"} accept=".txt,.md,.docx" disabled={disabled} onFiles={([file]) => onAnnouncement(file)} />
            {project.announcementExemplar && <>
              <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>{project.announcementExemplar.name}</Typography>
              <Button size="small" disabled={disabled} onClick={clearAnnouncement}>Clear announcement exemplar</Button>
            </>}
            {announcementEditor}
            {project.autoGenerate?.announcement && <Typography variant="caption">Updates the saved announcement draft.</Typography>}
            {project.parts.length > 1 && <TextField select size="small" label="Draft for" value={announcementScope} disabled={disabled} onChange={(event) => setAnnouncementScope(event.target.value)}>
              <MenuItem value="all">All recordings ({project.parts.length})</MenuItem>
              <MenuItem value="selected">Selected: {selected ? partName(selected, project.parts.indexOf(selected)) : "none"}</MenuItem>
            </TextField>}
          </>}
        </Box>
      </Paper>;
    })}
    {active && editor && editedPart && <RecordingControlsDialog title={editor === "slides" ? "Slide deck settings" : editor === "narration" ? "Edit narration" : "Edit captions"} onClose={() => setEditor(undefined)} trigger={editorTrigger}>
      {renderPartEditor(editor, editedPart)}
    </RecordingControlsDialog>}
  </Box>;
}
