import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  readSessionDiagnosticLogState, resetSessionDiagnosticLogForTests,
} from "@/lib/session-diagnostic-log";
import { startQuickStartLoad } from "./useQuickStart";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/app/actions/quick-start", () => ({ listQuickStartAction: request }));
vi.mock("@/context/SupabaseProvider", () => ({ useSupabase: vi.fn() }));

const snapshot = (accountId: string) => ({ epoch: Symbol(), identity: { accountId, sessionId: accountId } });
const reply = { ownerId: "alpha", schools: [{ name: "Hidden School", courses: [{ name: "Private" }] }], errors: [] };
let current = snapshot("alpha");
const auth = { snapshot: () => current, subscribe: () => () => {} };

describe("Quick Start request lifecycle", () => {
  beforeEach(() => {
    request.mockReset();
    current = snapshot("alpha");
    resetSessionDiagnosticLogForTests("2026-10-01T00:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 1));
  });
  afterEach(() => vi.useRealTimers());

  it("sends the local day and logs aggregate counts only", async () => {
    const publish = vi.fn();
    request.mockResolvedValue(reply);
    startQuickStartLoad(auth, publish);
    await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledWith("alpha", "2026-10-01");
    expect(publish).toHaveBeenCalledWith({ schools: reply.schools, errors: [] });
    const { entries } = readSessionDiagnosticLogState();
    expect(entries).toMatchObject([{ operation: "quick_start_load", outcome: "success", durationMs: 0,
      detail: { schoolCount: 1, courseCount: 1, errorCount: 0 } }]);
    expect(JSON.stringify(entries)).not.toMatch(/alpha|Hidden School|Private/);
  });

  it("retires late work through account changes even if the original account comes back", async () => {
    const publish = vi.fn();
    let complete!: (result: typeof reply) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const cancel = startQuickStartLoad(auth, publish);
    await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledTimes(1);
    current = snapshot("beta");
    current = snapshot("alpha");
    complete(reply);
    await vi.advanceTimersByTimeAsync(0);
    cancel?.();
    expect(publish).not.toHaveBeenCalled();
    expect(readSessionDiagnosticLogState().entries).toEqual([]);
  });

  it("never publishes another owner's response or a canceled request", async () => {
    const publish = vi.fn();
    request.mockResolvedValue({ ...reply, ownerId: "beta" });
    startQuickStartLoad(auth, publish)?.();
    startQuickStartLoad(auth, publish);
    await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledTimes(1);
    expect(publish.mock.calls).toEqual([[{ schools: [], errors: [expect.stringMatching(/Sign in/)] }]]);
    expect(readSessionDiagnosticLogState().entries[0].outcome).toBe("failure");
  });

  it("bounds hangs, permits retry and ignores a stale completion after retry", async () => {
    const publish = vi.fn();
    let complete!: (result: typeof reply) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
      .mockRejectedValueOnce(new Error("private provider detail")).mockResolvedValueOnce(reply);
    startQuickStartLoad(auth, publish);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(publish.mock.calls[0][0].errors[0]).toMatch(/too long/);
    startQuickStartLoad(auth, publish);
    await vi.advanceTimersByTimeAsync(0);
    expect(publish.mock.calls[1][0].errors[0]).toMatch(/Could not load/);
    startQuickStartLoad(auth, publish);
    await vi.advanceTimersByTimeAsync(0);
    complete({ ...reply, schools: [] });
    await vi.advanceTimersByTimeAsync(0);
    expect(publish).toHaveBeenCalledTimes(3);
    expect(publish).toHaveBeenLastCalledWith({ schools: reply.schools, errors: [] });
    expect(JSON.stringify([readSessionDiagnosticLogState().entries, publish.mock.calls])).not.toContain("provider detail");
  });
});
