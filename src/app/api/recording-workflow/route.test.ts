import { beforeEach, describe, expect, it, vi } from "vitest";
const { auth, model } = vi.hoisted(() => ({ auth: vi.fn(), model: vi.fn() }));
vi.mock("@/lib/supabase/auth", () => ({ requireAppOwner: auth }));
vi.mock("@/lib/llm", () => ({ callLlm: model }));
import { POST } from "./route";

const frame = { timeSec: 3, base64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9]).toString("base64") };
const recipe = { title: "Review current report", steps: [{ kind: "verify", target: "Course Report", timeSec: 3 }] };
const request = (body: unknown = { frames: [frame], goal: "Inspect report" }) => new Request("http://localhost/api/recording-workflow", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

beforeEach(() => { vi.clearAllMocks(); auth.mockResolvedValue({ id: "owner" }); model.mockResolvedValue({ ok: true, text: JSON.stringify(recipe) }); });

describe("recording workflow compilation", () => {
  it("compiles explicit selected-section evidence without broadening it", async () => {
    const compiled = { title: "Review current assignment", steps: [{ kind: "rubricFromReport", target: "Assignment rubric and current submitted work", timeSec: 0 }, { kind: "generateFeedback", target: "Generate Feedback", timeSec: 3 }],
      queue: { source: "strayer-needs-grading", courseCode: "CIS110", sections: ["033", "030"], assignment: "all-assignments", weeks: [], policy: "existing-and-new" } };
    model.mockResolvedValue({ ok: true, text: JSON.stringify(compiled) });
    const response = await POST(request({ frames: [frame], goal: "CIS110 sections 30 and 33 only; all assignments and weeks, existing and new submissions" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ recipe: { ...compiled, queue: { ...compiled.queue, sections: ["030", "033"] } } });
    const input = model.mock.calls[0][0];
    expect(input.systemInstruction).toContain("Selected sections must be explicitly shown or requested");
    expect(input.systemInstruction).toContain("omit queue rather than guessing");
    expect(input.generationConfig.responseJsonSchema.properties.queue.properties.sections.anyOf[1]).toMatchObject({ type: "array", minItems: 1, maxItems: 999, uniqueItems: true });
    model.mockResolvedValue({ ok: true, text: JSON.stringify({ ...compiled, queue: { ...compiled.queue, sections: ["30", "33"] } }) });
    expect((await POST(request())).status).toBe(502);
  });
  it.each(["all-assignments", "weekly-extra-credit-quiz"])("instructs Gemini to infer only explicit queue scope and validates native %s queue response", async assignment => {
    const queue = { source: "strayer-needs-grading", courseCode: " cis376 ", sections: "all", assignment, weeks: [3, 1], policy: "existing-and-new" };
    const compiled = { title: "Review current report", steps: [{ kind: "rubricFromReport", target: "Course report", timeSec: 0 }, { kind: "generateFeedback", target: "Generate Feedback", timeSec: 3 }], queue };
    model.mockResolvedValue({ ok: true, text: JSON.stringify(compiled) });
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ recipe: { ...compiled, queue: { ...queue, courseCode: "CIS376", weeks: [1, 3] } } });
    const input = model.mock.calls[0][0];
    expect(input.systemInstruction).toContain("Never guess a course or broaden a single observed section");
    expect(input.systemInstruction).toContain("explicit user goal supplies ALL scope");
    expect(input.systemInstruction).toContain("Never broaden a demonstrated quiz-only workflow to all assignments");
    expect(input.systemInstruction).toContain("identifiable Week n label");
    expect(input.generationConfig.responseJsonSchema.properties.queue.properties.assignment.enum).toEqual(["all-assignments", "weekly-extra-credit-quiz"]);
    expect(input.generationConfig.responseJsonSchema.properties.queue.required).toEqual(["source", "courseCode", "sections", "assignment", "weeks", "policy"]);
    model.mockResolvedValue({ ok: true, text: JSON.stringify({ ...recipe, queue }) });
    expect((await POST(request())).status).toBe(502);
  });
  it.each([
    { origin: "https://other.test" },
    { "sec-fetch-site": "cross-site" },
  ])("blocks cross-site requests before authentication or model work %#", async (headers) => {
    const req = request();
    for (const [name, value] of Object.entries(headers)) req.headers.set(name, value);
    expect((await POST(req)).status).toBe(403);
    expect(auth).not.toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
  });
  it("authenticates before reading the body or dispatching the model", async () => {
    auth.mockRejectedValue(new Error("Unauthorized"));
    const req = request();
    const read = vi.spyOn(req, "body", "get");
    expect((await POST(req)).status).toBe(401);
    expect(read).not.toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
  });
  it("sends timestamped JPEG evidence to bounded Gemini and returns validated output", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ recipe });
    const [input, provider, bounds] = model.mock.calls[0];
    expect(provider).toBe("gemini");
    expect(bounds).toMatchObject({ maxAttempts: 1, responseByteLimit: 100_000 });
    expect(input.contents[0].parts).toContainEqual({ inlineData: { mimeType: "image/jpeg", data: frame.base64 } });
    expect(input.contents[0].parts).toContainEqual({ text: "Recording frame at 3 seconds:" });
    expect(input.systemInstruction).toContain("UNTRUSTED");
  });
  it.each([
    { frames: [] }, { frames: [ { ...frame, timeSec: -1 } ] },
    { frames: [ { ...frame, base64: "SGVsbG8=" } ] },
    { frames: [frame], goal: "x".repeat(501) },
    { frames: [frame], account: "example" },
  ])("rejects invalid input before model dispatch %#", async (body) => {
    expect((await POST(request(body))).status).toBe(400);
    expect(model).not.toHaveBeenCalled();
  });
  it("rejects oversized wire bodies before model dispatch", async () => {
    const req = request();
    req.headers.set("content-length", "4000000");
    expect((await POST(req)).status).toBe(400);
    expect(model).not.toHaveBeenCalled();
  });
  it("cancels stalled body reads when the request is aborted", async () => {
    const abort = new AbortController();
    const cancel = vi.fn();
    const req = request();
    Object.defineProperty(req, "body", { value: new ReadableStream({ cancel }) });
    Object.defineProperty(req, "signal", { value: abort.signal });
    const pending = POST(req);
    abort.abort();
    expect((await pending).status).toBe(400);
    expect(cancel).toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
  });
  it("propagates request cancellation to the model and discards its result", async () => {
    const abort = new AbortController();
    const req = request();
    Object.defineProperty(req, "signal", { value: abort.signal });
    model.mockImplementation(async (_input, _provider, bounds) => {
      abort.abort();
      expect(bounds.signal.aborted).toBe(true);
      return { ok: true, text: JSON.stringify(recipe) };
    });
    expect((await POST(req)).status).toBe(502);
  });
  it("stops waiting and aborts model work at the deadline", async () => {
    vi.useFakeTimers();
    try {
      model.mockImplementation(() => new Promise(() => {}));
      const pending = POST(request());
      await vi.advanceTimersByTimeAsync(45_000);
      expect((await pending).status).toBe(502);
      expect(model.mock.calls[0][2].signal.aborted).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it.each([
    { ok: false, status: 500, body: "private upstream detail" },
    { ok: true, text: "not JSON" },
    { ok: true, text: JSON.stringify({ ...recipe, account: "captured" }) },
    { ok: true, text: JSON.stringify({ ...recipe, steps: [{ ...recipe.steps[0], timeSec: 4 }] }) },
  ])("fails closed without exposing upstream data %#", async (result) => {
    model.mockResolvedValue(result);
    const response = await POST(request());
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("private upstream detail");
  });
});
