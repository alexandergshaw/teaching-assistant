import { beforeEach, describe, expect, it, vi } from "vitest";
import { RecordingAccountConflict } from "@/lib/recording-account-state";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), scope: vi.fn(), read: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/supabase/auth", async original => ({ ...await original<typeof import("@/lib/supabase/auth")>(), requireAppOwner: mocks.auth }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/recorded-workflow-manager-storage", () => ({ getInstanceScope: mocks.scope }));
vi.mock("@/lib/recording-account-state", async original => ({ ...await original<typeof import("@/lib/recording-account-state")>(),
  readRecordingAccountState: mocks.read, saveRecordingAccountState: mocks.save }));

const id = "d83c8385-c209-4b74-bc78-7c00bc2ab701";
const data = { ownerId: id, instanceId: id, workflowId: id, workflowVersion: 4, institutionId: "strayer", institutionRevision: 0,
  windowId: 5, bindingToken: id, dedicatedWindowSession: id, reservationId: id, phase: "reserve-assessment", section: "CIS110-033-1268",
  attemptKey: JSON.stringify(["/courses/12/gradebook/speed_grader", "34", "56", "", "2"]) };
const scope = {
  ...data, institutionOrigin: "https://canvas.strayer.edu", queueConfig: { courseCode: "CIS110", sections: ["030", "033"], assignment: "all-assignments", policy: "existing-and-new" },
  canvasDelivery: { kind: "canvas-assessment-and-comment", protocol: 1, closeCompletedTabs: "automation-created-only" },
};
const request = (patch = {}, origin = "https://app.test") => new Request("https://app.test/api/recorded-grading-workflows/canvas-delivery", {
  method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ ...data, ...patch }),
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ id });
  mocks.scope.mockResolvedValue(scope);
  mocks.read.mockResolvedValue(null);
  mocks.save.mockResolvedValue(1);
});

describe("Canvas delivery transport", () => {
  it("rejects foreign origins and changed owners before reading or reserving an attempt", async () => {
    expect((await POST(request({}, "https://foreign.test"))).status).toBe(403);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect((await POST(request({ ownerId: "d83c8385-c209-4b74-bc78-7c00bc2ab702" }))).status).toBe(403);
    expect(mocks.scope).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it.each([{ canvasDelivery: undefined }, { dedicatedWindowSession: null }, { workflowVersion: 5 }, { institutionOrigin: "https://foreign.test" },
    { queueConfig: { ...scope.queueConfig, assignment: "weekly-extra-credit-quiz" } }, { queueConfig: { ...scope.queueConfig, policy: "one-new" } }])(
    "rejects an unapproved or changed window scope before touching the ledger %j", async patch => {
      mocks.scope.mockResolvedValue({ ...scope, ...patch });
      expect((await POST(request())).status).toBe(409);
      expect(mocks.read).not.toHaveBeenCalled();
    });

  it("rejects an out-of-scope section and records only the owner's hashed attempt identity", async () => {
    expect((await POST(request({ section: "CIS110-022-1268" }))).status).toBe(409);
    const result = await POST(request());
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ phase: "reserve-assessment" });
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith({}, id, "recording-tools", expect.stringMatching(/^canvas-delivery-v1:[0-9a-f]{64}$/),
      { phase: "reserve-assessment", reservationId: id, scopeFingerprint: expect.stringMatching(/^[0-9a-f]{64}$/) }, 0);
  });

  it("returns a conflict on a competing CAS and never retries the reservation", async () => {
    mocks.save.mockRejectedValue(new RecordingAccountConflict());
    expect((await POST(request())).status).toBe(409);
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });
});
