"use client";

import { useLayoutEffect, useRef, useState } from "react";
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, CircularProgress, List, ListItemButton, ListItemText, MenuItem, Stack, TextField, Typography,
} from "@mui/material";
import { extractDeckSourceFileAction } from "@/app/actions/deck-source";
import { transcribeLiveAudioAction } from "@/app/actions/live-class";
import { listElevenVoicesAction } from "@/app/actions/media-voice";
import { useSupabase } from "@/context/SupabaseProvider";
import { isOwnerDecision } from "@/lib/access";
import { checkWireBudget } from "@/lib/upload-budget";
import { ModalShell } from "../ui/ModalShell";
import LecturePartEditor, { type RunLectureTask } from "./LecturePartEditor";
import LectureDownloads from "./LectureDownloads";
import LectureScreenCapture from "./LectureScreenCapture";
import LectureRecordingPlayer from "./LectureRecordingPlayer";
import RecordingInstitutionPicker from "./RecordingInstitutionPicker";
import LectureVoiceManager from "./LectureVoiceManager";
import { Section, UploadButton, focusLectureSection, lectureSectionScrollMargin, lectureStickyTop } from "./lectureControls";
import { LECTURE_VIDEO_ACCEPT, partFromVideo, readBase64 } from "./lectureMedia";
import { assignCues, changePartCue, missingCueVoices, partName, removeProjectVoiceReference, type LecturePart, type LectureProject, type LectureVideoOutputMode } from "./lectureProject";
import LectureOutputChoices from "./LectureOutputChoices";
import { useLectureOutputActions } from "./lecture-output-actions";
import { useLectureOutputInputs } from "./useLectureOutputInputs";
import { requestLectureFileDownload } from "./lecture-output-downloads";
import type { LectureDownload } from "./lecture-downloads";
import { runAutomaticLectureOutputs, type LectureAutomaticOutput, type LectureAutomaticProgress } from "./lecture-automatic-outputs";
import { generateLectureAnnouncementOutput, newRecordingOutputTasks } from "./lecture-recording-output-tasks";
import { lectureExemplarError } from "./lecture-output-exemplars";
import { announcementParts, copiedLectureAnnouncement, watchLink } from "./lecture-announcement";
import { draftPartCues, synthesizeCue } from "./lectureWorkflow";
import { useLectureProject } from "./useLectureProject";
import { useLectureInstitutionDecks } from "./useLectureInstitutionDecks";

type Confirmation = { title: string; message: string; action: () => void };
type Voice = { voiceId: string; name: string; category: string };

export default function LectureVideos({ active = true }: { active?: boolean }) {
  const { user, loading, accessDecision } = useSupabase();
  if (loading) return <Typography role="status">Opening narration and caption generation…</Typography>;
  if (!user) return <Alert severity="info">Sign in to open your saved video project.</Alert>;
  return <LectureWorkspace key={user.id} account={user.id} active={active} canManageVoices={isOwnerDecision(accessDecision)} />;
}

function LectureWorkspace({ account, active, canManageVoices }: { account: string; active: boolean; canManageVoices: boolean }) {
  const { project, loading, loadError, saveStatus, update, updatePart, retrySave } = useLectureProject(account);
  const [busy, setBusy] = useState("");
  const announcementScope = project.announcementScope ?? "all";
  const setAnnouncementScope = (scope: string) => update((previous) => ({ ...previous, announcementScope: scope }));
  const [capturing, setCapturing] = useState(false);
  const [automaticProgress, setAutomaticProgress] = useState<LectureAutomaticProgress>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [voices, setVoices] = useState<Voice[] | null>(null);
  const [voiceListError, setVoiceListError] = useState("");
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const confirmationTrigger = useRef<HTMLElement | null>(null);
  const contextFocusPending = useRef(false);
  const viewVisit = useRef(0);
  const voiceSelect = useRef<HTMLDivElement>(null);
  const work = useRef<AbortController | null>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const sourcePlayer = useRef<HTMLVideoElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const hasFeedback = Boolean(busy || error || notice);
  useLayoutEffect(() => () => work.current?.abort(), []);
  useLayoutEffect(() => {
    const root = workspace.current;
    const status = feedback.current;
    if (!root || !status) return;
    const setFeedbackHeight = () => root.style.setProperty("--lecture-feedback-height", `${status.offsetHeight}px`);
    setFeedbackHeight();
    const observer = new ResizeObserver(setFeedbackHeight);
    observer.observe(status);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--lecture-feedback-height");
    };
  }, [hasFeedback]);
  useLayoutEffect(() => {
    if (active) return;
    viewVisit.current++;
    contextFocusPending.current = false;
    workspace.current?.querySelectorAll<HTMLMediaElement>("video, audio").forEach((media) => media.pause());
    queueMicrotask(() => setVoiceMenuOpen(false));
  }, [active]);
  const index = project.parts.findIndex((part) => part.id === project.selectedId);
  const selected = project.parts[index];
  const institutionDecks = useLectureInstitutionDecks(account, active);
  const disabled = Boolean(busy) || capturing;

  const run: RunLectureTask = (label, task) => {
    if (work.current) return;
    const controller = new AbortController();
    work.current = controller;
    setBusy(label);
    setError("");
    setNotice("");
    void (async () => {
      try {
        await task(controller.signal);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "The video task failed. Try again.");
      } finally {
        work.current = null;
        if (!controller.signal.aborted) setBusy("");
      }
    })();
  };

  function confirm(title: string, message: string, action: () => void, trigger: HTMLElement | null) {
    confirmationTrigger.current = trigger;
    setConfirmation({ title, message, action });
  }

  function field<Key extends keyof LectureProject>(key: Key, value: LectureProject[Key]) {
    update((previous) => ({ ...previous, [key]: value }));
  }

  function addRecordings(files: File[], mixSourceAudio = false) {
    run("Reading recordings", async (signal) => {
      setAutomaticProgress(undefined);
      const accepted: LecturePart[] = [];
      const failures: string[] = [];
      for (const file of files) {
        signal.throwIfAborted();
        try {
          const part = await partFromVideo(file);
          accepted.push(mixSourceAudio ? { ...part, mixSourceAudio: true } : part);
        } catch (cause) {
          failures.push(`${file.name}: ${cause instanceof Error ? cause.message : "Could not read the file."}`);
        }
      }
      signal.throwIfAborted();
      const first = accepted[0];
      if (first) {
        let next = project;
        update((previous) => {
          next = { ...previous, parts: [...previous.parts, ...accepted], selectedId: first.id };
          return next;
        });
        if (Object.values(next.autoGenerate ?? {}).some(Boolean)) {
          for (const recording of accepted) {
            signal.throwIfAborted();
            setAutomaticProgress({ recordingId: recording.id, outputs: {} });
            setBusy(`Generating checked outputs for ${recording.title}`);
            const tasks = newRecordingOutputTasks(recording, next, account, signal, update, requestLectureFileDownload);
            await runAutomaticLectureOutputs(next.autoGenerate, tasks, signal, (kind, message) => {
              setAutomaticProgress((previous) => previous?.recordingId === recording.id
                ? { ...previous, outputs: { ...previous.outputs, [kind]: message } } : previous);
            });
          }
        }
      }
      if (failures.length) throw new Error(failures.join("\n"));
    });
  }

  function setAutomaticOutput(kind: LectureAutomaticOutput, checked: boolean) {
    update((previous) => ({ ...previous, autoGenerate: { ...previous.autoGenerate, [kind]: checked } }));
  }

  function setVideoOutputMode(mode: LectureVideoOutputMode) {
    field("videoOutputMode", mode);
  }

  function seekRecording(seconds: number) {
    const player = sourcePlayer.current;
    if (!player?.controls) return;
    player.currentTime = seconds;
    player.scrollIntoView({ block: "nearest" });
    player.focus({ preventScroll: true });
  }

  function addMaterials(files: File[]) {
    run("Reading reference files", async (signal) => {
      const failures: string[] = [];
      for (const file of files) {
        signal.throwIfAborted();
        try {
          const size = checkWireBudget(Math.ceil(file.size / 3) * 4, "This reference file");
          if (!size.ok) throw new Error(size.error ?? "This reference file is too large.");
          const base64 = await readBase64(file);
          signal.throwIfAborted();
          const result = await extractDeckSourceFileAction(file.name, base64);
          signal.throwIfAborted();
          if ("error" in result) throw new Error(result.error);
          update((previous) => ({
            ...previous,
            materialFiles: [...previous.materialFiles, {
              id: crypto.randomUUID(), name: file.name, text: result.materials, truncated: result.receipt.truncated,
            }],
          }));
        } catch (cause) {
          failures.push(`${file.name}: ${cause instanceof Error ? cause.message : "Could not read the file."}`);
        }
      }
      if (failures.length) throw new Error(failures.join("\n"));
    });
  }

  function addSample(file: File, trigger: HTMLInputElement) {
    const transcribe = () => run(`Reading ${file.name}`, async (signal) => {
      const size = checkWireBudget(Math.ceil(file.size / 3) * 4, "This speaking sample");
      if (!size.ok) throw new Error(size.error ?? "This speaking sample is too large.");
      const base64 = await readBase64(file);
      signal.throwIfAborted();
      const result = await transcribeLiveAudioAction(base64, { provider: "gemini" });
      signal.throwIfAborted();
      if ("error" in result) throw new Error(result.error);
      if (!result.text.trim()) throw new Error("No speech was found in this sample. Choose another clip or paste a transcript.");
      field("sample", result.text);
    });
    if (project.sample.trim()) confirm("Replace speaking sample?", "The new transcript will replace the saved speaking sample.", transcribe, trigger);
    else transcribe();
  }

  function loadVoices() {
    const visit = viewVisit.current;
    run("Loading ElevenLabs voices", async (signal) => {
      setVoiceListError("");
      try {
        const result = await listElevenVoicesAction();
        signal.throwIfAborted();
        if ("error" in result) throw new Error(result.error);
        setVoices(result.voices);
        const summary = workspace.current?.querySelector("#lecture-context[aria-expanded='true']");
        if (viewVisit.current === visit && summary?.getClientRects().length) setVoiceMenuOpen(true);
      } catch (cause) {
        if (!signal.aborted) setVoiceListError(cause instanceof Error ? cause.message : "Could not load ElevenLabs voices.");
      }
    });
  }

  function openContext() {
    if (contextOpen && !contextFocusPending.current) {
      focusLectureSection("lecture-context");
      return;
    }
    contextFocusPending.current = true;
    setContextOpen(true);
  }

  function chooseVoice(id: string) {
    const selected = voices?.find((voice) => voice.voiceId === id);
    if (id && !selected) return;
    selectProjectVoice(selected ? { id: selected.voiceId, name: selected.name } : undefined);
  }

  function selectProjectVoice(voice: LectureProject["voice"]) {
    if (!project.voiceSelectionRequired && voice?.id === project.voice?.id) return;
    const change = () => update((previous) => ({
      ...previous,
      voice,
      voiceSelectionRequired: false,
      parts: previous.voiceSelectionRequired ? previous.parts : previous.parts.map((part) => part.cues.some((cue) => cue.audio)
        ? assignCues(part, part.cues.map((cue) => ({ ...cue, audio: undefined }))) : part),
    }));
    if (!project.voiceSelectionRequired && project.parts.some((part) => part.cues.some((cue) => cue.audio))) {
      confirm("Change the narration voice?", "Changing the voice clears the generated cue audio so you can regenerate it with this voice.", change,
        voiceSelect.current?.querySelector<HTMLElement>('[role="combobox"]') ??
        workspace.current?.querySelector<HTMLElement>('#manage-elevenlabs-voices') ?? null);
    } else change();
  }

  function voiceSaved({ id, name, category, available = true }: { id: string; name: string; category: string; available?: boolean }) {
    setVoices((previous) => previous && [
      ...previous.filter((voice) => voice.voiceId !== id),
      ...(available ? [{ voiceId: id, name, category }] : []),
    ]);
    if (project.voice?.id === id && project.voice.name !== name) {
      update((previous) => ({
        ...previous,
        voice: previous.voice?.id === id ? { id, name } : previous.voice,
      }));
    }
  }

  function voiceDeleted(id: string, wasDefault: boolean) {
    setVoices((previous) => previous?.filter((voice) => voice.voiceId !== id) ?? null);
    if (project.voice?.id === id || (!project.voice && wasDefault)) {
      update((previous) => removeProjectVoiceReference(previous, id, wasDefault));
    }
  }

  function draftMissingCues() {
    run("Drafting cues for remaining parts", async (signal) => {
      for (const [partIndex, part] of project.parts.entries()) {
        if (part.audioMode !== "cues" || part.cues.length) continue;
        const cues = await draftPartCues(part, partIndex, project, signal);
        updatePart(part.id, (previous) => assignCues(previous, cues));
      }
    });
  }

  function generateMissingVoices() {
    if (project.voiceSelectionRequired) return;
    run("Generating missing cue voices", async (signal) => {
      for (const part of project.parts) {
        if (part.audioMode !== "cues") continue;
        for (const cue of missingCueVoices(part)) {
          const audio = await synthesizeCue(cue, project.voice?.id, signal);
          updatePart(part.id, (previous) => changePartCue(previous, cue.id, (item) => ({ ...item, audio })));
        }
      }
    });
  }

  function movePart(direction: -1 | 1) {
    update((previous) => {
      const from = previous.parts.findIndex((part) => part.id === previous.selectedId);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= previous.parts.length) return previous;
      const parts = [...previous.parts];
      [parts[from], parts[to]] = [parts[to], parts[from]];
      return { ...previous, parts };
    });
  }

  function removePart(trigger: HTMLElement) {
    if (!selected) return;
    confirm("Remove this recording?", `Remove ${partName(selected, index)}, including its recording, cues, audio, and preview?`, () => {
      update((previous) => {
        const parts = previous.parts.filter((part) => part.id !== selected.id);
        return { ...previous, parts, selectedId: parts[Math.min(index, parts.length - 1)]?.id ?? null };
      });
    }, trigger);
  }

  function draftAnnouncement(trigger: HTMLElement) {
    const draft = () => run("Drafting the announcement", async (signal) => {
      const parts = announcementScope === "selected" ? project.parts.filter((part) => part.id === project.selectedId) : project.parts;
      await generateLectureAnnouncementOutput({ ...project, parts }, signal, setBusy, update, downloadOutput);
    });
    if (project.announcementTitle.trim() || project.announcementBody.trim()) {
      confirm("Replace announcement draft?", "This will replace the current subject and message.", draft, trigger);
    } else draft();
  }

  function addExemplar(file: File, kind: "slides" | "announcement") {
    const error = lectureExemplarError(file, kind);
    if (error) { setError(error); return; }
    if (kind === "slides") { field("slideDeckExemplar", file); return; }
    run("Reading announcement exemplar", async (signal) => {
      let text: string;
      if (/\.docx$/i.test(file.name)) {
        const result = await extractDeckSourceFileAction(file.name, await readBase64(file));
        signal.throwIfAborted();
        if ("error" in result) throw new Error(result.error);
        text = result.materials;
      } else text = await file.text();
      signal.throwIfAborted();
      if (!text.trim()) throw new Error("The announcement exemplar has no readable text.");
      field("announcementExemplar", { name: file.name, text: text.slice(0, 10000) });
    });
  }

  function copyAnnouncement() {
    run("Copying announcement", async (signal) => {
      await navigator.clipboard.writeText(copiedLectureAnnouncement(project));
      signal.throwIfAborted();
      const missing = announcementParts(project).filter((part) => !watchLink(part.watchUrl)).length;
      setNotice(missing ? `Announcement copied. ${missing} watch link(s) missing; add them before sending.` : "Announcement copied.");
    });
  }

  function downloadOutput(file: LectureDownload) {
    requestLectureFileDownload(file);
    setNotice(`${file.label} ready. Download requested; use the tile download link if needed.`);
  }

  const outputInputs = useLectureOutputInputs(project, update, run);
  const outputActions = useLectureOutputActions({ part: selected, captionPart: outputInputs.captionPart, narrationPart: outputInputs.narrationPart,
    commit: outputInputs.commit, download: downloadOutput, index, project, update: updatePart, run, confirm, progress: setBusy, institutionDecks });

  if (loading) return <Typography role="status">Opening your saved project…</Typography>;
  if (loadError) return <Alert severity="error">{loadError}</Alert>;

  return (
    <Stack ref={workspace} spacing={3} sx={{ p: { xs: 1, md: 2 }, minWidth: 0 }}>
      <Box>
        <Typography component="h2" variant="h5">Narration/Caption Generation</Typography>
        <Typography variant="body2" color="text.secondary" role="status" sx={{ mt: 0.5 }}>
          {saveStatus === "saving" ? "Saving project to your account…" : saveStatus === "saved" ? "Project saved to your account" : "Project changes are unsaved"}
        </Typography>
      </Box>
      {saveStatus === "failed" && (
        <Alert severity="error" action={<Button color="inherit" onClick={retrySave}>Retry save</Button>}>
          Could not save the project to your account. Keep the page open until it saves.
        </Alert>
      )}
      {saveStatus === "conflict" && (
        <Alert severity="error" action={<Button color="inherit" disabled={disabled} onClick={(event) => confirm("Load the saved project?", "Reloading will discard the unsaved changes in this tab.", () => window.location.reload(), event.currentTarget)}>Reload</Button>}>
          Another tab or device saved changes to the project. Your edits in this tab are unsaved.
        </Alert>
      )}
      {hasFeedback && <Stack ref={feedback} spacing={0.5} sx={{
        position: "sticky", top: lectureStickyTop, zIndex: 2, maxHeight: "min(40dvh, 280px)", overflowY: "auto",
        "& .MuiAlert-message": { overflowWrap: "anywhere", minWidth: 0 },
      }}>
        {busy && <Alert severity="info" role="status" icon={<CircularProgress size={20} />}>{busy}…</Alert>}
        {error && <Alert severity="error" onClose={() => setError("")} sx={{ whiteSpace: "pre-line" }}>{error}</Alert>}
        {notice && <Alert severity="success" onClose={() => setNotice("")}>{notice}</Alert>}
      </Stack>}

      <Section title="Recordings" id="lecture-recordings">
        <Box sx={{ display: "grid", gap: 2, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", md: selected ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)" } }}>
          <Stack spacing={1} sx={{ minWidth: 0 }}>
            <Stack direction="row" spacing={1} sx={{ gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 10rem), 1fr))" }}>
              <UploadButton label="Upload recording video" accept={LECTURE_VIDEO_ACCEPT} multiple disabled={disabled} onFiles={(files) => addRecordings(files)} />
              <Button onClick={openContext} aria-controls="lecture-context-details">Video context and voice</Button>
            </Stack>
            <RecordingInstitutionPicker account={account} active={active} disabled={disabled || institutionDecks.loading || Boolean(institutionDecks.error)}
              value={project.institutionAcronym ?? project.slideDeckBranding?.acronym ?? ""}
              onChange={(acronym) => update((previous) => {
                const file = institutionDecks.files.find((item) => item.acronym === acronym);
                const branding = previous.slideDeckBranding?.acronym === acronym ? previous.slideDeckBranding
                  : file ? { acronym, fileId: file.id, fileName: file.name } : undefined;
                return { ...previous, institutionAcronym: acronym, slideDeckBranding: branding };
              })} />
            {institutionDecks.error && <Alert severity="warning" action={<Button onClick={institutionDecks.refresh}>Retry</Button>}>{institutionDecks.error}</Alert>}
            {canManageVoices && <LectureVoiceManager active={active} disabled={disabled || Boolean(confirmation)} selectedVoice={project.voice}
              selectionRequired={project.voiceSelectionRequired}
              onSelectVoice={selectProjectVoice} onVoiceSaved={voiceSaved} onVoiceDeleted={voiceDeleted} />}
            <LectureScreenCapture active={active} disabled={Boolean(busy) || Boolean(confirmation)}
              shareSystemAudio={project.shareSystemAudio ?? false}
              onShareSystemAudioChange={(checked) => update((previous) => ({ ...previous, shareSystemAudio: checked }))}
              onCapturingChange={setCapturing} onCaptured={(file, hasSystemAudio) => addRecordings([file], hasSystemAudio)} />
            {project.parts.length > 0 && <>
              <List disablePadding aria-label="Recordings" sx={{ maxHeight: 180, overflowY: "auto" }}>
                {project.parts.map((part, partIndex) => (
                  <ListItemButton key={part.id} selected={part.id === project.selectedId} disabled={disabled}
                    aria-current={part.id === project.selectedId ? "true" : undefined} onClick={() => field("selectedId", part.id)}>
                    <ListItemText primary={`${partIndex + 1}. ${partName(part, partIndex)}`}
                      secondary={`${part.duration.toFixed(1)} s · ${part.output ? "Rendered" : part.cues.length ? `${part.cues.length} cues` : "Recording added"}`} />
                  </ListItemButton>
                ))}
              </List>
              <Stack direction="row" spacing={1} sx={{ gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 10rem), 1fr))" }}>
                <Button disabled={disabled || index < 1} onClick={() => movePart(-1)}>Move part up</Button>
                <Button disabled={disabled || index < 0 || index >= project.parts.length - 1} onClick={() => movePart(1)}>Move part down</Button>
                <Button color="error" disabled={disabled || !selected} onClick={(event) => removePart(event.currentTarget)}>Remove part</Button>
              </Stack>
              {project.parts.length > 1 && <Stack direction="row" spacing={1} sx={{ gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 10rem), 1fr))" }}>
                <Button variant="outlined" disabled={disabled || !project.parts.some((part) => part.audioMode === "cues" && !part.cues.length)} onClick={draftMissingCues}>
                  Draft cues for remaining parts
                </Button>
                <Button variant="outlined" disabled={disabled || project.voiceSelectionRequired || !project.parts.some((part) => part.audioMode === "cues" && missingCueVoices(part).length)} onClick={generateMissingVoices}>
                  Generate missing voices across parts
                </Button>
              </Stack>}
            </>}
          </Stack>
          {selected && <LectureRecordingPlayer key={selected.id} part={selected} index={index} player={sourcePlayer} disabled={disabled} />}
        </Box>
      </Section>

      <LectureOutputChoices project={project} disabled={disabled} actions={outputActions} openContext={openContext} announcementScope={announcementScope}
        inputs={outputInputs} automaticProgress={automaticProgress} setAutomaticOutput={setAutomaticOutput} setVideoOutputMode={setVideoOutputMode}
        setAnnouncementScope={setAnnouncementScope} draftAnnouncement={draftAnnouncement} onSlides={(file) => addExemplar(file, "slides")}
        onAnnouncement={(file) => addExemplar(file, "announcement")} clearSlides={() => field("slideDeckExemplar", undefined)}
        clearAnnouncement={() => field("announcementExemplar", undefined)} />

      {selected && <LecturePartEditor key={selected.id} part={selected} project={project} index={index} disabled={disabled}
        outputActions={outputActions}
        update={(change) => updatePart(selected.id, change)} run={run} confirm={confirm} openContext={openContext} seekRecording={seekRecording}
        institutionDecks={institutionDecks}
        onDeckBrandingChange={(value) => update((previous) => ({ ...previous, slideDeckBranding: value, institutionAcronym: value?.acronym ?? previous.institutionAcronym }))} />}

      <LectureDownloads parts={project.parts} disabled={disabled} />

      <Accordion disableGutters expanded={contextOpen} onChange={(_, expanded) => {
        setContextOpen(expanded);
        if (!expanded) {
          viewVisit.current++;
          contextFocusPending.current = false;
          setVoiceMenuOpen(false);
        }
      }} slotProps={{ transition: { onEntered: () => {
        if (active && contextFocusPending.current) focusLectureSection("lecture-context");
        contextFocusPending.current = false;
      } } }}>
        <AccordionSummary expandIcon={<span aria-hidden="true">+</span>} id="lecture-context" aria-controls="lecture-context-details"
          sx={{ scrollMarginTop: lectureSectionScrollMargin }}>
          <Typography component="span">Video context and voice (optional)</Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Stack spacing={2}>
            {voices ? (
              <TextField ref={voiceSelect} select label="Narration voice" value={project.voiceSelectionRequired ? "__choose__" : project.voice?.id ?? ""} disabled={disabled}
                autoFocus={active && contextOpen && voiceMenuOpen}
                onChange={(event) => chooseVoice(event.target.value)} slotProps={{
                  select: { displayEmpty: true, open: active && contextOpen && !disabled && voiceMenuOpen, onOpen: () => setVoiceMenuOpen(true), onClose: () => setVoiceMenuOpen(false) },
                  inputLabel: { shrink: true },
                }}>
                {project.voiceSelectionRequired && <MenuItem disabled value="__choose__">Choose a replacement voice</MenuItem>}
                <MenuItem value="">Account default</MenuItem>
                {project.voice && !voices.some((voice) => voice.voiceId === project.voice?.id) && (
                  <MenuItem value={project.voice.id}>{project.voice.name} (unavailable)</MenuItem>
                )}
                {voices.map((voice) => <MenuItem key={voice.voiceId} value={voice.voiceId}>{voice.name}{voice.category === "cloned" ? " (cloned)" : ""}</MenuItem>)}
              </TextField>
            ) : <Button variant="outlined" onClick={loadVoices} disabled={disabled} sx={{ justifySelf: "start" }}>
              Choose ElevenLabs voice{project.voice ? ` (${project.voice.name})` : ""}
            </Button>}
            {voiceListError && <Alert severity="error">{voiceListError}</Alert>}
            {project.voiceSelectionRequired && <Alert severity="info">
              Choose a replacement voice before generating more narration. Your existing audio and exports are available.
            </Alert>}
            <TextField label="Project title" value={project.title} disabled={disabled} onChange={(event) => field("title", event.target.value)} />
            <TextField label="What should viewers learn or do?" value={project.goal ?? ""} disabled={disabled}
              onChange={(event) => field("goal", event.target.value)} />
            <TextField fullWidth multiline minRows={3} label="Context and notes" value={project.materials} disabled={disabled}
              placeholder="Describe the audience, workflow, or details to cover."
              onChange={(event) => field("materials", event.target.value)} />
            <UploadButton label="Add reference files" accept=".pptx,.pdf,.docx,.txt,.md,.csv,.html" multiple disabled={disabled} onFiles={addMaterials} />
            {project.materialFiles.map((file) => (
              <Stack key={file.id} direction="row" spacing={1} sx={{ alignItems: "center", justifyContent: "space-between" }}>
                <Typography variant="body2">{file.name}{file.truncated ? " (long file, text shortened)" : ""}</Typography>
                <Button size="small" disabled={disabled} aria-label={`Remove ${file.name}`} onClick={(event) => confirm(
                  "Remove reference file?", `Remove the extracted text from ${file.name}?`,
                  () => update((previous) => ({ ...previous, materialFiles: previous.materialFiles.filter((material) => material.id !== file.id) })),
                  event.currentTarget,
                )}>Remove</Button>
              </Stack>
            ))}
            <TextField fullWidth multiline minRows={2} label="Speaking guidance" placeholder="How should the narration sound?"
              value={project.guidance} disabled={disabled} onChange={(event) => field("guidance", event.target.value)} />
            <TextField fullWidth multiline minRows={2} label="Speaking sample transcript" value={project.sample} disabled={disabled}
              placeholder="Paste a transcript that shows your usual speaking style."
              onChange={(event) => field("sample", event.target.value)} />
            <UploadButton label="Transcribe a short WAV sample" accept=".wav,audio/wav,audio/x-wav" disabled={disabled}
              onFiles={([file], input) => addSample(file, input)} />
          </Stack>
        </AccordionDetails>
      </Accordion>

      <Section title="Student announcement" id="video-announcement">
          <Stack spacing={2}>
            <Button variant="outlined" disabled={disabled || !project.parts.length || (announcementScope === "selected" && !selected)} onClick={(event) => draftAnnouncement(event.currentTarget)} sx={{ justifySelf: "start" }}>Draft announcement</Button>
            <TextField label="Announcement subject" value={project.announcementTitle} disabled={disabled}
              onChange={(event) => field("announcementTitle", event.target.value)} />
            <TextField fullWidth multiline minRows={4} label="Announcement message" value={project.announcementBody} disabled={disabled}
              onChange={(event) => field("announcementBody", event.target.value)} />
            {!!project.announcementIssues?.length && <Alert severity="warning">
              <Stack spacing={0.5}>{project.announcementIssues.map((issue, issueIndex) => <Typography key={issueIndex} variant="body2">
                {issue.timeSec !== undefined ? `${issue.timeSec.toFixed(1)} s: ` : ""}{issue.message}
              </Typography>)}</Stack>
            </Alert>}
            {!!project.announcementEvidence?.length && <Accordion>
              <AccordionSummary>Review recording evidence</AccordionSummary>
              <AccordionDetails><Stack spacing={2}>{project.announcementEvidence.map((recording) => <Box key={recording.recordingId}>
                <Typography variant="subtitle2">{recording.recordingTitle}</Typography>
                {recording.sections.map((section) => <Box key={section.id} sx={{ mt: 1 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{section.title}</Typography>
                  {section.instructions.map((instruction, instructionIndex) => <Typography key={instructionIndex} variant="body2">{instruction}</Typography>)}
                  {section.evidence.map((source, sourceIndex) => <Typography key={sourceIndex} variant="caption" component="p" color="text.secondary">
                    {source.source}{source.timeSec !== undefined ? ` at ${source.timeSec.toFixed(1)} s` : ""}: {source.quote}
                  </Typography>)}
                </Box>)}
              </Box>)}</Stack></AccordionDetails>
            </Accordion>}
            <TextField fullWidth label="Module or lecture resource URL" type="url" value={project.resourceUrl} disabled={disabled}
              error={Boolean(project.resourceUrl.trim() && !watchLink(project.resourceUrl))}
              onChange={(event) => field("resourceUrl", event.target.value)} />
            <TextField fullWidth label="GitHub starter URL" type="url" value={project.starterUrl} disabled={disabled}
              error={Boolean(project.starterUrl.trim() && !watchLink(project.starterUrl))}
              onChange={(event) => field("starterUrl", event.target.value)} />
            {project.parts.map((part, partIndex) => <TextField key={part.id} fullWidth type="url" placeholder="https://"
              label={`Watch link for part ${partIndex + 1}: ${partName(part, partIndex)}`} value={part.watchUrl} disabled={disabled}
              error={Boolean(part.watchUrl.trim() && !watchLink(part.watchUrl))}
              onChange={(event) => updatePart(part.id, (previous) => ({ ...previous, watchUrl: event.target.value }))} />)}
            {!!project.parts.length && <Typography variant="body2" color="text.secondary">
              Copies links for this draft: {announcementParts(project).filter((part) => watchLink(part.watchUrl)).length} of {announcementParts(project).length} watch links added. Missing links are omitted; add them before sending.
            </Typography>}
            <Button variant="contained" disabled={disabled || !project.announcementBody.trim()} onClick={copyAnnouncement} sx={{ justifySelf: "start" }}>Copy announcement</Button>
          </Stack>
      </Section>

      {confirmation && (
        <ModalShell label={confirmation.title} onDismiss={() => setConfirmation(null)}
          restoreFocusRef={confirmationTrigger} contentStyle={{ maxWidth: 480 }}>
          <Stack spacing={2} sx={{ p: 3 }}>
            <Typography component="h3" variant="h6">{confirmation.title}</Typography>
            <Typography>{confirmation.message}</Typography>
            <Stack direction="row" spacing={1} sx={{ justifyContent: "end" }}>
              <Button onClick={() => setConfirmation(null)}>Cancel</Button>
              <Button variant="contained" onClick={() => {
                setConfirmation(null);
                confirmation.action();
              }}>Confirm</Button>
            </Stack>
          </Stack>
        </ModalShell>
      )}
    </Stack>
  );
}
