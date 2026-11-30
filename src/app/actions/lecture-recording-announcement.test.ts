import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
const auth = vi.hoisted(() => ({ cookie: vi.fn(), getUser: vi.fn(), account: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: auth.cookie, createServiceClient: vi.fn() }));
vi.mock("@/lib/supabase/app-users", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/supabase/app-users")>(),
  getAppUser: auth.account, ensureAppUser: vi.fn(), ensureAppUserRowExists: vi.fn(),
}));
vi.mock("@/lib/llm", () => ({ callLlm: vi.fn() }));
import { callLlm } from "@/lib/llm";
import { POST } from "@/app/api/lecture-output/route";
import { ANNOUNCEMENT_FACT_RULES } from "@/lib/lecture-recording-announcement-facts";
import { ANNOUNCEMENT_EDITOR_RULES, ANNOUNCEMENT_REVIEW_RULES } from "@/lib/lecture-recording-announcement-editor";
import { draftLectureRecordingAnnouncementAction, readLectureAnnouncementEvidenceAction } from "./lecture-recording-announcement";
import type { AnnouncementSection } from "@/lib/lecture-recording-announcement";

const section: AnnouncementSection = { id: "reflection", kind: "assignment", title: "Workshop reflection", instructions: ["Submit a 120-180-word reflection and photo."], anchors: ["120-180", "photo"], evidence: [{ source: "notes", quote: "Submit a 120-180-word reflection and photo." }] };
const input = { duration: 12, frames: [], speech: "", notes: section.evidence[0].quote };
const result = (body: unknown) => ({ ok: true as const, text: JSON.stringify(body), finishReason: "STOP" });
function focusedResult(request: Parameters<typeof callLlm>[0], body: Record<string, unknown>) {
  const manifest = JSON.parse((request.contents[0].parts[0] as { text: string }).text).capturedFrames as { frameId: number }[];
  return result({ ...body, participationScreens: body.participationScreens ?? manifest.map(({ frameId }) => ({ frameId, status: "none" })), minimumScreens: body.minimumScreens ?? manifest.map(({ frameId }) => ({ frameId, quotes: [] })) });
}
const acceptedReview = { grounded: true, styleMatched: true, conceptFirst: true, essentialFactsPreserved: true, issues: [] };
async function positiveReview(request: Parameters<typeof callLlm>[0]) {
  const { claimUnits, claimSources } = JSON.parse((request.contents[0].parts[2] as {text:string}).text).candidateData as {
    claimUnits: {id:number;text:string}[]; claimSources: {id:number;text:string}[];
  };
  const claimAudit = claimUnits.map(({id,text}) => {
    const words = new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g));
    const evidence = claimSources.map(source => ({source, score:(source.text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter(word => words.has(word)).length}))
      .filter(item=>item.score).sort((a,b)=>b.score-a.score).slice(0,8);
    return { id, kind:evidence.length ? "courseFact" : "teaching", proof:evidence.map(({source})=>({ source:source.id,quote:source.text.slice(0,500) })) };
  });
  return result({...acceptedReview,claimAudit:Object.fromEntries(claimAudit.map(({id,...entry})=>["c"+id,entry]))});
}
const concept = "Understanding your work means connecting evidence with careful reasoning, so another person can see why your conclusion is useful.";
function writtenFromRequest(request: Parameters<typeof callLlm>[0]) {
  const evidence = JSON.parse((request.contents[0].parts[0] as { text: string }).text).recordingEvidence;
  const style = JSON.parse((request.contents[0].parts[1] as { text: string }).text).styleDataOnly.profile;
  const selected = evidence.sources.slice(0, 12) as { id: string; text: string }[];
  const heading = style.headingLevel ? `${"#".repeat(style.headingLevel)} ${style.headingEmoji ? `${style.emojis[1] ?? style.emojis[0]} ` : ""}Put the ideas into practice\n\n` : "";
  return { title: `${style.subjectEmoji ? `${style.emojis[0]} ` : ""}From ideas to useful action`, message: `${style.greeting ? "Hi everyone,\n\n" : ""}${concept}\n\n${heading}${selected.map((source) => source.text.replace(/\n+/g, " ")).join(" ")}`, evidenceIds: selected.map((source) => source.id) };
}

beforeEach(() => {
  vi.resetAllMocks();
  auth.getUser.mockResolvedValue({ data: { user: { id: "owner", email: "instructor@example.com" } }, error: null });
  auth.cookie.mockResolvedValue({ auth: { getUser: auth.getUser, mfa: {
    getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }),
  } } });
  auth.account.mockResolvedValue({ id: "owner", email: "instructor@example.com", displayName: null, role: "instructor", status: "active" });
});
describe("recording evidence actions", () => {
  it("carries independent image observations through a corrective authoring turn before review", async () => {
    const reading = { frameId: 1, xAxis: "Distance (km)", yAxis: "Count", points: [[1,2],[2,4],[3,6],[4,8]] };
    const good = "The count rises with distance. For example, the observed point (2, 4) links two kilometers to four observations.";
    let writers = 0;
    vi.mocked(callLlm).mockImplementation(async request => {
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) return focusedResult(request,{ facts:[],issues:[],chartReadings:[reading] });
      if (request.systemInstruction === ANNOUNCEMENT_EDITOR_RULES) return result({ title:"Reading a relationship",message: writers++ ? good : "Consider environmental health in your journals and reach out via email.", evidenceIds:["s0_0"] });
      if (request.systemInstruction === ANNOUNCEMENT_REVIEW_RULES) {
        expect((request.contents[0].parts[2] as {text:string}).text).toContain(good);
        return positiveReview(request);
      }
      return result({ sections:[],issues:[],chartReadings:[reading],coverage:[{frameId:1,covered:true}] });
    });
    const evidence = await readLectureAnnouncementEvidenceAction({ duration:8,notes:"",speech:"",frames:[{timeSec:4,base64:"iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB"}] });
    if ("error" in evidence) throw new Error(evidence.error);
    expect(evidence.sections[0].title).toContain("Source chart observations");
    const output = await draftLectureRecordingAnnouncementAction({ sections:evidence.sections,exemplar:"Clear explanations connect ideas with real observations. ".repeat(10) });
    expect(output).toMatchObject({ message:good });
    expect(writers).toBe(2);
  });
  it("recovers the short-lived scenario minimum from a reviewed opening crop and rejects a false choice with mixed activity kinds", async () => {
    const constraints = "Business Constraint Implementation: Define and code at least THREE real-world business constraints that filter your Pareto frontier based on realistic limitations";
    const scenarios = "Scenario-Based Testing: Demonstrate how your agent responds to different\nbusiness conditions by testing at least THREE distinct scenarios";
    const rows = [
      { id: "project", title: "Final Project Phase 2", kind: "assignment", line: "Submit your public GitHub repository URL." },
      { id: "survey", title: "Extra Credit: End-of-Semester Survey", kind: "optional", line: "Upload a confirmation screenshot by 11:59 PM on Sunday." },
      { id: "fair", title: "Career Assignment 4: Attend a career fair", kind: "assignment", line: "Write a reflection about the career fair." },
    ];
    const base = `${concept}\n\nUse at least three business constraints and submit your public GitHub repository URL.`;
    const optional = "For extra credit, upload the End-of-Semester Survey confirmation screenshot by 11:59 PM on Sunday. You can also attend a virtual or in-person career fair.";
    const title = "Make a feasible recommendation";
    const messages = [`${base}\n\n${optional.replace("You can also attend a virtual or in-person", "Alternatively, attend a")}`, `${base} Test at least three distinct scenarios.\n\n${optional}`];
    let writes = 0;
    let detailedReads = 0;
    const allFacts = [{ frameId: 1, quote: constraints }, { frameId: 2, quote: scenarios }];
    vi.mocked(callLlm).mockImplementation(async (request) => {
      if (request.systemInstruction?.startsWith("Read only the original captured screen images")) {
        detailedReads++;
        const parts = request.contents[0].parts;
        expect(JSON.parse((parts[0] as { text: string }).text)).toMatchObject({ capturedFrames: [{ frameId: 1, timeSec: 2.827 }, { frameId: 2, timeSec: 3.125 }] });
        expect(parts.filter((part) => "inlineData" in part)).toHaveLength(4);
        if (detailedReads === 2) expect(request.systemInstruction).toContain("Independently check the proposed facts");
        return result({ facts: allFacts });
      }
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) return focusedResult(request, {
        facts: [{ kind: "minimum", quote: constraints, frameId: 1 }], issues: [],
      });
      if (request.systemInstruction === ANNOUNCEMENT_EDITOR_RULES) {
        const parts = request.contents[0].parts as { text: string }[];
        const evidence = JSON.parse(parts[0].text).recordingEvidence;
        expect(evidence.requiredDetails.minimums).toEqual(expect.arrayContaining([expect.objectContaining({ count: 3, unit: "constraint" }), expect.objectContaining({ count: 3, unit: "scenario" })]));
        expect(evidence.requiredDetails.minimums).toHaveLength(2);
        if (writes) expect(JSON.parse(parts[2].text).candidateData.correction.correctionRequired).toMatch(/minimum.*THREE distinct scenarios.*optional activities independently/);
        return result({ title, message: messages[writes++], evidenceIds: evidence.sources.map(({ id }: { id: string }) => id) });
      }
      if (request.systemInstruction === ANNOUNCEMENT_REVIEW_RULES) {
        expect(JSON.parse((request.contents[0].parts[2] as { text: string }).text).candidateData.written.message).toBe(messages[1]);
        return positiveReview(request);
      }
      const frameIds = [1, 3, 4];
      return result({ sections: rows.map(({ line, ...row }, i) => ({ ...row, instructions: [line], anchors: [line], evidence: [{ source: "frame", frameId: frameIds[i], quote: `${row.title}\n${line}` }] })), issues: [], coverage: [1, 2, 3, 4].map((frameId) => ({ frameId, covered: true })) });
    });
    const base64 = (await sharp({ create: { width: 400, height: 500, channels: 3, background: "white" } }).png().toBuffer()).toString("base64");
    const recording = await readLectureAnnouncementEvidenceAction({ duration: 24.85, frames: [2.827, 3.125, 5.3, 19.8].map((timeSec) => ({ timeSec, base64, ...(timeSec <= 4 && { openingDetail: true }) })), speech: "", notes: "" });
    if ("error" in recording) throw new Error(recording.error);
    expect(detailedReads).toBe(2);
    expect(recording.sections.find(({ title }) => title === "Required minimums")).toMatchObject({ evidence: [{ source: "frame", quote: constraints, timeSec: 2.827 }, { source: "frame", quote: scenarios, timeSec: 3.125 }] });
    const exemplar = "A friendly short paragraph explains the concept and describes an action. ".repeat(14);
    expect(await draftLectureRecordingAnnouncementAction({ sections: recording.sections, exemplar })).toEqual({ title, message: messages[1], issues: [] });
    expect(writes).toBe(2);
  });
  it("carries the brief 19.8-second modality through independent screen evidence and writer review after the career photo overview omits it", async () => {
    const mode = "Then, find a virtual or in-person career fair to attend by using the strategies outlined after the video.";
    const marker = "This extra credit opportunity gets you in the room where those opportunities are born.";
    let writes = 0;
    vi.mocked(callLlm).mockImplementation(async (request) => {
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) return focusedResult(request, { facts: [{ kind: "participation", quote: marker, frameId: 1 }], participationScreens: [{ frameId: 1, status: "none" }, { frameId: 2, status: "visible", quote: mode }, { frameId: 3, status: "none" }], issues: [] });
      if (request.systemInstruction === ANNOUNCEMENT_EDITOR_RULES) {
        writes++;
        const evidence = JSON.parse((request.contents[0].parts[0] as { text: string }).text).recordingEvidence;
        expect(evidence.preserveBothAttendanceModes).toBe(true);
        return result({ title: "Connect experience with opportunity", message: `Hi everyone,\n\n${concept}\n\n## Explore an optional opportunity\n\nTake an event photo and write a 200-300 word reflection.${writes === 1 ? "" : " You may attend a virtual or in-person career fair."}`, evidenceIds: evidence.sources.map((source: { id: string }) => source.id) });
      }
      if (request.systemInstruction === ANNOUNCEMENT_REVIEW_RULES) {
        expect(JSON.stringify(request)).toContain(mode);
        return positiveReview(request);
      }
      return result({ sections: [{ id: "career", kind: "optional", title: "Career fair Extra Credit", instructions: ["Take an event photo and write a 200-300 word reflection."], anchors: ["200-300"], evidence: [{ source: "frame", frameId: 3, quote: "Career fair Extra Credit\nTake an event photo and write a 200-300 word reflection." }] }], issues: [], coverage: [1, 2, 3].map((frameId) => ({ frameId, covered: true })) });
    });
    const read = await readLectureAnnouncementEvidenceAction({ duration: 24.8, speech: "", notes: "", frames: [19.1, 19.8, 22.6].map((timeSec) => ({ timeSec, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" })) });
    if ("error" in read) throw new Error(read.error);
    expect(read.sections.flatMap((source) => source.evidence)).toContainEqual({ source: "frame", quote: mode, timeSec: 19.8 });
    const drafted = await draftLectureRecordingAnnouncementAction({ sections: read.sections });
    expect(drafted).toHaveProperty("message", expect.stringContaining("virtual or in-person"));
    expect(writes).toBe(2);
    expect(vi.mocked(callLlm).mock.calls.filter((call) => call[0].systemInstruction === ANNOUNCEMENT_REVIEW_RULES)).toHaveLength(1);
  });
  it("reproduces the first live audit loss and retains the frame-zero repository checklist even at the forty-line cap", async () => {
    const files = ["Submit your public GitHub repository URL containing:", "optimization_engine.ipynb", "data/ folder with dataset", "images/ folder with visualizations (5+ images)", "FINAL_RECOMMENDATION.txt", "Updated README.md", "requirements.txt", "Clear commit history"];
    const make = (instructions: string[], frameId: number) => ({ id: "project", kind: "assignment", title: "Final Project Phase 2", instructions, anchors: [instructions[0]], evidence: [{ source: "frame", frameId, quote: `Final Project Phase 2\n${instructions.join("\n")}` }] });
    const audited = Array.from({ length: 40 }, (_, index) => `Rubric detail ${index + 1} describing assessment expectations.`);
    vi.mocked(callLlm).mockImplementation(async (request) => {
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) return focusedResult(request, { facts: [], issues: [] });
      if (request.systemInstruction === ANNOUNCEMENT_EDITOR_RULES) return result(writtenFromRequest(request));
      if (request.systemInstruction === ANNOUNCEMENT_REVIEW_RULES) return positiveReview(request);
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
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) return focusedResult(request, { facts: [], issues: [] });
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
      { kind: "rubric", quote: "AI: Explainability and Executive Communication", rubricContext: "Grading criteria: 10 points possible", frameId: 1 },
      { kind: "privacy", quote: "Your responses are fully anonymized", frameId: 2 },
      { kind: "participation", quote: "Extra Credit\nfind a virtual or in-person career fair to attend", frameId: 3 },
    ];
    let releaseFacts!: () => void;
    const waitForAudit = new Promise<void>((resolve) => { releaseFacts = resolve; });
    vi.mocked(callLlm).mockImplementation(async (request) => {
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) {
        await waitForAudit;
        return focusedResult(request, { facts, issues: [] });
      }
      if (request.systemInstruction === ANNOUNCEMENT_EDITOR_RULES) return result(writtenFromRequest(request));
      if (request.systemInstruction === ANNOUNCEMENT_REVIEW_RULES) return positiveReview(request);
      if (JSON.stringify(request).includes("Candidate DATA:")) releaseFacts();
      return result({ sections: [{ id: "submission", kind: "assignment", title: "Submission", instructions: checklist, anchors: ["README.md"], evidence: [{ source: "frame", frameId: 1, quote: `Submission\n${checklist.join("\n")}` }] }], issues: [], coverage: [1, 2, 3].map((frameId) => ({ frameId, covered: true })) });
    });
    const response = await readLectureAnnouncementEvidenceAction({ duration: 25, speech: "", notes: "", frames: [5.1, 13.2, 20.1].map((timeSec) => ({ timeSec, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" })) });
    expect(response).not.toHaveProperty("error");
    if ("error" in response) throw new Error(response.error);
    expect(response.issues).toEqual([]);
    expect(response.sections).toHaveLength(4);
    const citations = response.sections.flatMap((row) => row.evidence);
    expect(citations.map((row) => row.timeSec)).toEqual([5.1, 5.1, 5.1, 13.2, 20.1]);
    expect(citations).toContainEqual({ source: "frame", quote: "Grading criteria: 10 points possible", timeSec: 5.1 });
    const extractionCalls = vi.mocked(callLlm).mock.calls;
    expect(extractionCalls).toHaveLength(3);
    expect(new Set(extractionCalls.map((call) => call[2]?.deadlineMs)).size).toBe(1);
    expect(extractionCalls.every((call) => call[2] && "beforeDispatch" in call[2] && typeof call[2].beforeDispatch === "function")).toBe(true);
    const draft = await draftLectureRecordingAnnouncementAction({ sections: response.sections, exemplar: "Keep the update warm and concise with connected paragraphs. ".repeat(14) + "Submit an unrelated worksheet." });
    for (const literal of [...checklist, ...facts.map((fact) => fact.quote.replace(/^Extra Credit\n/, ""))]) expect(draft).toHaveProperty("message", expect.stringContaining(literal.replace(/\n+/g, " ")));
    expect(response.sections.flatMap((row) => row.evidence).some((item) => item.quote === facts[2].quote)).toBe(true);
    expect(JSON.stringify(draft)).not.toContain("unrelated worksheet");
  });

  it("extracts and audits concurrent focused windows with stable global frame IDs", async () => {
    const manifests: number[][] = [];
    vi.mocked(callLlm).mockImplementation(async (request) => {
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) return focusedResult(request, { facts: [], issues: [] });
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
        return focusedResult(request, { facts: [], issues: [] });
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
      if (request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES)) return focusedResult(request, { facts: [], issues: [] });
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
    vi.mocked(callLlm).mockImplementation(async (request) => request.systemInstruction?.startsWith(ANNOUNCEMENT_FACT_RULES) ? focusedResult(request, { facts: [], issues: [] }) : result({ sections: [section], issues: [], coverage: [{ timeSec: 4.125, covered: false }] }));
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

  it("returns Gemini's actual concept-first subject and prose unchanged after a separate successful review", async () => {
    const message = `Hi everyone,\n\n${concept}\n\n## Turn experience into understanding\n\nUse your reflection to connect what happened with what you learned. Submit your photo and a reflection of 120-180 words.`;
    const written = { title: "Make the reasoning behind your learning visible", message, evidenceIds: ["s0_0"] };
    vi.mocked(callLlm).mockResolvedValueOnce(result(written)).mockImplementationOnce(positiveReview);
    const draft = await draftLectureRecordingAnnouncementAction({ sections: [section] });
    expect(draft).toEqual({ title: written.title, message: written.message, issues: [] });
    expect(callLlm).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(callLlm).mock.calls;
    expect(calls.map((call) => call[0].systemInstruction)).toEqual([ANNOUNCEMENT_EDITOR_RULES, ANNOUNCEMENT_REVIEW_RULES]);
    expect(calls.every((call) => call[1] === "gemini" && call[2] && "beforeDispatch" in call[2])).toBe(true);
    expect(calls[0][2]?.deadlineMs).toBe(calls[1][2]?.deadlineMs);
    const reviewed = JSON.parse((calls[1][0].contents[0].parts[2] as { text: string }).text).candidateData.written;
    expect(reviewed.message).toBe(message);
    expect(message.indexOf(concept)).toBeLessThan(message.indexOf("Submit"));
    expect(ANNOUNCEMENT_EDITOR_RULES).not.toContain("Do not generate text");
  });
  it("accepts ordered concept-first optimization prose in the exemplar's emoji paragraph style", async () => {
    const make = (id: string, title: string, kind: AnnouncementSection["kind"], instructions: string[]): AnnouncementSection => ({ id, title, kind, instructions, anchors: [instructions[0]], evidence: [{ source: "notes", quote: `${title}\n${instructions.join("\n")}` }] });
    const facts = [
      make("project", "Final Project Phase 2", "assignment", ["Apply business constraints to feasible solutions.", "Build a DecisionAgent class and explain recommendations.", "Submit your public GitHub repository URL containing optimization_engine.ipynb, data/, images/ (5+ images), FINAL_RECOMMENDATION.txt, README.md and requirements.txt with clear commit history."]),
      make("guide", "Final Project Phase 2 Guide", "resource", ["Read the Final Project Phase 2 Guide."]),
      make("rubric", "Assessment rubric", "context", ["Phase 1 Integration and Instructor Feedback", "AI: Scenario Testing and System Adaptability", "AI: Explainability and Executive Communication"]),
      make("privacy", "Privacy and anonymity", "context", ["Your responses are fully anonymized"]),
      make("survey", "Extra credit survey", "optional", ["Screenshot your confirmation email and upload it to this assignment by 11:59 PM on Sunday."]),
      make("event", "Extra credit career fair", "optional", ["Attend a virtual or in-person career fair, take a photo and write a 200-300 word reflection about value, changes and how you found the event."]),
    ];
    const icons = [0x1f3ac, 0x1f4da, 0x1f4bb, 0x1f4c5].map((point) => String.fromCodePoint(point));
    const exemplar = `## ${icons[0]} Earlier course update\n\nHi everyone,\n\n${"A friendly paragraph connects the ideas before introducing useful student actions. ".repeat(12)}\n\n### ${icons[1]} Previous readings\n\n### ${icons[2]} Prior activity\n\n### ${icons[3]} Holiday reminder\n\nForum discussion on Friday.`;
    const candidate = {
      title: `${icons[0]} From promising options to explainable recommendations`,
      opening: "Hi everyone,\n\nOptimization can reveal promising options, but real decisions also depend on what is feasible. Clear constraints remove impractical choices, while explainable recommendations help a decision-maker understand why an option fits the situation.",
      compactOpening: "Hi everyone,\n\nConstraints turn promising options into choices you can explain and act on.",
      task: { heading: "Turn options into recommendations", body: "For Phase 2, apply your business constraints, implement the DecisionAgent class, and explain your recommendation. Start with the Final Project Phase 2 Guide. Submit the public GitHub repository with a clear commit history.", compactBody: "Start with the Final Project Phase 2 Guide. Implement DecisionAgent, apply business constraints, explain your recommendation, and submit the public GitHub repository with clear commit history." },
      successCriteria: { heading: "Make the reasoning visible", body: "Use Phase 1 Integration and Instructor Feedback, AI: Scenario Testing and System Adaptability, and AI: Explainability and Executive Communication to guide your work.", compactBody: "Show Phase 1 Integration and Instructor Feedback, AI: Scenario Testing and System Adaptability, and AI: Explainability and Executive Communication." },
      optionalOpportunities: { heading: "Explore optional opportunities", body: ["Survey responses are anonymous; upload the confirmation screenshot by 11:59 PM on Sunday.", "For optional career-fair credit, attend virtually or in-person, take a photo, and write a 200-300 word reflection on what was valuable, what you would change, and how you found the event."], compactBody: ["For extra credit, survey responses are anonymous. Upload the confirmation screenshot by 11:59 PM on Sunday.", "Attend the career fair virtually or in-person and share a photo and 200-300 words about its value, what you'd change, and how you found it."] },
      closing: "",
      evidenceIds: ["s0_0", "s0_1", "s0_2", "s1_0", "s2_0", "s2_1", "s2_2", "s3_0", "s4_0", "s5_0"],
    };
    const incomplete = { ...candidate, successCriteria: undefined };
    const formattedTask = { ...candidate, task: { ...candidate.task, heading: `### ${icons[1]} **${candidate.task.heading}**` } };
    vi.mocked(callLlm).mockResolvedValueOnce(result(incomplete)).mockResolvedValueOnce(result(formattedTask)).mockImplementationOnce(positiveReview);
    const message = `${candidate.opening}\n\n### ${icons[1]} ${candidate.task.heading}\n\n${candidate.task.body}\n\n### ${icons[2]} ${candidate.successCriteria.heading}\n\n${candidate.successCriteria.body}\n\n### ${icons[3]} ${candidate.optionalOpportunities.heading}\n\n${candidate.optionalOpportunities.body.join("\n\n")}`;
    expect(await draftLectureRecordingAnnouncementAction({ sections: facts, exemplar })).toEqual({ title: candidate.title, message, issues: [] });
    expect(callLlm).toHaveBeenCalledTimes(3);
    const calls = vi.mocked(callLlm).mock.calls.map(([request]) => request);
    expect(calls[0].generationConfig?.responseJsonSchema).toMatchObject({ required: ["title", "opening", "compactOpening", "task", "successCriteria", "optionalOpportunities", "closing", "evidenceIds"], properties: { successCriteria: { required: ["heading", "body", "compactBody"] } } });
    expect(JSON.parse((calls[1].contents[0].parts[2] as { text: string }).text).candidateData.correction.correctionRequired).toMatch(/successCriteria/);
    expect(JSON.parse((calls[2].contents[0].parts[2] as { text: string }).text).candidateData.written.message).toBe(message);
    const evidencePayload = (index: number) => JSON.parse((vi.mocked(callLlm).mock.calls[index][0].contents[0].parts[0] as { text: string }).text);
    expect(JSON.stringify(evidencePayload(0))).not.toContain("optimization_engine.ipynb");
    expect(JSON.stringify(evidencePayload(0))).toContain("Submit your public GitHub repository URL");
    expect(JSON.stringify(evidencePayload(2).originalSourceQuotes)).toContain("optimization_engine.ipynb");
    expect(message.indexOf("Clear constraints remove")).toBeLessThan(message.indexOf("Submit"));
    expect(message).not.toMatch(/recording covers|this video|Forum|Friday|Holiday reminder/);
    expect(message.split(/\s+/).length).toBeLessThanOrEqual(260);
  });
  it("fits an overlong corrected named draft to the 222-word exemplar cap using checked authored blocks", async () => {
    const source = (id: string, title: string, kind: AnnouncementSection["kind"], instructions: string[]): AnnouncementSection => ({ id, title, kind, instructions, anchors: [instructions[0]], evidence: [{ source: "notes", quote: instructions.join("\n") }] });
    const rubric = "Scenario Testing and System Adaptability";
    const facts = [source("task", "Project", "assignment", ["Apply at least three constraints.", "Submit a public GitHub repository."]),
      source("guide", "Project Guide", "resource", ["Read the Project Guide."]), source("rubric", "Assessment rubric", "context", [rubric]),
      source("survey", "Optional survey", "optional", ["Upload a confirmation screenshot by 11:59 PM on Sunday."]),
      source("privacy", "Privacy and anonymity", "context", ["Responses are anonymous. The instructor only sees whether you completed it."])];
    const layout = "## Earlier update\n\nHi everyone,\n\n### Earlier task\n\n### Earlier criteria\n\n### Earlier reminder";
    const exemplar = `${layout}\n\n${Array.from({ length: 193 - layout.split(/\s+/).length }, () => "Example").join(" ")}`;
    const extra = "Consider the role of evidence in decisions that affect other people. ".repeat(7).trim();
    const good = {
      title: "Turn constraints into a clear recommendation", opening: `Hi everyone,\n\n${concept} ${extra}`, compactOpening: `Hi everyone,\n\n${concept}`,
      task: { heading: "Start the project", body: `Read the Project Guide. Apply at least three constraints and submit a public GitHub repository. ${extra} ${extra}`, compactBody: "Read the Project Guide. Apply at least three constraints and submit a public GitHub repository." },
      successCriteria: { heading: "Show your reasoning", body: `Use ${rubric} to explain when a different option would make sense.`, compactBody: "Explain when a different option would make sense." },
      optionalOpportunities: { heading: "Optional survey", body: `Responses are anonymous. The instructor only sees whether you completed the survey. Upload a confirmation screenshot by 11:59 PM on Sunday. ${extra} ${extra}`, compactBody: "Responses are anonymous. The instructor only sees whether you completed the survey. Upload a confirmation screenshot by 11:59 PM on Sunday." },
      closing: "", evidenceIds: ["s0_0", "s0_1", "s1_0", "s2_0", "s3_0", "s4_0"],
    };
    const incomplete = { ...good, successCriteria: undefined };
    vi.mocked(callLlm).mockResolvedValueOnce(result(incomplete)).mockResolvedValueOnce(result(good)).mockImplementationOnce(positiveReview);
    const draft = await draftLectureRecordingAnnouncementAction({ sections: facts, exemplar });
    expect(draft).toHaveProperty("message");
    if ("error" in draft) throw new Error(draft.error);
    const exact = `${draft.title}\n${draft.message}`;
    expect(exact.trim().split(/\s+/).length + 1).toBeLessThanOrEqual(222);
    expect(draft.message).toContain(good.successCriteria.body);
    expect(draft.message).toContain(`### ${good.task.heading}\n\n${good.task.compactBody}\n\n###`);
    expect(draft.message.endsWith(good.optionalOpportunities.compactBody)).toBe(true);
    expect(draft.message.match(/^### /gm)).toHaveLength(3);
    const inputs = vi.mocked(callLlm).mock.calls.map(([request]) => JSON.parse((request.contents[0].parts[2] as { text: string }).text).candidateData);
    expect(inputs[0].draftingBudget).toMatchObject({ maximumTotalWords: 222, namedSections: { appFormattingWords: 4, sections: { task: { compactMaximumWords: expect.any(Number) }, optionalOpportunities: { targetWords: expect.any(Number) } } } });
    expect(inputs[1].correction).toMatchObject({ correctionRequired: expect.stringContaining("successCriteria"), previousCandidate: JSON.parse(JSON.stringify(incomplete)) });
    expect(inputs[2].written.message).toBe(draft.message);
  });
  it("compresses an overlong corrected announcement without variants through the production POST handler", async () => {
    const source = (id: string, title: string, kind: AnnouncementSection["kind"], text: string): AnnouncementSection => ({ id, title, kind, instructions: [text], anchors: [text], evidence: [{ source: "notes", quote: text }] });
    const rubric = "Scenario Testing and System Adaptability";
    const sections = [source("task", "Project", "assignment", "Apply at least three constraints."),
      source("guide", "Project Guide", "resource", "Read the Project Guide."), source("rubric", "Assessment rubric", "context", rubric),
      source("survey", "Optional survey", "optional", "Upload a confirmation screenshot by 11:59 PM on Sunday.")];
    const layout = "## Earlier update\n\nHi everyone,\n\n### Earlier task\n\n### Earlier criteria\n\n### Earlier reminder";
    const exemplar = `${layout}\n\n${"Example ".repeat(193 - layout.split(/\s+/).length).trim()}`;
    const concise = {
      title: "Turn constraints into a clear recommendation", opening: `Hi everyone,\n\n${concept}`,
      task: { heading: "Start the project", body: "Read the Project Guide and apply at least three constraints." },
      successCriteria: { heading: "Show your reasoning", body: `Use ${rubric} to explain your recommendation.` },
      optionalOpportunities: { heading: "Optional survey", body: "Upload a confirmation screenshot by 11:59 PM on Sunday." },
      closing: "", evidenceIds: ["s0_0", "s1_0", "s2_0", "s3_0"],
    };
    const overlong = { ...concise, opening: `${concise.opening} ${"Consider the role of evidence in decisions that affect other people. ".repeat(20).trim()}` };
    vi.mocked(callLlm).mockResolvedValueOnce(result({ ...concise, optionalOpportunities: undefined }))
      .mockResolvedValueOnce(result(overlong)).mockResolvedValueOnce(result(concise)).mockImplementationOnce(positiveReview);

    const response = await POST(new Request("https://test.example/api/lecture-output", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "announcement", args: [{ sections, exemplar }] }),
    }));
    expect(response.status).toBe(200);
    const draft = await response.json();
    expect(draft).toEqual({ title: concise.title, message: `${concise.opening}\n\n### ${concise.task.heading}\n\n${concise.task.body}\n\n### ${concise.successCriteria.heading}\n\n${concise.successCriteria.body}\n\n### ${concise.optionalOpportunities.heading}\n\n${concise.optionalOpportunities.body}`, issues: [] });
    expect(`${draft.title} ${draft.message}`.split(/\s+/).length + 1).toBeLessThan(166);
    expect(callLlm).toHaveBeenCalledTimes(4);
    const calls = vi.mocked(callLlm).mock.calls;
    const payload = (index: number) => JSON.parse((calls[index][0].contents[0].parts[2] as { text: string }).text).candidateData;
    expect(payload(1).correction.correctionRequired).toContain("optionalOpportunities");
    expect(payload(2)).toMatchObject({ draftingBudget: { targetTotalWords: 166, maximumTotalWords: 222 }, previousDraft: { title: overlong.title, message: expect.stringContaining(overlong.opening) }, correction: { correctionRequired: expect.stringContaining("222 words") } });
    expect(calls[2][0].generationConfig).toMatchObject({ maxOutputTokens: 1400, responseJsonSchema: { required: ["title", "opening", "task", "successCriteria", "optionalOpportunities", "closing", "evidenceIds"], properties: { task: { required: ["heading", "body"] } } } });
    expect(calls[2][2]).toMatchObject({ strictTextResponseMaxBytes: 8000, requireTerminalTextResponse: true });
    expect(calls[3][0].systemInstruction).toBe(ANNOUNCEMENT_REVIEW_RULES);
    expect(payload(3).written.message).toBe(draft.message);
    expect(new Set(calls.map(([, , options]) => options?.deadlineMs)).size).toBe(1);
  });
  it("separates exemplar style from source facts and preserves plain authored prose", async () => {
    const exemplar = "Use a friendly short paragraph and clear action. ".repeat(12) + "Forum discussion on Friday at https://unrelated.example";
    const message = `${concept}\n\nSubmit your photo and a reflection of 120-180 words, using your experience to explain what you learned.`;
    const written = { title: "Connect experience with insight", message, evidenceIds: ["s0_0"] };
    vi.mocked(callLlm).mockResolvedValueOnce(result(written)).mockImplementationOnce(positiveReview);
    expect(await draftLectureRecordingAnnouncementAction({ sections: [section], exemplar })).toEqual({ title: written.title, message, issues: [] });
    const parts = vi.mocked(callLlm).mock.calls[0][0].contents[0].parts as { text: string }[];
    expect(parts[0].text).not.toMatch(/Friday|unrelated|Forum/);
    expect(parts[1].text).toContain("Friday");
    expect(message).not.toMatch(/Friday|unrelated|Forum|^#|Hi everyone/m);
  });
  it("passes sourced details into correction and independent review on the recording announcement path", async () => {
    const make = (id: string, title: string, kind: AnnouncementSection["kind"], instructions: string[]): AnnouncementSection => ({ id, title, kind, instructions, anchors: [instructions[0]], evidence: [{ source: "notes", quote: instructions.join("\n") }] });
    const facts = [
      make("project", "Trial assignment", "assignment", ["Compare at least THREE distinct scenarios."]),
      make("privacy", "Privacy and anonymity", "context", ["Responses are anonymous, and your instructor only sees whether you completed it."]),
      make("event", "Extra credit reflection", "optional", ["Write your reflection.", "1. How did you find the event?", "2. What would you change?"]),
    ];
    const good = { title: "Compare the options", message: `${concept}\n\nCompare at least 3 scenarios. Responses are anonymous and your instructor only sees whether you completed the survey. For extra credit, reflect on how you found the event and what you would change.`, evidenceIds: ["s0_0", "s1_0", "s2_0"] };
    const bad = { ...good, message: good.message.replace("at least ", "").replace(" and your instructor only sees whether you completed the survey", "") };
    vi.mocked(callLlm).mockResolvedValueOnce(result(bad)).mockResolvedValueOnce(result(good)).mockImplementationOnce(positiveReview);

    const exemplar = "A friendly short paragraph explains the concept and describes an action. ".repeat(10);
    expect(await draftLectureRecordingAnnouncementAction({ sections: facts, exemplar })).toEqual({ title: good.title, message: good.message, issues: [] });
    const [, repair, review] = vi.mocked(callLlm).mock.calls.map(([request]) => request.contents[0].parts as { text: string }[]);
    expect(JSON.parse(repair[2].text).candidateData.correction).toMatchObject({ correctionRequired: expect.stringMatching(/who can see completion.*minimum/), previousCandidate: bad });
    expect(JSON.parse(review[0].text).recordingEvidence.requiredDetails.reflectionPrompts).toEqual(["How did you find the event?", "What would you change?"]);
    expect(JSON.parse(review[2].text).candidateData.written).toEqual(good);
  });
  it("corrects invented exemplar facts without returning or silently formatting the rejected text", async () => {
    const good = { title: "Connect learning with evidence", message: `Hi everyone,\n\n${concept}\n\n## Share your reasoning\n\nSubmit a photo and a reflection of 120-180 words.`, evidenceIds: ["s0_0"] };
    vi.mocked(callLlm).mockResolvedValueOnce(result({ ...good, message: `${good.message}\n\nSubmit by Friday at https://unrelated.example` })).mockResolvedValueOnce(result(good)).mockImplementationOnce(positiveReview);
    expect(await draftLectureRecordingAnnouncementAction({ sections: [section] })).toEqual({ title: good.title, message: good.message, issues: [] });
    expect(callLlm).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(vi.mocked(callLlm).mock.calls[1][0])).toContain("correctionRequired");
  });
  it("requests a measured compression of an over-budget candidate without weakening the final review", async () => {
    const good = { title: "Connect practice to evidence", message: "Hi everyone,\n\n" + concept + "\n\n## Put the ideas into practice\n\nSubmit a photo and a 120-180-word reflection.", evidenceIds: ["s0_0"] };
    const bad = { ...good, message: good.message + " More detail.".repeat(160) };
    vi.mocked(callLlm).mockResolvedValueOnce(result(bad)).mockResolvedValueOnce(result(good)).mockImplementationOnce(positiveReview);
    expect(await draftLectureRecordingAnnouncementAction({ sections: [section] })).toEqual({ title: good.title, message: good.message, issues: [] });
    const parts = vi.mocked(callLlm).mock.calls[1][0].contents[0].parts;
    const { draftingBudget, correction, previousDraft } = JSON.parse((parts[2] as { text: string }).text).candidateData;
    const actual = [bad.title, bad.message].join(" ").trim().split(/\s+/).length;
    expect(draftingBudget.targetTotalWords).toBeLessThan(draftingBudget.maximumTotalWords);
    expect(previousDraft).toEqual(bad);
    expect(correction).toMatchObject({ previousTotalWords: actual, reduceByAtLeastWords: actual - draftingBudget.targetTotalWords });
    expect(vi.mocked(callLlm).mock.calls[2][0].systemInstruction).toBe(ANNOUNCEMENT_REVIEW_RULES);
  });
  it("uses independent semantic review to reject misclassified actions and permits one corrective writer/reviewer round", async () => {
    const good = { title: "Connect learning with evidence", message: `Hi everyone,\n\n${concept}\n\n## Share your reasoning\n\nSubmit a photo and a reflection of 120-180 words.`, evidenceIds: ["s0_0"] };
    const bad = { ...good, message: good.message.replace("Submit a photo", "Optional: submit a photo") };
    vi.mocked(callLlm).mockResolvedValueOnce(result(bad)).mockResolvedValueOnce(result({ ...acceptedReview, grounded: false, essentialFactsPreserved: false, issues: ["The required reflection/photo became optional; restore required status."] })).mockResolvedValueOnce(result(good)).mockImplementationOnce(positiveReview);
    expect(await draftLectureRecordingAnnouncementAction({ sections: [section] })).toEqual({ title: good.title, message: good.message, issues: [] });
    expect(callLlm).toHaveBeenCalledTimes(4);
    expect(new Set(vi.mocked(callLlm).mock.calls.map((call) => call[2]?.deadlineMs)).size).toBe(1);
    expect(JSON.stringify(vi.mocked(callLlm).mock.calls[2][0])).toContain("restore required status");
  });
  it("reports failed review honestly after the bounded correction and preserves reviewed evidence", async () => {
    const before = structuredClone(section);
    vi.mocked(callLlm).mockImplementation(async (request) => request.systemInstruction === ANNOUNCEMENT_EDITOR_RULES ? result(writtenFromRequest(request)) : result({ ...acceptedReview, grounded: false, issues: ["The action changes the source qualification."] }));
    const draft = await draftLectureRecordingAnnouncementAction({ sections: [section] });
    expect(draft).toHaveProperty("error", expect.stringContaining("no replacement draft was substituted"));
    expect(draft).not.toHaveProperty("message");
    expect(callLlm).toHaveBeenCalledTimes(4);
    expect(section).toEqual(before);
  });
  it.each([
    { invalid: { title: "Useful insight", message: concept, evidenceIds: [{ id: "s0_0" }] }, detail: "evidenceIds as an array" },
    { invalid: '{"title":"Useful insight","message":', detail: "must return one valid JSON object" },
  ])("repairs an invalid writer response with its previous value and actionable feedback", async ({ invalid, detail }) => {
    const good = { title: "Connect learning with evidence", message: `Hi everyone,\n\n${concept}\n\n## Share your reasoning\n\nSubmit a photo and a reflection of 120-180 words.`, evidenceIds: ["s0_0"] };
    vi.mocked(callLlm)
      .mockResolvedValueOnce(typeof invalid === "string" ? { ...result(null), text: invalid } : result(invalid))
      .mockResolvedValueOnce(result(good))
      .mockImplementationOnce(positiveReview);

    expect(await draftLectureRecordingAnnouncementAction({ sections: [section] })).toEqual({ title: good.title, message: good.message, issues: [] });
    const [initial, correction, review] = vi.mocked(callLlm).mock.calls.map(([request]) => request);
    expect(initial.generationConfig).toMatchObject({ responseMimeType: "application/json", responseJsonSchema: { required: ["title", "message", "evidenceIds"], properties: { evidenceIds: { minItems: 1, items: { type: "string" } } } } });
    expect(correction.generationConfig).toEqual(initial.generationConfig);
    expect(JSON.parse((correction.contents[0].parts[2] as { text: string }).text).candidateData.correction).toMatchObject({ correctionRequired: expect.stringContaining(detail), previousCandidate: invalid });
    expect(review.generationConfig).toMatchObject({ responseMimeType: "application/json", responseJsonSchema: { required: ["grounded", "styleMatched", "conceptFirst", "essentialFactsPreserved", "issues", "claimAudit"] } });
  });
  it("rejects incomplete or invalid reviewer output rather than approving by a truthy field", async () => {
    vi.mocked(callLlm).mockImplementation(async (request) => request.systemInstruction === ANNOUNCEMENT_EDITOR_RULES ? result(writtenFromRequest(request)) : result({ approved: true }));
    expect(await draftLectureRecordingAnnouncementAction({ sections: [section] })).toHaveProperty("error", expect.stringContaining("invalid independent"));
    expect(callLlm).toHaveBeenCalledTimes(4);
  });
});
