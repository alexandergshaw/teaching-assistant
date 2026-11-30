"use client";

import { Alert, Button, MenuItem, Stack, TextField, Typography } from "@mui/material";
import { LectureDownloadButton } from "./LectureDownloads";
import type { LectureDownload } from "./lecture-downloads";
import { Section } from "./lectureControls";
import type { LecturePart, LectureProject } from "./lectureProject";
import type { LectureOutputActions } from "./lecture-output-actions";
import type { LectureDeckBranding } from "./lecture-deck-branding";
import type { LectureInstitutionDecks } from "./useLectureInstitutionDecks";
import { LoadingStatus } from "@/app/components/ui/AppLoading";

export default function LectureSlideDeckOutput({ outputActions, part, project, disabled, download, institutionDecks, onBrandingChange }: {
  part: LecturePart;
  project: LectureProject;
  outputActions: LectureOutputActions;
  disabled: boolean;
  download?: LectureDownload;
  institutionDecks: LectureInstitutionDecks;
  onBrandingChange: (value: LectureDeckBranding | undefined) => void;
}) {
  const blocker = outputActions.slidesBlocker;
  const deck = part.slideDeck;
  const branding = project.slideDeckBranding;
  const selectedTemplate = branding ? `${branding.acronym}:${branding.fileId}` : "";
  const missing = !!branding && !institutionDecks.files.some((file) => file.acronym === branding.acronym && file.id === branding.fileId);
  const brandingBlocked = !project.slideDeckExemplar && !!branding && (institutionDecks.loading || !!institutionDecks.error || missing);

  return <Section title="Slide deck" id="lecture-slides">
    <Typography variant="body2" color="text.secondary">Create an editable PowerPoint from this recording’s original audio, visible content, and project materials.</Typography>
    {project.slideDeckExemplar && <Alert severity="info">Using {project.slideDeckExemplar.name} as the project template. Clear the PowerPoint exemplar above to use the institution selection below again.</Alert>}
    <TextField select size="small" label={project.slideDeckExemplar ? "Institution template after exemplar is cleared" : "PowerPoint template"} value={selectedTemplate} disabled={disabled}
      onChange={(event) => {
        const value = event.target.value;
        const file = institutionDecks.files.find((item) => `${item.acronym}:${item.id}` === value);
        if (!value || file) onBrandingChange(file ? { acronym: file.acronym, fileId: file.id, fileName: file.name } : undefined);
      }}>
      <MenuItem value="">Standard PowerPoint</MenuItem>
      {branding && missing && <MenuItem value={selectedTemplate} disabled>{branding.acronym} · {branding.fileName}</MenuItem>}
      {institutionDecks.files.map((file) => <MenuItem key={`${file.acronym}:${file.id}`} value={`${file.acronym}:${file.id}`}>
        {file.acronym} · {file.name}
      </MenuItem>)}
    </TextField>
    {!project.slideDeckExemplar && institutionDecks.loading && <LoadingStatus component="p">Checking for institution templates…</LoadingStatus>}
    {!project.slideDeckExemplar && !institutionDecks.loading && institutionDecks.error && <Alert severity="warning" action={
      <Button size="small" disabled={disabled} onClick={institutionDecks.refresh}>Retry</Button>
    }>{institutionDecks.error}</Alert>}
    {!project.slideDeckExemplar && !institutionDecks.loading && !institutionDecks.error && missing && <Alert severity="warning">
      The selected institution template is no longer available. Choose another template or Standard PowerPoint.
    </Alert>}
    {!project.slideDeckExemplar && !institutionDecks.loading && !institutionDecks.error && !missing && !institutionDecks.files.length && (
      <Typography variant="body2" color="text.secondary">Add a PowerPoint under Institutions to use its branding here.</Typography>
    )}
    {!project.slideDeckExemplar && branding && !brandingBlocked && <Typography variant="body2" color="text.secondary">
      This template applies to slide decks generated from any recording in this project.
    </Typography>}
    <Stack direction="row" spacing={1} sx={{ gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 10rem), 1fr))" }}>
      <Button variant="outlined" disabled={disabled || Boolean(blocker) || brandingBlocked} onClick={outputActions.slides}>
        {deck ? "Regenerate slide deck" : "Generate slide deck"}
      </Button>
      {download && <LectureDownloadButton file={download} label="Download PowerPoint" disabled={disabled} />}
    </Stack>
    {blocker && <Typography variant="body2" color="text.secondary">{blocker}</Typography>}

    {deck && <Typography variant="body2">Last generated PowerPoint · {deck.title}
      {deck.branding && ` · ${deck.branding.acronym} · ${deck.branding.fileName}`}
    </Typography>}
    {deck?.warnings.map((message) => <Alert severity="info" key={message}>{message}</Alert>)}
  </Section>;
}
