"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Alert, Box, Button, Divider, FormControl, FormControlLabel, FormLabel, Paper, Radio, RadioGroup, Stack, Switch, TextField, Typography } from "@mui/material";
import { renderNarratedVideo, type NarrationClip } from "@/lib/narrate-video";
import { narrationDelivery, narrationPhraseText, stripNarrationMarkup } from "@/lib/lecture-narration-delivery";
import LectureRecordingPlayer from "./LectureRecordingPlayer";
import { LectureNarrationPhrases } from "./LectureNarrationDelivery";
import LectureCaptions from "./LectureCaptions";
import { LectureDownloadButton } from "./LectureDownloads";
import LectureSlideDeckOutput from "./LectureSlideDeckOutput";
import { narrationWavBlocker, prepareLectureNarrationWav } from "./lecture-export-audio";
import { AudioPlayer, Section, UploadButton, useBlobUrl } from "./lectureControls";
import { lectureCaptionBlob } from "./lecture-captions";
import { lectureDownloads } from "./lecture-downloads";
import { audioFromBlob, readBase64 } from "./lectureMedia";
import { changePartCue, cueTimingError, missingCueVoices, partName, renderBlocker, sameLectureNarrationSettings, type LectureCue, type LecturePart, type LectureProject } from "./lectureProject";
import type { LectureDeckBranding } from "./lecture-deck-branding";
import type { LectureOutputActions } from "./lecture-output-actions";
import type { LectureInstitutionDecks } from "./useLectureInstitutionDecks";
import { LoadingProgress } from "@/app/components/ui/AppLoading";

export type RunLectureTask = (label: string, task: (signal: AbortSignal) => Promise<void>) => void;

export type LectureEditorKind = "narration" | "captions" | "slides";

type Props = {
  kind: LectureEditorKind;
  outputActions: LectureOutputActions;
  part: LecturePart;
  project: LectureProject;
  getCurrentProject: () => LectureProject;
  index: number;
  disabled: boolean;
  update: (change: (part: LecturePart) => LecturePart) => void;
  run: RunLectureTask;
  confirm: (title: string, message: string, action: () => void, trigger: HTMLElement | null) => void;
  openContext: (trigger: HTMLElement) => void;
  institutionDecks: LectureInstitutionDecks;
  onDeckBrandingChange: (value: LectureDeckBranding | undefined) => void;
};

export default function LecturePartEditor({ kind, outputActions, part, project, getCurrentProject, index, disabled, update, run, confirm, openContext, institutionDecks, onDeckBrandingChange }: Props) {
  const sourcePlayer = useRef<HTMLVideoElement>(null);
  const outputUrl = useBlobUrl(part.output);
  const captionFile = useMemo(() => lectureCaptionBlob(part), [part]);
  const captionUrl = useBlobUrl(captionFile);
  const downloads = useMemo(() => lectureDownloads(part, index), [part, index]);
  const [showCaptionExport, setShowCaptionExport] = useState(false);
  const captionExport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (showCaptionExport) captionExport.current?.focus(); }, [showCaptionExport]);
  const [progress, setProgress] = useState<number | null>(null);
  const name = partName(part, index);
  const delivery = narrationDelivery(project.narrationDelivery);
  const missingVoices = missingCueVoices(part, project.narrationDelivery);
  const outdatedClips = part.audioMode === "cues" && missingVoices.some((cue) => cue.audio) ? "Regenerate cue voices to use the current delivery." : undefined;
  const blocker = renderBlocker(part) ?? outdatedClips;
  const originalAudioOnly = part.audioMode === "source";
  const narratedDownload = downloads.find((file) => file.kind === "narrated");
  const audioDownload = downloads.find((file) => file.kind === "narration");
  const audioCount = part.cues.filter((cue) => cue.audio && !missingVoices.includes(cue)).length;
  const lastVoiceEnd = Math.max(0, ...part.cues.map((cue) => cue.audio ? Number(cue.start) + cue.audio.duration : 0));
  const silentTail = part.duration - lastVoiceEnd;

  function changeCue(id: string, change: (cue: LectureCue) => LectureCue) {
    update((previous) => changePartCue(previous, id, change));
  }

  function importTake(file: File) {
    run(`Checking ${file.name}`, async (signal) => {
      const take = await audioFromBlob(file, file.name);
      signal.throwIfAborted();
      update((previous) => ({ ...previous, take, audioMode: "take", output: undefined }));
    });
  }

  function saveNarrationExport(fields: Pick<LecturePart, "output" | "narrationWav">) {
    if (part.audioMode === "cues" && !sameLectureNarrationSettings(project, getCurrentProject())) {
      throw new Error("The narration voice or delivery changed. Render again with the current settings.");
    }
    update((previous) => previous.source === part.source && previous.cues === part.cues && previous.take === part.take
      && previous.audioMode === part.audioMode && previous.mixSourceAudio === part.mixSourceAudio ? { ...previous, ...fields } : previous);
  }

  function render() {
    if (originalAudioOnly || blocker) return;
    run(`Rendering ${name}`, async (signal) => {
      const audioContext = new AudioContext();
      setProgress(0);
      try {
        await audioContext.resume();
        const entries = part.audioMode === "take"
          ? [{ start: 0, audio: part.take }]
          : part.cues.map((cue) => ({ start: Number(cue.start), audio: cue.audio }));
        const clips: NarrationClip[] = [];
        for (const { start, audio } of entries) {
          if (!audio) throw new Error("The narration audio is missing.");
          clips.push({ startSec: start, base64: await readBase64(audio.blob), mimeType: audio.blob.type });
          signal.throwIfAborted();
        }
        const mode = part.mixSourceAudio ? "mix" : "replace";
        const output = await renderNarratedVideo(part.source, clips, mode, setProgress, { audioContext, strict: true, signal });
        signal.throwIfAborted();
        if (!output.size) throw new Error("The browser did not produce a video.");
        saveNarrationExport({ output });
      } finally {
        setProgress(null);
        if (audioContext.state !== "closed") await audioContext.close();
      }
    });
  }

  function addCue() {
    const previousEnd = Math.max(0, ...part.cues.map((cue) => Number(cue.end) || 0));
    const atEnd = previousEnd >= part.duration;
    const start = atEnd ? 0 : previousEnd;
    const end = Math.min(part.duration, start + 10);
    update((previous) => ({
      ...previous,
      cues: [...previous.cues, { id: crypto.randomUUID(), start: String(start), end: String(Math.round(end * 1000) / 1000), text: "" }],
      output: previous.audioMode === "cues" ? undefined : previous.output,
    }));
  }

  function prepareNarrationWav() {
    if (wavBlocker) return;
    run(`Preparing narration WAV for ${name}`, async (signal) => {
      const narrationWav = await prepareLectureNarrationWav(part, signal);
      signal.throwIfAborted();
      saveNarrationExport({ narrationWav });
    });
  }

  const wavBlocker = part.audioMode === "cues" ? narrationWavBlocker(part) ?? outdatedClips : undefined;

  const narrationExport = !originalAudioOnly && <Section title="Narration export" id="lecture-export">
    <FormControlLabel label="Mix recording audio with narration"
      control={<Switch checked={part.mixSourceAudio ?? false} disabled={disabled}
        onChange={(_, checked) => update((previous) => ({ ...previous, mixSourceAudio: checked, output: undefined }))} />} />
    <Divider />
    {part.audioMode === "cues" && !blocker && silentTail > 1 && (
      <Alert severity="info">Narration ends {silentTail.toFixed(1)} s before the video ends.</Alert>
    )}
    <Stack direction="row" spacing={1} sx={{ gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 10rem), 1fr))" }}>
      <Button variant="contained" onClick={render} disabled={disabled || Boolean(blocker)}>
        {part.output ? "Render narration again" : "Render narration video"}
      </Button>
      {part.audioMode === "cues" && !part.narrationWav && <Button variant="outlined" onClick={prepareNarrationWav}
        disabled={disabled || Boolean(wavBlocker)}>Prepare narration WAV</Button>}
      {audioDownload && <LectureDownloadButton file={audioDownload}
        label={part.audioMode === "cues" ? outdatedClips ? "Download previous narration WAV" : "Download narration WAV" : "Download narration take"} disabled={disabled} />}
      {narratedDownload && <LectureDownloadButton file={narratedDownload} label={outdatedClips ? "Download previous narrated video" : "Download narrated video"} disabled={disabled} />}
    </Stack>
    <Typography variant="body2" color="text.secondary">Exports as MP4 when supported by this browser, or WebM otherwise.</Typography>
    {blocker && <Typography variant="body2" color="text.secondary">{blocker}</Typography>}
    {!blocker && wavBlocker && <Typography variant="body2" color="text.secondary">{wavBlocker}</Typography>}
    {progress !== null && <LoadingProgress value={progress} aria-label="Rendering video" />}
    {outputUrl && <>
      <Box component="video" src={outputUrl} controls playsInline preload="metadata" aria-label={`${outdatedClips ? "Previous narration" : "Narrated"} preview for ${name}`}
        sx={{ width: "100%", maxHeight: 380, bgcolor: "common.black", borderRadius: 1 }}>
        {captionUrl && <track kind="captions" label="Captions" srcLang="en" src={captionUrl} />}
      </Box>
    </>}
  </Section>;

  if (kind === "captions") return <Stack spacing={2}><LectureCaptions openNarrationExport={() => setShowCaptionExport(true)} outputActions={outputActions} part={part} disabled={disabled} update={update} run={run} confirm={confirm} downloads={downloads} />
    {showCaptionExport && <Box ref={captionExport} tabIndex={-1}>{narrationExport}</Box>}
  </Stack>;
  if (kind === "slides") return <LectureSlideDeckOutput outputActions={outputActions} part={part} project={project} disabled={disabled}
        download={downloads.find((file) => file.kind === "slides")} institutionDecks={institutionDecks} onBrandingChange={onDeckBrandingChange} />;

  return (
    <Stack spacing={2}>
      <Section title="Narration source" id="lecture-recording-audio">
        <LectureRecordingPlayer part={part} index={index} player={sourcePlayer} disabled={disabled} />
        <FormControl component="fieldset" disabled={disabled}>
          <FormLabel component="legend" id="lecture-export-audio-label">Audio for export</FormLabel>
          <RadioGroup row aria-labelledby="lecture-export-audio-label" value={part.audioMode}
            onChange={(_, mode) => {
              if (mode === "source" || mode === "take" || mode === "cues") {
                update((previous) => previous.audioMode === mode ? previous : { ...previous, audioMode: mode, output: undefined });
              }
            }}>
            <FormControlLabel value="source" control={<Radio size="small" />} label="Original audio" />
            <FormControlLabel value="cues" control={<Radio size="small" />} label="Generated narration" />
            <FormControlLabel value="take" control={<Radio size="small" />} label="Imported narration" />
          </RadioGroup>
        </FormControl>
      </Section>

      {part.audioMode === "cues" && <Section title="Narration cues" id="lecture-narration">
        <Stack direction="row" spacing={1} sx={{ gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 10rem), 1fr))" }}>
          <Button variant="contained" disabled={disabled} onClick={(event) => outputActions.draftNarration(event.currentTarget)}>Draft cues</Button>
          <Button variant="outlined" onClick={addCue} disabled={disabled}>Add cue</Button>
          <Button disabled={disabled || !part.cues.some((cue) => cue.text.trim())} onClick={() => run("Copying cue script", async () => {
            await navigator.clipboard.writeText(part.cues.map((cue) => `[${cue.start}–${cue.end} s] ${cue.text.trim()}`).join("\n\n"));
          })}>Copy cue script</Button>
          <Button variant="outlined" disabled={disabled || project.voiceSelectionRequired || !missingVoices.length} onClick={() => outputActions.generateNarration(missingVoices)}>
            Generate missing voices
          </Button>
          <Button onClick={(event) => openContext(event.currentTarget)} aria-haspopup="dialog">
            {project.voiceSelectionRequired ? "Choose replacement voice" : "Voice and guidance"}
          </Button>
        </Stack>
        {part.cues.length > 0 && <Typography variant="body2" color="text.secondary">{audioCount} of {part.cues.length} cues voiced</Typography>}
        {part.cues.map((cue, cueIndex) => {
          const timingError = cueTimingError(cue, part);
          return (
            <Paper key={cue.id} variant="outlined" sx={{ p: 2 }}>
              <Stack spacing={1.5}>
                <Typography component="h4" variant="subtitle2">Cue {cueIndex + 1}</Typography>
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                  <TextField size="small" type="number" label="Start (seconds)" value={cue.start} disabled={disabled}
                    error={Boolean(timingError)} slotProps={{ htmlInput: { min: 0, max: part.duration, step: "any" } }}
                    onChange={(event) => changeCue(cue.id, (previous) => ({ ...previous, start: event.target.value }))} />
                  <TextField size="small" type="number" label="End (seconds)" value={cue.end} disabled={disabled}
                    error={Boolean(timingError)} slotProps={{ htmlInput: { min: 0, max: part.duration, step: "any" } }}
                    onChange={(event) => changeCue(cue.id, (previous) => ({ ...previous, end: event.target.value }))} />
                  <Button disabled={disabled}
                    onClick={() => {
                      const video = sourcePlayer.current;
                      if (!video?.controls) return;
                      video.currentTime = Math.min(part.duration, Math.max(0, Number(cue.start) || 0));
                      video.focus();
                    }}>Seek to cue</Button>
                </Stack>
                {timingError && <Typography variant="body2" color="error">{timingError}</Typography>}
                <TextField fullWidth multiline minRows={2} label="What to say" value={cue.text} disabled={disabled}
                  onChange={(event) => changeCue(cue.id, (previous) => ({ ...previous, text: stripNarrationMarkup(event.target.value), phrases: undefined, audio: undefined }))} />
                <LectureNarrationPhrases cue={cue} cueNumber={cueIndex + 1} source={part.source} delivery={delivery}
                  voiceId={project.voice?.id} voiceSelectionRequired={project.voiceSelectionRequired} disabled={disabled}
                  onChange={(phrases) => changeCue(cue.id, (previous) => ({ ...previous, phrases, text: narrationPhraseText(phrases), audio: undefined }))} />
                {cue.audio && <AudioPlayer blob={cue.audio.blob} label={`${missingVoices.includes(cue) ? "Previous voice" : "Voice"} for cue ${cueIndex + 1}`} />}
                <Stack direction="row" spacing={1}>
                  <Button disabled={disabled || project.voiceSelectionRequired || !cue.text.trim()} onClick={() => outputActions.generateNarration([cue])}>
                    {cue.audio ? "Regenerate voice" : "Generate voice"}
                  </Button>
                  <Button color="error" disabled={disabled} onClick={(event) => {
                    const remove = () => update((previous) => ({
                      ...previous,
                      cues: previous.cues.filter((item) => item.id !== cue.id),
                      output: previous.audioMode === "cues" ? undefined : previous.output,
                    }));
                    if (cue.text || cue.audio) confirm("Remove cue?", `Remove cue ${cueIndex + 1} and its voice from this recording?`, remove, event.currentTarget);
                    else remove();
                  }}>Remove cue</Button>
                </Stack>
              </Stack>
            </Paper>
          );
        })}
      </Section>}
      {part.audioMode === "take" && <Section title="Narration take" id="lecture-narration">
        <UploadButton label={part.take ? "Replace full voice take" : "Import full voice take"}
          accept=".mp3,.m4a,.wav,.aac,.ogg,.opus,.webm,.flac,.mp4" disabled={disabled} onFiles={([file]) => importTake(file)} />
        {part.take && <>
          <Typography variant="body2" color="text.secondary">{part.take.name} · {part.take.duration.toFixed(1)} s audio / {part.duration.toFixed(1)} s video</Typography>
          <AudioPlayer blob={part.take.blob} label={`Imported take for ${name}`} />
          {part.duration - part.take.duration > 1 && (
            <Alert severity="info">Narration ends {(part.duration - part.take.duration).toFixed(1)} s before the video ends.</Alert>
          )}
        </>}
      </Section>}

      {narrationExport}

    </Stack>
  );
}
