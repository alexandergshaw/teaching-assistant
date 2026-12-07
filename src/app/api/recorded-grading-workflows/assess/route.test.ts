import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ owner: vi.fn(), scope: vi.fn(), model: vi.fn() }));
vi.mock("@/lib/supabase/auth", () => ({ requireAppOwner: mocks.owner, SERVICE_UNAVAILABLE_MESSAGE: "offline" }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/recorded-workflow-manager-storage", () => ({ getInstanceScope: mocks.scope }));
vi.mock("@/lib/llm", () => ({ callLlm: mocks.model }));
import { POST } from "./route";

const id = (n: number) => "12345678-1234-4123-8123-" + String(n).padStart(12, "0");
const queue = { source: "strayer-needs-grading", courseCode: "CIS376", sections: "all", assignment: "all-assignments", weeks: [], policy: "existing-and-new" };
const scope = { ownerId: id(1), windowId: 12, dedicatedWindowSession: id(2), bindingToken: id(3), institutionOrigin: "https://canvas.strayer.edu",
  institutionId: "strayer", institutionRevision: 0, queueConfig: queue, workflowVersion: 3 };
const native = [{ id: "criterion-0", description: "Demonstrates both queries", ratings: [{ id: "rating-0", description: "Meets the criterion", points: 25 }] }];
const text = "Two queries using GROUP BY and HAVING produced the required results.";
const body = { ...scope, workflowId: id(4), instanceId: id(5), attempt: { title: "Week 9 - uCertify - Lab Submission",
  key: JSON.stringify(["/courses/912/gradebook/speed_grader", "240", "43", "", "1"]), courseId: "912", assignmentId: "240", revision: "1" },
  submission: { source: "canvas-inline", text, fingerprint: "a".repeat(64) }, rubric: native };
const choice = { criterionId: "criterion-0", ratingId: "rating-0", evidence: text };
function run(data: unknown = body, origin = "https://app.test") {
  return POST(new Request("https://app.test/api/recorded-grading-workflows/assess", { method: "POST", headers: { origin, "content-type": "application/json", "x-workflow-owner": id(1) }, body: JSON.stringify(data) }));
}
function answer(ratings: unknown, status = "assessed") { mocks.model.mockResolvedValue({ ok: true, text: JSON.stringify({ status, ratings }) }); }
beforeEach(() => { vi.resetAllMocks(); mocks.owner.mockResolvedValue({ id: id(1) }); mocks.scope.mockResolvedValue(scope); answer([choice]); });

describe("private per-assignment rubric assessment", () => {
  it("assesses only the saved course and selected sections for the separate CIS110 worker", async () => {
    const selected = { ...queue, courseCode: "CIS110", sections: ["030", "033"] };
    mocks.scope.mockResolvedValue({ ...scope, queueConfig: selected });
    for (const section of [undefined, "CIS110-032-1268", "CIS376-030-1268", "030", "CIS110-033-"]) {
      expect((await run({ ...body, queueConfig: selected, attempt: { ...body.attempt, section } })).status).toBe(400);
    }
    expect(mocks.model).not.toHaveBeenCalled();
    for (const section of ["CIS110-030-1268", "CIS110-033-1268"]) {
      expect((await run({ ...body, queueConfig: selected, attempt: { ...body.attempt, section } })).status).toBe(200);
    }
    mocks.scope.mockResolvedValue({ ...scope, queueConfig: { ...selected, sections: ["030"] } });
    expect((await run({ ...body, queueConfig: selected, attempt: { ...body.attempt, section: "CIS110-033-1268" } })).status).toBe(409);
    expect(mocks.model).toHaveBeenCalledTimes(2);
  });
  it("returns all native ratings with literal evidence and keeps account/learner/window identifiers out of the model request", async () => {
    const response = await run(); expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ assessment: { submissionFingerprint: body.submission.fingerprint, ratings: [choice] } });
    const transmitted = JSON.stringify(mocks.model.mock.calls[0][0].contents);
    expect(transmitted).toContain(text); expect(transmitted).not.toContain(id(1)); expect(transmitted).not.toContain("speed_grader");
  });
  it("accepts a real native page as evidence for a lab with an empty text layer", async () => {
    const evidence = "Page 1: The green success indicator is visible beside the requested GROUP BY lab.";
    const jpeg = Buffer.from([255,216,255,224,0,255,217]).toString("base64");
    answer([{ ...choice, evidence }]);
    const response = await run({ ...body, submission: { ...body.submission, source: "canvadocs-pages", text: "", pages: [jpeg] } });
    expect(response.status).toBe(200); expect(mocks.model.mock.calls[0][0].contents[0].parts.at(-1)).toEqual({ inlineData: { mimeType: "image/jpeg", data: jpeg } });
  });
  it.each([{ windowId: 33 }, { workflowVersion: 2 }, { bindingToken: id(7) }, { dedicatedWindowSession: id(7) },
    { institutionId: "other" }, { institutionRevision: 1 }, { queueConfig: { ...queue, weeks: [2] } },
    { queueConfig: { ...queue, assignment: "weekly-extra-credit-quiz" } }])("rejects a changed saved scope %# before sending work", async change => {
    mocks.scope.mockResolvedValue({ ...scope, ...change }); expect((await run()).status).toBe(409); expect(mocks.model).not.toHaveBeenCalled();
  });
  it.each([{ ...body, queueConfig: { ...queue, weeks: [2] } }, { ...body, attempt: { ...body.attempt, assignmentId: "900" } },
    { ...body, submission: { ...body.submission, text: "" } }, { ...body, submission: { ...body.submission, source: "canvadocs-pages", pages: ["ZmFrZQ=="] } },
    { ...body, rubric: [{ ...native[0], id: "criterion-1" }] }])("rejects unverifiable evidence or scope %#", async data => {
    expect((await run(data)).status).toBe(400); expect(mocks.model).not.toHaveBeenCalled();
  });
  it.each([[], [choice, choice], [{ ...choice, criterionId: "invented" }], [{ ...choice, ratingId: "invented" }],
    [{ ...choice, evidence: "a fact absent from these pages" }], [{ ...choice, evidence: "Page 12: A made-up statement of success." }]].map(ratings => ({ ratings })))("sends invalid or incomplete assessments to review %#", async ({ ratings }) => {
    answer(ratings); expect((await run()).status).toBe(422);
  });
  it("preserves a deliberate manual review outcome", async () => { answer([], "review"); expect((await run()).status).toBe(422); });
  it("requires a same-origin signed-in request and keeps provider failures distinct from insufficient evidence", async () => {
    expect((await run(body, "https://elsewhere.test")).status).toBe(403); expect(mocks.scope).not.toHaveBeenCalled();
    mocks.model.mockResolvedValue({ ok: false }); expect((await run()).status).toBe(503);
    mocks.owner.mockRejectedValue(Error("Sign in")); expect((await run()).status).toBe(401);
  });
});
