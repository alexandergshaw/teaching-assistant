import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { focusLectureSection, lectureSectionScrollMargin } from "./lectureControls";
import { attachLectureScreenPreview } from "./LectureRecordingPlayer";

const source = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

afterEach(() => vi.unstubAllGlobals());

describe("lecture workspace shortcuts", () => {
  it("places recording controls and the selected part before optional disclosures", () => {
    const workspace = source("./LectureVideos.tsx");
    const upload = workspace.indexOf('label="Upload recording video"');
    const cards = workspace.indexOf("<LectureOutputChoices");
    expect(upload).toBeGreaterThan(-1);
    expect(cards).toBeGreaterThan(upload);
    expect(workspace).toContain("renderPartEditor={(kind, part) => <>{taskFeedback}<LecturePartEditor");
    expect(workspace).toContain("announcementEditor={");
    expect(workspace).toContain("watchUrl: event.target.value");
    expect(source("./LecturePartEditor.tsx")).not.toContain("watchUrl");
    const recordingTile = workspace.slice(workspace.indexOf('<Section title="Recordings"'), workspace.indexOf("<LectureOutputChoices"));
    expect(recordingTile).toContain("<RecordingInstitutionPicker");
    expect(recordingTile).toContain("<LectureVoiceManager");
    expect(recordingTile).toContain("<LectureScreenCapture");
    expect(recordingTile).toContain("<LectureRecordingPlayer");
    expect(recordingTile).toContain('onFiles={(files) => addRecordings(files)}');
    expect(recordingTile).toContain('if (projectReady && !work.current) addRecordings([file], hasSystemAudio)');
    expect(recordingTile).toContain('pendingCaptures.current.push({ file, hasSystemAudio })');
    expect(recordingTile.indexOf("<LectureScreenCapture")).toBeLessThan(recordingTile.indexOf("Upload recording video"));
    const player = source("./LectureRecordingPlayer.tsx");
    expect(player).toContain("controls={ready} playsInline");
    expect(player).toContain("ensureFiniteDuration(video, controller.signal).then(finish, finish)");
  });

  it("shows the live display stream in the recording tile and falls back to selected playback", () => {
    const workspace = source("./LectureVideos.tsx");
    const recordingTile = workspace.slice(workspace.indexOf('<Section title="Recordings"'), workspace.indexOf("<LectureOutputChoices"));
    expect(recordingTile).toContain("onPreviewChange={setCaptureStream}");
    expect(workspace).toContain("const screenPreview = active ? captureStream : null;");
    expect(recordingTile).toContain("{(selected || screenPreview) &&");
    expect(recordingTile).toMatch(/screenPreview \? <LectureScreenPreview stream=\{screenPreview\} \/> : selected && <>\s*<LectureRecordingPlayer[\s\S]*label="Part title"[\s\S]*<\/\>\}/);
    expect(source("./LectureRecordingPlayer.tsx")).toContain('autoPlay muted playsInline aria-label="Live preview of your shared screen"');
    expect(source("./LectureScreenCapture.tsx")).toContain('onPreviewChange(next.phase === "recording" ? next.stream : null)');
  });

  it("attaches a muted viewer, ignores playback failure and detaches only its own stream", async () => {
    const first = {} as MediaStream;
    const second = {} as MediaStream;
    const play = vi.fn<() => Promise<void>>();
    const video = { srcObject: null as MediaStream | null, muted: false, play };
    play.mockImplementationOnce(async () => {
      expect(video.muted).toBe(true);
      expect(video.srcObject).toBe(first);
      throw new DOMException("Autoplay was blocked", "NotAllowedError");
    }).mockResolvedValue(undefined);

    const detachFirst = attachLectureScreenPreview(video, first);
    const detachSecond = attachLectureScreenPreview(video, second);
    detachFirst();
    expect(video.srcObject).toBe(second);
    detachSecond();
    expect(video.srcObject).toBeNull();
    expect(play).toHaveBeenCalledTimes(2);
    await expect(play.mock.results[0].value).rejects.toHaveProperty("name", "NotAllowedError");
  });

  it("combines narration and CC beside PowerPoint and announcement actions", () => {
    const choices = source("./LectureOutputChoices.tsx");
    expect(choices).toContain('mode === "captions" ? "Generate captions" : "Generate narration + CC"');
    expect(choices).toContain('mode === "narration" ? actions.narration : mode === "captions" ? actions.captions : actions.narrationAndCaptions');
    expect(choices).toContain('label: "Generate PowerPoint"');
    expect(choices).toContain('action: actions.slides');
    expect(choices).toContain('label: "Draft announcement"');
    expect(choices).toContain('action: draftAnnouncement');
    expect(choices).toContain('output.action(event.currentTarget)');
    expect(choices).toContain('key={output.id}');
    expect(choices).not.toContain('key={output.target}');
    expect(choices).toContain('xs: "minmax(0, 1fr)"');
    expect(choices).toContain('md: "repeat(3, minmax(0, 1fr))"');
    expect(choices).toContain('openEditor(item.id, event.currentTarget)');
    expect(choices).toContain('openContext(event.currentTarget)');
    expect(choices).toContain("Upload PowerPoint exemplar");
    expect(choices).toContain("Upload announcement exemplar");
    expect(choices).toContain('label="Draft for"');
    const workspace = source("./LectureVideos.tsx");
    expect(choices).toContain("renderPartEditor(editor, editedPart)");
    expect(choices).toContain('editor === "narration" ? inputs.narrationPart : editor === "captions" ? inputs.captionPart : selected');
    expect(choices).toContain("trigger={editorTrigger}");
    expect(source("./useLectureOutputInputs.ts")).not.toContain("openSettings");
    expect(workspace).toContain('actions={outputActions}');
    expect(source("./LectureCaptions.tsx")).toContain('outputActions.transcribeCaptions(event.currentTarget)');
    expect(source("./LecturePartEditor.tsx")).toContain('outputActions.draftNarration(event.currentTarget)');
    expect(source("./LectureSlideDeckOutput.tsx")).toContain('onClick={outputActions.slides}');
    expect(source("./LecturePartEditor.tsx")).toContain('id="lecture-recording-audio"');
  });

  it("persists the Video radio selection and one automatic checkbox while retaining independent source controls", () => {
    const choices = source("./LectureOutputChoices.tsx");
    expect(choices).toContain('const mode = project.videoOutputMode ?? "captions"');
    expect(choices).toContain('setVideoOutputMode(event.target.value as LectureVideoOutputMode)');
    expect(choices).toContain('<RadioGroup row aria-labelledby="lecture-video-output-mode" value={mode}');
    expect(choices.match(/<FormControlLabel value="(?:narration|captions|both)"/g)).toHaveLength(3);
    const tiles = choices.slice(choices.indexOf("const outputs ="), choices.indexOf('return <Box component="section"'));
    expect(tiles).toContain('id: "video"');
    expect(tiles).not.toContain('id: "captions"');
    expect(tiles).not.toContain('id: "narration"');
    expect(choices).toContain('checked={Boolean(project.autoGenerate?.[output.id])}');
    expect(choices).toContain('setAutomaticOutput(output.id, checked)');
    expect(choices).toContain('automaticProgress?.outputs[output.id]');
    expect(choices).toContain('actions.narrationBlocker || actions.captionsBlocker');
    expect(choices).toContain('capabilities.filter((item) => item.show)');
    expect(choices).toContain('inputs.upload(item.id, file)');
    expect(choices).toContain('inputs.clear(item.id)');
    expect(choices).toContain('usesNarratedCaptionVideo(item.part)');
    expect(choices).toContain('Download narrated video with CC');
    expect(choices).toContain('Download original video with CC');
  });

  it("targets a focusable section and accounts for the sticky app header", () => {
    const focus = vi.fn();
    const scrollIntoView = vi.fn();
    const getElementById = vi.fn(() => ({ focus, scrollIntoView }));
    vi.stubGlobal("document", { getElementById });
    focusLectureSection("lecture-captions");
    expect(getElementById).toHaveBeenCalledWith("lecture-captions");
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    expect(lectureSectionScrollMargin).toContain("var(--topbar-height");
    expect(lectureSectionScrollMargin).toContain("var(--in-session-banner-height");
    expect(source("./lectureControls.tsx")).toContain("tabIndex={id ? -1 : undefined}");
  });

  it("retains the three persisted audio choices and uses direct download controls", () => {
    const editor = source("./LecturePartEditor.tsx");
    expect(editor).toContain("<RadioGroup");
    expect(editor.match(/<FormControlLabel value="(source|cues|take)"/g)).toHaveLength(3);
    expect(editor).toContain("previous.audioMode === mode ? previous : { ...previous, audioMode: mode, output: undefined }");
    expect(editor.indexOf('id="lecture-export"')).toBeLessThan(editor.indexOf("<LectureCaptions"));
    expect(editor).toContain('"Download narrated video"');
    expect(editor).toContain('"Download previous narrated video"');
    expect(source("./LectureCaptions.tsx")).toContain('label="Download captioned narrated video"');
    expect(source("./LectureSlideDeckOutput.tsx")).toContain('label="Download PowerPoint"');
    expect(source("./LectureDownloads.tsx")).toContain("download={file.fileName}");
  });
});
