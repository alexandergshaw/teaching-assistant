import { beforeEach, describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => ({ cookie: vi.fn(), getUser: vi.fn(), account: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: auth.cookie, createServiceClient: vi.fn() }));
vi.mock("@/lib/supabase/app-users", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/supabase/app-users")>(),
  getAppUser: auth.account, ensureAppUser: vi.fn(), ensureAppUserRowExists: vi.fn(),
}));
vi.mock("@/lib/llm", () => ({ callLlm: vi.fn() }));
import { callLlm } from "@/lib/llm";
import { ANNOUNCEMENT_FACT_RULES } from "@/lib/lecture-recording-announcement-facts";
import { ANNOUNCEMENT_EDITOR_RULES } from "@/lib/lecture-recording-announcement-editor";
import { draftLectureRecordingAnnouncementAction, readLectureAnnouncementEvidenceAction } from "./lecture-recording-announcement";
import type { AnnouncementSection } from "@/lib/lecture-recording-announcement";

const section: AnnouncementSection = { id: "reflection", kind: "assignment", title: "Workshop reflection", instructions: ["Submit a 120-180-word reflection and photo."], anchors: ["120-180", "photo"], evidence: [{ source: "notes", quote: "Submit a 120-180-word reflection and photo." }] };
const input = { duration: 12, frames: [], speech: "", notes: section.evidence[0].quote };
const result = (body: unknown) => ({ ok: true as const, text: JSON.stringify(body), finishReason: "STOP" });

beforeEach(() => {
  vi.resetAllMocks();
  auth.getUser.mockResolvedValue({ data: { user: { id: "owner", email: "instructor@example.com" } }, error: null });
  auth.cookie.mockResolvedValue({ auth: { getUser: auth.getUser, mfa: {
    getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }),
  } } });
  auth.account.mockResolvedValue({ id: "owner", email: "instructor@example.com", displayName: null, role: "instructor", status: "active" });
});
describe("recording evidence actions", () => {
  it("reproduces the first live audit loss and retains the frame-zero repository checklist even at the forty-line cap", async () => {
    const files = ["Submit your public GitHub repository URL containing:", "optimization_engine.ipynb", "data/ folder with dataset", "images/ folder with visualizations (5+ images)", "FINAL_RECOMMENDATION.txt", "Updated README.md", "requirements.txt", "Clear commit history"];
    const make = (instructions: string[], frameId: number) => ({ id: "project", kind: "assignment", title: "Final Project Phase 2", instructions, anchors: [instructions[0]], evidence: [{ source: "frame", frameId, quote: `Final Project Phase 2\n${instructions.join("\n")}` }] });
    const audited = Array.from({ length: 40 }, (_, index) => `Rubric detail ${index + 1} describing assessment expectations.`);
    vi.mocked(callLlm).mockImplementation(async (request) => {
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) return result({ facts: [], issues: [] });
      if (request.systemInstruction === ANNOUNCEMENT_EDITOR_RULES) return result({ groups: [] });
      const audit = JSON.stringify(request).includes("Candidate DATA:");
      return result({ sections: [make(audit ? audited : files, audit ? 2 : 1)], issues: [], coverage: [1, 2].map((frameId) => ({ frameId, covered: true })) });
    });
    const evidence = await readLectureAnnouncementEvidenceAction({ duration: 25, speech: "", notes: "", frames: [0, 5.7].map((timeSec) => ({ timeSec, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" })) });
    expect(evidence).not.toHaveProperty("error");
    if ("error" in evidence) throw new Error(evidence.error);
    for (const file of files) expect(evidence.sections.flatMap((section) => section.instructions)).toContain(file);
    expect(evidence.issues.some((issue) => issue.message.includes("initial submission") && issue.message.includes("retained"))).toBe(true);
    expect(evidence.sections[0].evidence.some((item) => item.timeSec === 5.7 && item.quote.includes(audited[39]))).toBe(true);
    const draft = await draftLectureRecordingAnnouncementAction({ sections: evidence.sections });
    for (const file of ["optimization_engine.ipynb", "data/", "images/", "5+ images", "FINAL_RECOMMENDATION.txt", "README.md", "requirements.txt"]) expect(draft).toHaveProperty("message", expect.stringContaining(file));
  });
  it("does not resurrect initial submission claims explicitly rejected by the original-image audit", async () => {
    vi.mocked(callLlm).mockImplementation(async (request) => {
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) return result({ facts: [], issues: [] });
      const audit = JSON.stringify(request).includes("Candidate DATA:");
      const line = audit ? "Review the rubric." : "Submit your public repository URL containing README.md.";
      return result({ sections: [{ id: "project", kind: "assignment", title: "Project", instructions: [line], anchors: [line], evidence: [{ source: "frame", frameId: audit ? 2 : 1, quote: line }] }], issues: audit ? [{ frameId: 1, message: "README.md was not visible; the initial quote was unsupported." }] : [], coverage: [1, 2].map((frameId) => ({ frameId, covered: true })) });
    });
    const evidence = await readLectureAnnouncementEvidenceAction({ duration: 25, speech: "", notes: "", frames: [0, 5.7].map((timeSec) => ({ timeSec, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" })) });
    expect(evidence).not.toHaveProperty("error");
    if ("error" in evidence) throw new Error(evidence.error);
    expect(evidence.sections.flatMap((section) => section.instructions).join(" ")).not.toContain("README.md");
    expect(evidence.issues.some((issue) => issue.message.includes("retained"))).toBe(false);
  });
  it("carries independent declarative source facts into student copy when overview and audit omit them", async () => {
    const checklist = ["Submit a link to your public GitHub repository.", "Upload README.md, app.py and requirements.txt.", "Include the survey completion screenshot.", "Write a 200-300 word reflection.", "1. What did you learn?", "Read the Phase 2 Guide."];
    const facts = [
      { kind: "rubric", quote: "AI: Explainability and Executive Communication", frameId: 1 },
      { kind: "privacy", quote: "Your responses are fully anonymized", frameId: 2 },
      { kind: "participation", quote: "Extra Credit\nfind a virtual or in-person career fair to attend", frameId: 3 },
    ];
    let releaseFacts!: () => void;
    const waitForAudit = new Promise<void>((resolve) => { releaseFacts = resolve; });
    vi.mocked(callLlm).mockImplementation(async (request) => {
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) {
        await waitForAudit;
        return result({ facts, issues: [] });
      }
      if (request.systemInstruction === ANNOUNCEMENT_EDITOR_RULES) {
        const sources = JSON.parse((request.contents[0].parts[0] as { text: string }).text).sources as { id: string; text: string; title: string; kind: string }[];
        return result({ groups: ["submission", "resources", "optional"].map((kind) => ({ kind, items: sources.filter((source) => kind === (source.kind === "assignment" ? "submission" : source.kind === "optional" ? "optional" : "resources")).map((source) => ({ sourceId: source.id })) })) });
      }
      if (JSON.stringify(request).includes("Candidate DATA:")) releaseFacts();
      return result({ sections: [{ id: "submission", kind: "assignment", title: "Submission", instructions: checklist, anchors: ["README.md"], evidence: [{ source: "frame", frameId: 1, quote: `Submission\n${checklist.join("\n")}` }] }], issues: [], coverage: [1, 2, 3].map((frameId) => ({ frameId, covered: true })) });
    });
    const response = await readLectureAnnouncementEvidenceAction({ duration: 25, speech: "", notes: "", frames: [5.1, 13.2, 20.1].map((timeSec) => ({ timeSec, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" })) });
    expect(response).not.toHaveProperty("error");
    if ("error" in response) throw new Error(response.error);
    expect(response.issues).toEqual([]);
    expect(response.sections).toHaveLength(4);
    expect(response.sections.flatMap((row) => row.evidence).map((row) => row.timeSec)).toEqual([5.1, 5.1, 13.2, 20.1]);
    const extractionCalls = vi.mocked(callLlm).mock.calls;
    expect(extractionCalls).toHaveLength(3);
    expect(new Set(extractionCalls.map((call) => call[2]?.deadlineMs)).size).toBe(1);
    expect(extractionCalls.every((call) => call[2] && "beforeDispatch" in call[2] && typeof call[2].beforeDispatch === "function")).toBe(true);
    const draft = await draftLectureRecordingAnnouncementAction({ sections: response.sections, exemplar: "Warm headings for a previous week. Submit an unrelated worksheet." });
    for (const literal of [...checklist, ...facts.map((fact) => fact.quote.replace(/^Extra Credit\n/, ""))]) expect(draft).toHaveProperty("message", expect.stringContaining(literal.replace(/\n+/g, " ")));
    expect(response.sections.flatMap((row) => row.evidence).some((item) => item.quote === facts[2].quote)).toBe(true);
    expect(JSON.stringify(draft)).not.toContain("unrelated worksheet");
  });

  it("extracts and audits concurrent focused windows with stable global frame IDs", async () => {
    const manifests: number[][] = [];
    vi.mocked(callLlm).mockImplementation(async (request) => {
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) return result({ facts: [], issues: [] });
      const metadata = request.contents[0].parts.find((part) => "text" in part && part.text.startsWith('{"speech":'));
      const frames = JSON.parse((metadata as { text: string }).text).capturedFrames as { frameId: number; timeSec: number }[];
      manifests.push(frames.map((frame) => frame.frameId));
      const title = `Topic ${String.fromCharCode(65 + Math.floor((frames[0].frameId - 1) / 8))}`;
      const instruction = "Upload the topic screenshot.";
      return result({ sections: [{ id: "topic", kind: "assignment", title, instructions: [instruction], anchors: ["screenshot"], evidence: [{ source: "frame", frameId: frames[0].frameId, quote: `${title}\n${instruction}` }] }], issues: [], coverage: frames.map((frame) => ({ frameId: frame.frameId, covered: true })) });
    });
    const response = await readLectureAnnouncementEvidenceAction({ duration: 30, speech: "", notes: "", frames: Array.from({ length: 24 }, (_, index) => ({ timeSec: index + 0.123, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" })) });
    expect(callLlm).toHaveBeenCalledTimes(9);
    expect(manifests.filter((ids) => ids[0] === 1)).toHaveLength(2);
    expect(manifests.filter((ids) => ids[0] === 9)).toHaveLength(2);
    expect(manifests.filter((ids) => ids[0] === 17)).toHaveLength(2);
    expect(manifests.every((ids) => ids.length === 8)).toBe(true);
    expect(response).toMatchObject({ sections: [expect.objectContaining({ title: "Topic A", evidence: [expect.objectContaining({ timeSec: 0.123 })] }), expect.objectContaining({ title: "Topic B", evidence: [expect.objectContaining({ timeSec: 8.123 })] }), expect.objectContaining({ title: "Topic C", evidence: [expect.objectContaining({ timeSec: 16.123 })] })], issues: [] });
  });
  it("bounds focused transcription to the five existing windows for a full short recording", async () => {
    const manifests: number[][] = [];
    vi.mocked(callLlm).mockImplementation(async (request) => {
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) {
        const manifest = JSON.parse((request.contents[0].parts[0] as { text: string }).text).capturedFrames as { frameId: number }[];
        manifests.push(manifest.map((frame) => frame.frameId));
        return result({ facts: [], issues: [] });
      }
      const metadata = request.contents[0].parts.find((part) => "text" in part && part.text.startsWith('{"speech":'));
      const manifest = JSON.parse((metadata as { text: string }).text).capturedFrames as { frameId: number }[];
      return result({ sections: [section], issues: [], coverage: manifest.map((frame) => ({ frameId: frame.frameId, covered: true })) });
    });
    const response = await readLectureAnnouncementEvidenceAction({ ...input, duration: 30, frames: Array.from({ length: 36 }, (_, index) => ({ timeSec: index * 0.8, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" })) });
    expect(response).not.toHaveProperty("error");
    expect(manifests.map((ids) => ids.length)).toEqual([8, 8, 8, 8, 4]);
    expect(manifests.flat()).toEqual(Array.from({ length: 36 }, (_, index) => index + 1));
    expect(callLlm).toHaveBeenCalledTimes(15);
  });
  it("keeps supported checklist results and reports focused transcription failures", async () => {
    vi.mocked(callLlm).mockImplementation(async (request) => {
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) throw new Error("timeout");
      return result({ sections: [section], issues: [], coverage: [{ frameId: 1, covered: true }] });
    });
    const response = await readLectureAnnouncementEvidenceAction({ ...input, frames: [{ timeSec: 5, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" }] });
    expect(response).toMatchObject({ sections: [section], issues: [{ timeSec: 5, message: expect.stringContaining("[source-facts]") }] });
  });
  it("rejects evidence that cites a global image not sent in its focused window", async () => {
    vi.mocked(callLlm).mockImplementation(async (request) => {
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) return result({ facts: [], issues: [] });
      const metadata = request.contents[0].parts.find((part) => "text" in part && part.text.startsWith('{"speech":'));
      const frames = JSON.parse((metadata as { text: string }).text).capturedFrames as { frameId: number }[];
      return result({ sections: [{ id: "topic", kind: "assignment", title: "Topic", instructions: ["Upload the screenshot."], anchors: ["screenshot"], evidence: [{ source: "frame", frameId: 9, quote: "Upload the screenshot." }] }], issues: [], coverage: frames.map((frame) => ({ frameId: frame.frameId, covered: true })) });
    });
    const response = await readLectureAnnouncementEvidenceAction({ duration: 30, speech: "", notes: "", frames: Array.from({ length: 16 }, (_, index) => ({ timeSec: index, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" })) });
    expect(response).toMatchObject({ sections: [expect.objectContaining({ evidence: [expect.objectContaining({ timeSec: 8 })] })], issues: expect.arrayContaining([expect.objectContaining({ timeSec: 0, message: expect.stringContaining("[citation]") })]) });
  });
  it("extracts then audits original sources via Gemini with a shared deadline", async () => {
    vi.mocked(callLlm).mockResolvedValueOnce(result({ sections: [section], issues: [] })).mockResolvedValueOnce(result({ sections: [section], issues: [], coverage: [] }));
    expect(await readLectureAnnouncementEvidenceAction(input)).toEqual({ sections: [section], issues: [] });
    expect(callLlm).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(callLlm).mock.calls;
    expect(calls.map((call) => call[1])).toEqual(["gemini", "gemini"]);
    expect(calls[0][2]).toMatchObject({ deadlineMs: (calls[1][2] as { deadlineMs: number }).deadlineMs });
    expect(JSON.stringify(calls[1][0])).toContain(input.notes);
    expect(JSON.stringify(calls[1][0])).toContain("ORIGINAL IMAGES");
  });

  it("does not substitute an unsupported draft when evidence JSON fails", async () => {
    vi.mocked(callLlm).mockResolvedValue({ ok: true, text: "not json" });
    expect(await readLectureAnnouncementEvidenceAction(input)).toHaveProperty("error");
  });
  it("returns actionable validation reasons when no source-native actions survive", async () => {
    const body = { sections: [{ ...section, evidence: [{ source: "notes", quote: "Unprovided quote" }] }], issues: [] };
    vi.mocked(callLlm).mockResolvedValue(result(body));
    const response = await readLectureAnnouncementEvidenceAction(input);
    expect(response).toHaveProperty("error", expect.stringContaining("[evidence]"));
    expect(response).toHaveProperty("error", expect.stringContaining("quote supplied source text"));
  });

  it("repairs malformed initial rows instead of rejecting them before the image audit", async () => {
    vi.mocked(callLlm).mockResolvedValueOnce(result({ sections: [{ ...section, anchors: ["not in evidence"] }], issues: [] })).mockResolvedValueOnce(result({ sections: [section], issues: [], coverage: [] }));
    expect(await readLectureAnnouncementEvidenceAction(input)).toMatchObject({ sections: [section], issues: [expect.objectContaining({ message: expect.stringContaining("[anchor]") })] });
    expect(callLlm).toHaveBeenCalledTimes(2);
  });

  it("retains original timestamped images in repair and reports unresolved screens", async () => {
    const frameInput = { ...input, frames: [{ timeSec: 4.125, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" }] };
    vi.mocked(callLlm).mockImplementation(async (request) => request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES) ? result({ facts: [], issues: [] }) : result({ sections: [section], issues: [], coverage: [{ timeSec: 4.125, covered: false }] }));
    const response = await readLectureAnnouncementEvidenceAction(frameInput);
    expect(response).toMatchObject({ issues: [expect.objectContaining({ timeSec: 4.125 })] });
    const parts = vi.mocked(callLlm).mock.calls[2][0].contents[0].parts;
    expect(parts).toContainEqual({ inlineData: { mimeType: "image/png", data: frameInput.frames[0].base64 } });
    expect(parts).toContainEqual({ text: "Captured recording frame at 4.125 seconds:" });
  });

  it("authenticates before spending and rejects malformed frame input", async () => {
    auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    expect(await readLectureAnnouncementEvidenceAction(input)).toEqual({ error: "Not authorized. Sign in with an approved account." });
    expect(callLlm).not.toHaveBeenCalled();
    auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    expect(await readLectureAnnouncementEvidenceAction({ ...input, frames: [{ timeSec: 5, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" }] })).toHaveProperty("error");
    expect(callLlm).not.toHaveBeenCalled();
    expect(await readLectureAnnouncementEvidenceAction({ ...input, frames: [{ timeSec: 99, base64: "bad" }] })).toHaveProperty("error");
    expect(callLlm).not.toHaveBeenCalled();
  });

  it("blocks a changed owner before returning a draft", async () => {
    auth.getUser.mockResolvedValueOnce({ data: { user: { id: "owner", email: "instructor@example.com" } }, error: null }).mockResolvedValueOnce({ data: { user: { id: "other", email: "other@example.com" } }, error: null });
    vi.mocked(callLlm).mockResolvedValue(result({ tone: "direct" }));
    expect(await draftLectureRecordingAnnouncementAction({ sections: [section] })).toHaveProperty("error");
  });

  it("executes the real guard and denies suspended accounts before model work", async () => {
    auth.account.mockResolvedValue({ id: "owner", email: "instructor@example.com", role: "instructor", status: "suspended" });
    expect(await readLectureAnnouncementEvidenceAction(input)).toEqual({ error: "Not authorized. Sign in with an approved account." });
    expect(await draftLectureRecordingAnnouncementAction({ sections: [section] })).toHaveProperty("error");
    expect(callLlm).not.toHaveBeenCalled();
  });

  it("cannot import facts from an exemplar or model style output", async () => {
    vi.mocked(callLlm).mockResolvedValue(result({ groups: [{ kind: "submission", items: [{ sourceId: "s0_0", quote: section.instructions[0] }] }] }));
    const draft = await draftLectureRecordingAnnouncementAction({ sections: [section], exemplar: "Use the forum by Friday; https://unrelated.example" });
    expect(draft).toHaveProperty("message", expect.stringContaining(section.instructions[0]));
    expect(JSON.stringify(draft)).not.toMatch(/Friday|unrelated|forum/);
  });
  it("repairs a missing concise draft once with a shared deadline and preserves note-only support", async () => {
    vi.mocked(callLlm).mockResolvedValueOnce(result({ groups: [{ kind: "submission", items: [{ sourceId: "s0_0", quote: "Submit" }] }] })).mockResolvedValueOnce(result({ groups: [{ kind: "submission", items: [{ sourceId: "s0_0", quote: section.instructions[0], text: section.instructions[0] }] }] }));
    const draft = await draftLectureRecordingAnnouncementAction({ sections: [section] });
    expect(draft).toHaveProperty("message", expect.stringContaining("120-180"));
    expect(callLlm).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(callLlm).mock.calls;
    expect(calls[0][2]?.deadlineMs).toBe(calls[1][2]?.deadlineMs);
    expect(JSON.stringify(calls[1][0])).toContain("complete source clause");
  });
  it("uses a compact protected-clause fallback without emitting raw steps", async () => {
    vi.mocked(callLlm).mockResolvedValue(result({ groups: "invalid" }));
    expect(await draftLectureRecordingAnnouncementAction({ sections: [section] })).toHaveProperty("message", expect.stringContaining(section.instructions[0]));
    expect(callLlm).toHaveBeenCalledTimes(2);
  });
  it("recovers the observed relationship rejection through compact fallback without changing reviewed evidence", async () => {
    const rubric: AnnouncementSection = { id: "rubric", title: "Assessment rubric", kind: "context", instructions: ["AI: Explainability and Executive Communication", ...Array.from({ length: 30 }, (_, index) => `Excellent: ${index + 1}.5 points for additional e.g. rubric scoring details.`)], anchors: ["AI: Explainability and Executive Communication"], evidence: [{ source: "notes", quote: "AI: Explainability and Executive Communication" }] };
    rubric.evidence[0].quote = rubric.instructions.join("\n");
    const reviewed = [section, rubric];
    const before = structuredClone(reviewed);
    vi.mocked(callLlm).mockResolvedValue(result({ groups: [{ kind: "submission", items: [{ sourceId: "s0_0", quote: section.instructions[0], text: "Send your reflection and photo by Friday." }] }] }));
    const draft = await draftLectureRecordingAnnouncementAction({ sections: reviewed, exemplar: "Review this week's work. Keep the update short." });
    expect(draft).not.toHaveProperty("error");
    expect(draft).toHaveProperty("message", expect.stringContaining("AI: Explainability and Executive Communication"));
    expect(draft).toHaveProperty("message", expect.stringContaining("120-180"));
    expect(draft).toHaveProperty("issues", [expect.objectContaining({ message: expect.stringContaining("fallback") })]);
    expect(JSON.stringify(draft)).not.toMatch(/Friday|Excellent|e\.g\./);
    expect(reviewed).toEqual(before);
    expect(callLlm).toHaveBeenCalledTimes(2);
  });
  it("uses safe source selection without requesting generated prose, and falls back on incomplete model selection", async () => {
    vi.mocked(callLlm).mockResolvedValue(result({ groups: [{ kind: "submission", items: [{ sourceId: "s0_0" }] }] }));
    expect(await draftLectureRecordingAnnouncementAction({ sections: [section] })).toHaveProperty("message", expect.stringContaining(section.instructions[0]));
    expect(vi.mocked(callLlm).mock.calls[0][0].systemInstruction).toContain("Do not generate text");
    vi.mocked(callLlm).mockReset().mockResolvedValue({ ok: true, text: "", finishReason: "MAX_TOKENS" });
    expect(await draftLectureRecordingAnnouncementAction({ sections: [section] })).toHaveProperty("message", expect.stringContaining(section.instructions[0]));
    expect(callLlm).toHaveBeenCalledTimes(1);
  });
  it("returns a saved bounded draft and source-review warning when protected extraction exceeds the copy budget", async () => {
    const make = (id: string, title: string, kind: AnnouncementSection["kind"], instructions: string[]): AnnouncementSection => ({ id, title, kind, instructions, anchors: [instructions[0]], evidence: [{ source: "notes", quote: instructions.join("\n") }] });
    const reviewed = [section,
      make("rubric", "Assessment rubric", "context", ["UX: Interface quality", "DB: Data quality", "AI: Explainability and Executive Communication"]),
      make("privacy", "Privacy and anonymity", "context", ["Your responses are fully anonymized"]),
      make("attendance", "Participation alternatives", "context", ["find a virtual or in-person career fair to attend"]),
      make("files", "Project supporting files", "assignment", Array.from({ length: 25 }, (_, index) => `Include report_${index}.csv with the detailed supporting explanation of all project calculations and the final business recommendation.`)),
    ];
    const before = structuredClone(reviewed);
    vi.mocked(callLlm).mockResolvedValue(result({ groups: [] }));
    const draft = await draftLectureRecordingAnnouncementAction({ sections: reviewed });
    expect(draft).not.toHaveProperty("error");
    if ("error" in draft) throw new Error(draft.error);
    expect(draft.message.split(/\s+/).length).toBeLessThanOrEqual(260);
    expect(draft.message).toContain("AI: Explainability and Executive Communication");
    expect(draft.message).toContain("Your responses are fully anonymized");
    expect(draft.message).toContain("virtual or in-person");
    expect(draft.issues.some((issue) => issue.message.includes("[source-review]"))).toBe(true);
    expect(reviewed).toEqual(before);
    expect(callLlm).toHaveBeenCalledTimes(1);
  });
});
