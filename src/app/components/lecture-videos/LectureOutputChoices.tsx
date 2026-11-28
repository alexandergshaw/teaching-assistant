"use client";

import { Box, Button, Paper, Stack, Typography } from "@mui/material";
import { focusLectureSection, UploadButton } from "./lectureControls";
import type { LectureProject } from "./lectureProject";

export default function LectureOutputChoices({ project, disabled, onSlides, onAnnouncement, clearSlides, clearAnnouncement }: {
  project: LectureProject;
  disabled: boolean;
  onSlides: (file: File) => void;
  onAnnouncement: (file: File) => void;
  clearSlides: () => void;
  clearAnnouncement: () => void;
}) {
  const outputs = [
    { label: "Narration", target: "lecture-recording-audio", description: "Choose audio, draft cues, or import a voice take." },
    { label: "Closed captions", target: "lecture-captions", description: "Create or import captions independently of narration." },
    { label: "PowerPoint", target: "lecture-slides", description: "Create an editable slide deck from the recording." },
    { label: "Announcements", target: "video-announcement", description: "Draft and copy a student announcement for this project." },
  ];
  return <Box component="section" aria-label="Recording outputs" sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(4, minmax(0, 1fr))" }, gap: 2 }}>
    {outputs.map((output, index) => <Paper key={output.target} variant="outlined" sx={{ p: 2, minWidth: 0 }}>
      <Stack spacing={1.5}>
        <Button variant="outlined" aria-controls={output.target} disabled={disabled || !project.parts.length}
          onClick={() => focusLectureSection(output.target)}>{output.label}</Button>
        <Typography variant="body2" color="text.secondary">{output.description}</Typography>
        {index === 2 && <>
          <UploadButton label={project.slideDeckExemplar ? "Replace PowerPoint exemplar" : "Upload PowerPoint exemplar"} accept=".pptx,.potx" disabled={disabled} onFiles={([file]) => onSlides(file)} />
          <Typography variant="caption">PPTX or POTX, up to 4 MB. Uses the exemplar’s layout. Saved on this device; sent only when generating.</Typography>
          {project.slideDeckExemplar && <>
            <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{project.slideDeckExemplar.name}</Typography>
            <Button disabled={disabled} onClick={clearSlides}>Clear PowerPoint exemplar</Button>
          </>}
        </>}
        {index === 3 && <>
          <UploadButton label={project.announcementExemplar ? "Replace announcement exemplar" : "Upload announcement exemplar"} accept=".txt,.md,.docx" disabled={disabled} onFiles={([file]) => onAnnouncement(file)} />
          <Typography variant="caption">TXT, MD, or DOCX, up to 2.5 MB. Style and structure only; facts come from your recordings. DOCX text is extracted when uploaded.</Typography>
          {project.announcementExemplar && <>
            <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{project.announcementExemplar.name}</Typography>
            <Button disabled={disabled} onClick={clearAnnouncement}>Clear announcement exemplar</Button>
          </>}
        </>}
      </Stack>
    </Paper>)}
  </Box>;
}
