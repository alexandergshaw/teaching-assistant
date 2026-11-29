import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLectureOutputActions } from "./lecture-output-actions";
import { emptyProject, type LecturePart } from "./lectureProject";
import { lectureCaptionAudioSource, transcribeLectureCaptions } from "./lecture-caption-transcription";
import { buildLectureRecordingDeck } from "./lecture-recording-deck";
import { draftPartCues, synthesizeCue } from "./lectureWorkflow";
import { generateCaptionedLectureVideo, generateNarratedLectureVideo } from "./lecture-output-generation";
vi.mock("./lecture-output-generation", () => ({ generateCaptionedLectureVideo: vi.fn(), generateNarratedLectureVideo: vi.fn() }));
vi.mock("./lecture-output-downloads", () => ({ requestLectureFileDownload: vi.fn() }));

vi.mock("./lecture-caption-transcription", () => ({ lectureCaptionAudioSource: vi.fn(), transcribeLectureCaptions: vi.fn() }));
vi.mock("./lecture-recording-deck", () => ({ buildLectureRecordingDeck: vi.fn(), lectureSlideDeckBlocker: vi.fn() }));
vi.mock("./lectureWorkflow", () => ({ draftPartCues: vi.fn(), synthesizeCue: vi.fn() }));
const cue = { id: "cue", start: "0", end: "2", text: "Explain the screen" };
const part: LecturePart = { id: "selected", title: "Recording", focus: "", source: new File(["video"], "recording.webm"), duration: 12, cues: [], audioMode: "source", watchUrl: "" };
const institutionDecks = { account: "account", loading: false, error: "", files: [], refresh: vi.fn() };

function setup(overrides: Partial<Parameters<typeof createLectureOutputActions>[0]> = {}) {
  let current = overrides.part ?? part;
  let task: ((signal: AbortSignal) => Promise<void>) | undefined;
  let approved: (() => void) | undefined;
  const confirm = vi.fn((_title: string, _message: string, action: () => void, trigger: HTMLElement | null) => { void trigger; approved = action; });
  const run = vi.fn((_label: string, action: (signal: AbortSignal) => Promise<void>) => { task = action; });
  const update = vi.fn((_id: string, change: (part: LecturePart) => LecturePart) => { current = change(current); });
  const download = vi.fn();
  const actions = createLectureOutputActions({ download, part, index: 0, project: { ...emptyProject(), parts: [part] }, update, run, confirm, progress: vi.fn(), institutionDecks, ...overrides });
  return { actions, run, confirm, update, download, approve: () => approved?.(), execute: (signal = new AbortController().signal) => task?.(signal), current: () => current };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(generateCaptionedLectureVideo).mockImplementation(async (part) => ({ ...part, captions: { mode: "custom", custom: [cue] }, captionedOriginal: new Blob(["captioned"], { type: "video/webm" }) }));
  vi.mocked(generateNarratedLectureVideo).mockImplementation(async (part) => ({ ...part, audioMode: "cues", cues: part.cues.length ? part.cues : [cue], output: new Blob(["narrated"], { type: "video/mp4" }) }));
  vi.mocked(lectureCaptionAudioSource).mockReturnValue({ blob: part.source, duration: part.duration, kind: "video" });
  vi.mocked(transcribeLectureCaptions).mockResolvedValue([cue]);
  vi.mocked(draftPartCues).mockResolvedValue([cue]);
  vi.mocked(buildLectureRecordingDeck).mockResolvedValue({ blob: new Blob(["deck"]), title: "Recording deck", warnings: [] });
});
describe("direct recording output actions", () => {
  it("renders and requests download for top captions even when manual transcription has no current audio mix", async () => {
    vi.mocked(lectureCaptionAudioSource).mockReturnValue(undefined);
    const io = setup(); io.actions.captions({} as HTMLElement); await io.execute();
    expect(generateCaptionedLectureVideo).toHaveBeenCalledWith(part, expect.any(AbortSignal), expect.any(Function));
    expect(io.current().captionedOriginal?.size).toBeGreaterThan(0);
    expect(io.download).toHaveBeenCalledWith(expect.objectContaining({ kind: "captioned-original", fileName: expect.stringMatching(/\.webm$/) }));
  });
  it("renders and downloads the independent narration input without using the caption or main source", async () => {
    const narrationPart = { ...part, id: "narration-upload", source: new File(["separate"], "different.mp4") };
    const commit = vi.fn(); const io = setup({ narrationPart, commit });
    io.actions.narration({} as HTMLElement); await io.execute();
    expect(vi.mocked(generateNarratedLectureVideo).mock.calls[0][0]).toBe(narrationPart);
    expect(commit).toHaveBeenCalledWith("narration", narrationPart, expect.objectContaining({ source: narrationPart.source }));
    expect(io.update).not.toHaveBeenCalled();
    expect(io.download).toHaveBeenCalledWith(expect.objectContaining({ kind: "narrated", fileName: expect.stringMatching(/\.mp4$/) }));
  });
  it("saves advanced edits to their independent inputs while retaining the main selection", async () => {
    const narrationPart = { ...part, id: "voice-upload" };
    const captionPart = { ...part, id: "cc-upload" };
    const project = { ...emptyProject(), selectedId: part.id, parts: [part, captionPart, narrationPart] };
    const io = setup({ narrationPart, captionPart, project });
    io.actions.draftNarration({} as HTMLElement);
    await io.execute();
    expect(draftPartCues).toHaveBeenCalledWith(narrationPart, 2, project, expect.any(AbortSignal));
    expect(io.update).toHaveBeenLastCalledWith(narrationPart.id, expect.any(Function));
    io.actions.generateNarration([cue]);
    await io.execute();
    expect(io.update).toHaveBeenLastCalledWith(narrationPart.id, expect.any(Function));
    io.actions.transcribeCaptions({} as HTMLElement);
    await io.execute();
    expect(lectureCaptionAudioSource).toHaveBeenCalledWith(captionPart);
    expect(io.update).toHaveBeenLastCalledWith(captionPart.id, expect.any(Function));
    expect(project.selectedId).toBe(part.id);
  });
  it("does not request download or overwrite a prior output when the target changed before commit", async () => {
    const io = setup({ commit: vi.fn(() => false) }); io.actions.narration({} as HTMLElement);
    await expect(io.execute()).rejects.toThrow("source changed");
    expect(io.download).not.toHaveBeenCalled(); expect(io.update).not.toHaveBeenCalled();
  });
  it("starts transcription on the first activation and saves editable custom captions to the selected part", async () => {
    const io = setup();
    io.actions.transcribeCaptions({} as HTMLElement);
    expect(io.run).toHaveBeenCalledOnce();
    await io.execute();
    expect(transcribeLectureCaptions).toHaveBeenCalledOnce();
    expect(io.update).toHaveBeenCalledWith("selected", expect.any(Function));
    expect(io.current().captions).toEqual({ mode: "custom", custom: [cue] });
  });
  it("retains custom caption replacement confirmation and its actual button trigger", async () => {
    const io = setup({ part: { ...part, captions: { mode: "custom", custom: [cue] } } });
    const trigger = {} as HTMLElement;
    io.actions.transcribeCaptions(trigger);
    expect(io.run).not.toHaveBeenCalled();
    expect(io.confirm).toHaveBeenCalledWith("Replace custom captions?", expect.any(String), expect.any(Function), trigger);
    io.approve(); await io.execute();
    expect(transcribeLectureCaptions).toHaveBeenCalledOnce();
  });
  it("drafts narration directly from source mode while retaining the selected voice and switching mode coherently", async () => {
    const project = { ...emptyProject(), parts: [part], voice: { id: "my-voice", name: "My voice" } };
    const io = setup({ project, part: { ...part, audioMode: "take", output: new Blob(["old render"]) } });
    io.actions.draftNarration({} as HTMLElement);
    expect(io.run).toHaveBeenCalledOnce(); await io.execute();
    expect(draftPartCues).toHaveBeenCalledWith(expect.anything(), 0, project, expect.any(AbortSignal));
    expect(io.current()).toMatchObject({ audioMode: "cues", cues: [cue], output: undefined });
    expect(project.voice?.id).toBe("my-voice");
  });
  it("confirms before replacing existing narration cues", () => {
    const io = setup({ part: { ...part, cues: [cue] } });
    const trigger = {} as HTMLElement;
    io.actions.draftNarration(trigger);
    expect(io.run).not.toHaveBeenCalled();
    expect(io.confirm).toHaveBeenCalledWith("Replace cue draft?", expect.any(String), expect.any(Function), trigger);
    io.approve(); expect(io.run).toHaveBeenCalledOnce();
  });
  it("advances an existing script to narration audio without replacing its cues", async () => {
    const voice = { blob: new Blob(["voice"]), duration: 2, name: "Voice" };
    vi.mocked(synthesizeCue).mockResolvedValue(voice);
    const voiced = { ...cue, id: "voiced", audio: voice };
    const io = setup({ part: { ...part, cues: [voiced, cue] } });
    io.actions.generateNarration([cue]);
    expect(io.confirm).not.toHaveBeenCalled();
    await io.execute();
    expect(draftPartCues).not.toHaveBeenCalled();
    expect(synthesizeCue).toHaveBeenCalledExactlyOnceWith(cue, undefined, expect.any(AbortSignal), { mode: "natural" });
    expect(io.current().cues).toEqual([voiced, { ...cue, audio: voice }]);
    expect(io.current().audioMode).toBe("cues");
  });
  it("requires a new voice choice before generating narration", () => {
    const io = setup({ part: { ...part, cues: [cue] }, project: { ...emptyProject(), voiceSelectionRequired: true } });
    io.actions.narration({} as HTMLElement);
    expect(io.actions.narrationBlocker).toContain("Choose a narration voice");
    expect(io.run).not.toHaveBeenCalled();
  });

  it("does not commit voice audio after the chosen voice or delivery changes", async () => {
    const recording: LecturePart = { ...part, cues: [cue], audioMode: "cues" };
    const initial = { ...emptyProject(), parts: [recording], voice: { id: "voice-a", name: "Instructor" } };
    let current = initial;
    const pending = Promise.withResolvers<{ blob: Blob; duration: number; name: string }>();
    vi.mocked(synthesizeCue).mockReturnValue(pending.promise);
    const io = setup({ part: recording, project: initial, getCurrentProject: () => current });
    io.actions.generateNarration([cue]);
    const result = io.execute();
    current = { ...initial, voice: { id: "voice-b", name: "New instructor" }, narrationDelivery: { mode: "neutral" } };
    pending.resolve({ blob: new Blob(["stale voice"]), duration: 2, name: "Voice" });
    await expect(result).rejects.toThrow("voice or delivery changed");
    expect(io.update).not.toHaveBeenCalled();
  });
  it("reactivates saved generated audio from source mode without replacing or synthesizing cues", async () => {
    const audio = { blob: new Blob(["voice"]), duration: 2, name: "Voice" };
    const saved = { ...cue, audio };
    const io = setup({ part: { ...part, audioMode: "source", cues: [saved] } });
    expect(io.actions.narrationLabel).toBe("Generate narration");
    io.actions.narration({} as HTMLElement); await io.execute();
    expect(io.confirm).not.toHaveBeenCalled(); expect(synthesizeCue).not.toHaveBeenCalled();
    expect(io.current()).toMatchObject({ audioMode: "cues", cues: [saved] });
  });
  it("offers drafting for blank cue rows and confirms their replacement", () => {
    const io = setup({ part: { ...part, cues: [{ ...cue, text: " " }] } });
    expect(io.actions.narrationLabel).toBe("Draft narration");
    expect(io.actions.narrationBlocker).toBeUndefined();
    io.actions.narration({} as HTMLElement);
    expect(io.confirm).toHaveBeenCalledOnce(); expect(io.run).not.toHaveBeenCalled();
    io.approve(); expect(io.run).toHaveBeenCalledOnce();
  });
  it("generates the selected part PowerPoint with current project and account", async () => {
    const io = setup(); io.actions.slides(); await io.execute();
    expect(buildLectureRecordingDeck).toHaveBeenCalledWith(part, 0, expect.objectContaining({ parts: [part] }), expect.any(AbortSignal), expect.any(Function), undefined, "account");
    expect(io.current().slideDeck?.title).toBe("Recording deck");
  });
  it("blocks missing institution templates, but lets a project exemplar take precedence", () => {
    const project = { ...emptyProject(), slideDeckBranding: { acronym: "School", fileId: "missing", fileName: "School.pptx" } };
    const blocked = setup({ project }); blocked.actions.slides();
    expect(blocked.actions.slidesBlocker).toBeTruthy(); expect(blocked.run).not.toHaveBeenCalled();
    const exemplar = setup({ project: { ...project, slideDeckExemplar: new File(["pptx"], "example.pptx") } });
    exemplar.actions.slides(); expect(exemplar.run).toHaveBeenCalledOnce();
  });
  it("does not write results from an aborted task", async () => {
    const io = setup(); io.actions.narration({} as HTMLElement);
    const controller = new AbortController(); controller.abort();
    await expect(io.execute(controller.signal)).rejects.toThrow();
    expect(io.update).not.toHaveBeenCalled();
  });
  it("explains unavailable caption audio without starting a task", () => {
    vi.mocked(lectureCaptionAudioSource).mockReturnValue(undefined);
    const io = setup(); io.actions.transcribeCaptions({} as HTMLElement);
    expect(io.actions.captionsBlocker).toBeUndefined(); expect(io.run).not.toHaveBeenCalled();
  });
  it.each(["captions", "slides"] as const)("keeps %s progress during its run and ignores callbacks after completion", async (kind) => {
    let late: (message: string) => void = () => {};
    vi.mocked(transcribeLectureCaptions).mockImplementation(async (_audio, _signal, report) => { late = report; report("Reading captions"); return [cue]; });
    vi.mocked(buildLectureRecordingDeck).mockImplementation(async (_part, _index, _project, _signal, report) => { late = report; report("Reading slides"); return { blob: new Blob(["deck"]), title: "Deck", warnings: [] }; });
    const progress = vi.fn(); const io = setup({ progress });
    if (kind === "captions") io.actions.transcribeCaptions({} as HTMLElement); else io.actions.slides();
    await io.execute();
    expect(progress).toHaveBeenCalledWith(`Reading ${kind}`);
    late("Late progress");
    expect(progress).toHaveBeenCalledOnce();
  });
  it.each(["captions", "slides"] as const)("ignores %s callbacks and results after abort", async (kind) => {
    const controller = new AbortController();
    vi.mocked(transcribeLectureCaptions).mockImplementation(async (_audio, _signal, report) => { controller.abort(); report("Cancelled captions"); return [cue]; });
    vi.mocked(buildLectureRecordingDeck).mockImplementation(async (_part, _index, _project, _signal, report) => { controller.abort(); report("Cancelled slides"); return { blob: new Blob(["deck"]), title: "Deck", warnings: [] }; });
    const progress = vi.fn(); const io = setup({ progress });
    if (kind === "captions") io.actions.transcribeCaptions({} as HTMLElement); else io.actions.slides();
    await expect(io.execute(controller.signal)).rejects.toThrow();
    expect(progress).not.toHaveBeenCalled(); expect(io.update).not.toHaveBeenCalled();
  });
});
