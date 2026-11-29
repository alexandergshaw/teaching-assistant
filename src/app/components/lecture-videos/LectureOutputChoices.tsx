"use client";

import { Box, Button, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import { focusLectureSection, UploadButton } from "./lectureControls";
import { partName, type LectureProject } from "./lectureProject";
import type { LectureOutputActions } from "./lecture-output-actions";

export default function LectureOutputChoices({ project, disabled, actions, openContext, announcementScope, setAnnouncementScope, draftAnnouncement, onSlides, onAnnouncement, clearSlides, clearAnnouncement }: {
  project: LectureProject;
  disabled: boolean;
  actions: LectureOutputActions;
  openContext: () => void;
  announcementScope: string;
  setAnnouncementScope: (scope: string) => void;
  draftAnnouncement: (trigger: HTMLElement) => void;
  onSlides: (file: File) => void;
  onAnnouncement: (file: File) => void;
  clearSlides: () => void;
  clearAnnouncement: () => void;
}) {
  const selected = project.parts.find((part) => part.id === project.selectedId);
  const needsVoice = !!selected?.cues.some((cue) => cue.text.trim() && !cue.audio) && project.voiceSelectionRequired;
  const readyToRender = selected?.audioMode === "cues" && !!selected.cues.some((cue) => cue.audio) && !selected.cues.some((cue) => cue.text.trim() && !cue.audio);
  const outputs = [
    { id: "captions", label: "Generate captions", settings: "Caption settings", target: "lecture-captions", action: actions.captions, blocker: actions.captionsBlocker },
    { id: "narration", label: actions.narrationLabel, settings: needsVoice ? "Choose voice" : readyToRender ? "Render narration" : "Audio settings", target: needsVoice ? "lecture-context" : readyToRender ? "lecture-export" : "lecture-recording-audio", action: actions.narration, blocker: actions.narrationBlocker },
    { id: "slides", label: "Generate PowerPoint", settings: "Slide deck settings", target: "lecture-slides", action: actions.slides, blocker: actions.slidesBlocker },
    { id: "announcement", label: "Draft announcement", settings: "Edit announcement", target: "video-announcement", action: draftAnnouncement, blocker: !project.parts.length || (announcementScope === "selected" && !selected) ? "Select a recording." : undefined },
  ];
  return <Box component="section" aria-label="Recording outputs" sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" }, gap: 1 }}>
    {outputs.map((output, index) => <Paper key={output.id} variant="outlined" sx={{ p: 1, minWidth: 0 }}>
      <Stack spacing={1}>
        <Button variant="contained" fullWidth disabled={disabled || Boolean(output.blocker)} onClick={(event) => output.action(event.currentTarget)} sx={{ minHeight: 48 }}>
          {output.label}
        </Button>
        <Button size="small" aria-controls={output.target} disabled={disabled || !project.parts.length}
          onClick={() => index === 1 && needsVoice ? openContext() : focusLectureSection(output.target)}>{output.settings}</Button>
        {output.blocker && project.parts.length > 0 && <Typography variant="caption">{output.blocker}</Typography>}
        {index === 2 && <>
          <UploadButton label={project.slideDeckExemplar ? "Replace PowerPoint exemplar" : "Upload PowerPoint exemplar"} accept=".pptx,.potx" disabled={disabled} onFiles={([file]) => onSlides(file)} />
          {project.slideDeckExemplar && <>
            <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>{project.slideDeckExemplar.name}</Typography>
            <Button size="small" disabled={disabled} onClick={clearSlides}>Clear PowerPoint exemplar</Button>
          </>}
        </>}
        {index === 3 && <>
          {project.parts.length > 1 && <TextField select size="small" label="Draft for" value={announcementScope} disabled={disabled}
            onChange={(event) => setAnnouncementScope(event.target.value)}>
            <MenuItem value="all">All recordings ({project.parts.length})</MenuItem>
            <MenuItem value="selected">Selected: {selected ? partName(selected, project.parts.indexOf(selected)) : "none"}</MenuItem>
          </TextField>}
          <UploadButton label={project.announcementExemplar ? "Replace announcement exemplar" : "Upload announcement exemplar"} accept=".txt,.md,.docx" disabled={disabled} onFiles={([file]) => onAnnouncement(file)} />
          {project.announcementExemplar && <>
            <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>{project.announcementExemplar.name}</Typography>
            <Button size="small" disabled={disabled} onClick={clearAnnouncement}>Clear announcement exemplar</Button>
          </>}
        </>}
      </Stack>
    </Paper>)}
  </Box>;
}
