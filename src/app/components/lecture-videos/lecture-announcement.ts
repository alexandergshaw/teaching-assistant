import { requestLectureOutput, type LectureOutputArgs } from "@/lib/lecture-output-transport";
import type { AnnouncementIssue, AnnouncementSection } from "@/lib/lecture-recording-announcement";
import { extractVideoFrames } from "@/lib/narrate-video";
import { announcementFrameLimit } from "@/lib/announcement-frame-selection";
import { transcribeLectureRecordingSpeech } from "./lecture-caption-transcription";
import { lectureSlideDeckBlocker } from "./lecture-recording-deck";
import { withBlobUrl } from "./lectureMedia";
import { partName, type LecturePart, type LectureProject } from "./lectureProject";

const browserEvidence = (signal: AbortSignal) => ({
  speech: transcribeLectureRecordingSpeech,
  frames: (part: LecturePart, signal: AbortSignal) => withBlobUrl(part.source, async (url) =>
    (await extractVideoFrames(url, announcementFrameLimit(part.duration), { signal, timestampNotes: part.focus.slice(0, 4000), profile: "announcement" })).frames),
  read: (input: LectureOutputArgs["evidence"][0]) => requestLectureOutput("evidence", [input], signal),
  draft: (input: LectureOutputArgs["announcement"][0]) => requestLectureOutput("announcement", [input], signal),
});

export type LectureAnnouncementEvidence = { recordingId: string; recordingTitle: string; sections: AnnouncementSection[] };

export async function buildLectureAnnouncement(project: LectureProject, signal: AbortSignal,
  progress: (value: string) => void, runtime = browserEvidence(signal)) {
  if (!project.parts.length) throw new Error("Add a recording before drafting an announcement.");
  if (project.parts.length > 24) throw new Error("Choose fewer recordings for one announcement (up to 24).");
  const issues: AnnouncementIssue[] = [];
  const evidence: LectureAnnouncementEvidence[] = [];
  const textBudget = Math.min(20000, Math.floor(24000 / project.parts.length));
  for (const [index, part] of project.parts.entries()) {
    signal.throwIfAborted();
    const name = partName(part, index);
    const report = (message: string, timeSec?: number) => issues.push({ message: `${name}: ${message}`, ...(timeSec !== undefined ? { timeSec } : {}) });
    const blocker = lectureSlideDeckBlocker(part);
    const cues = part.captions?.mode === "custom" && part.captions.custom?.length ? part.captions.custom : part.audioMode === "cues" ? part.cues : [];
    let speech = cues.filter((cue) => cue.text.trim()).map((cue) => `[${cue.start}-${cue.end} s] ${cue.text.trim()}`).join("\n");
    let frames: LectureOutputArgs["evidence"][0]["frames"] = [];
    progress(`Reading screens and speech for ${name}…`);
    if (blocker) report("Automatic recording read unavailable. Add captions or instructor notes for this recording.");
    else {
      const readSignal = AbortSignal.any([signal, AbortSignal.timeout(240000)]);
      const [visual, audible] = await Promise.allSettled([
        runtime.frames(part, readSignal),
        speech.trim() ? Promise.resolve({ text: speech, truncated: false }) : runtime.speech(part, readSignal, progress),
      ]);
      signal.throwIfAborted();
      if (visual.status === "fulfilled") frames = visual.value;
      if (!frames.length) report("Screens could not be read; review the draft against the recording.");
      if (audible.status === "fulfilled") {
        speech = audible.value.text;
        if (audible.value.truncated) report("Speech was shortened; review for omitted instructions.");
      } else report("Audio could not be transcribed; visible screens and supplied notes were used.");
    }
    if (speech.length > textBudget || part.focus.length > textBudget) report("Source text was shortened; review for omitted instructions.");
    if (frames.length) report("Screens were sampled; review for content between samples.");
    if (!frames.length && !speech.trim() && !part.focus.trim()) { report("No spoken or visible content could be read."); continue; }
    if (!frames.length && !speech.trim()) report("Instructor notes only; recorded content was unavailable.");
    const result = await runtime.read({ frames, speech: speech.slice(0, textBudget), notes: part.focus.slice(0, textBudget), duration: part.duration }).catch((error: unknown) => ({ error: error instanceof Error ? error.message : "Recording analysis failed." }));
    signal.throwIfAborted();
    if ("error" in result) { report(result.error); continue; }
    result.issues.forEach((issue) => report(issue.message, issue.timeSec));
    if (!result.sections.length) report("No readable announcement instructions were identified. Review this recording before sending.");
    evidence.push({ recordingId: part.id, recordingTitle: name, sections: result.sections.map((section, sectionIndex) => ({ ...section, id: `part_${index}_section_${sectionIndex}` })) });
  }
  try {
    if (!evidence.some((item) => item.sections.length)) throw new Error("Recording details were unavailable.");
    if (evidence.reduce((count, item) => count + item.sections.length, 0) > 40) throw new Error("These recordings contain more than 40 announcement sections. Draft for the selected recording or choose fewer recordings.");
    progress("Drafting the announcement…");
    const result = await runtime.draft({ sections: evidence.flatMap((item) => item.sections), exemplar: project.announcementExemplar?.text, ...(project.revisionInstructions && { instructions: project.revisionInstructions }) });
    signal.throwIfAborted();
    if ("error" in result) throw new Error(result.error);
    if (!result.message.trim()) throw new Error("The draft was empty. Review the recording evidence and try again.");
    return { ...result, issues: [...issues, ...result.issues], evidence, partIds: project.parts.map((part) => part.id) };
  } catch (error) {
    signal.throwIfAborted();
    const titles = project.parts.map((part, index) => partName(part, index));
    const sections = evidence.flatMap((item) => item.sections);
    const title = sections[0]?.title || titles[0];
    const intro = titles.length === 1 ? `Please take a look at “${titles[0]}”.` : `Please review these recordings: ${titles.join(", ")}.`;
    const details = sections.map((section) => [section.title, ...section.instructions].join("\n"));
    issues.push({ message: `Review before sharing. ${error instanceof Error ? error.message : "Announcement generation failed."} This draft uses the available recording details.` });
    return { title, message: ["Hi everyone,", intro, ...details].join("\n\n"), issues, evidence, partIds: project.parts.map((part) => part.id) };
  }
}

export function watchLink(value: string): string {
  try {
    const url = new URL(value.trim());
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".") ? value.trim() : "";
  } catch { return ""; }
}

export function announcementParts(project: LectureProject) {
  return project.announcementPartIds ? project.announcementPartIds.flatMap((id) => project.parts.filter((part) => part.id === id)) : project.parts;
}

export function copiedLectureAnnouncement(project: LectureProject): string {
  const links = announcementParts(project).flatMap((part) => watchLink(part.watchUrl) ? [`${partName(part, project.parts.indexOf(part))} — ${watchLink(part.watchUrl)}`] : []);
  return [project.announcementTitle.trim(), project.announcementBody.trim(),
    links.length === 1 ? `Watch: ${links[0]}` : links.length ? `Watch in this order:\n${links.map((link, index) => `${index + 1}. ${link}`).join("\n")}` : "",
    watchLink(project.resourceUrl) && `Module or lecture resource: ${watchLink(project.resourceUrl)}`,
    watchLink(project.starterUrl) && `GitHub starter: ${watchLink(project.starterUrl)}`,
  ].filter(Boolean).join("\n\n");
}
