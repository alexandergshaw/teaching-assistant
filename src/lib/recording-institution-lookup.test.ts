import { afterEach, describe, expect, it, vi } from "vitest";
import { RECORDING_INSTITUTION_WAIT_MS, requestRecordingInstitutionLookup } from "./recording-institution-lookup";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Recording institution transport", () => {
  it("starts both HTTP reads immediately and returns institutions while deck listing is still pending", async () => {
    const releases: ((response: Response) => void)[] = [];
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => releases.push(resolve)));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    const deckRequest = requestRecordingInstitutionLookup("decks", "a", signal);
    const profileRequest = requestRecordingInstitutionLookup("institutions", "a", signal);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenLastCalledWith("/api/recording-institutions?kind=institutions", expect.objectContaining({ headers: { "X-Recording-Account": "a" }, credentials: "same-origin", cache: "no-store" }));
    releases[1](Response.json([{ acronym: "MIDLAND", fullName: "Midland University" }]));
    await expect(profileRequest).resolves.toEqual([{ acronym: "MIDLAND", fullName: "Midland University" }]);
    releases[0](Response.json([]));
    await expect(deckRequest).resolves.toEqual([]);
  });
  it("aborts a genuinely stalled request at the existing deadline and allows an independent retry", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn()
      .mockImplementationOnce((_url: string, { signal }: RequestInit) => new Promise<Response>((_resolve, reject) => signal?.addEventListener("abort", () => reject(signal.reason), { once: true })))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    const first = expect(requestRecordingInstitutionLookup("institutions", "a", signal)).rejects.toMatchObject({ reason: "timeout" });
    await vi.advanceTimersByTimeAsync(RECORDING_INSTITUTION_WAIT_MS);
    await first;
    await expect(requestRecordingInstitutionLookup("institutions", "a", signal)).resolves.toEqual([]);
  });
  it("retires requests on account switch or view exit and classifies session, service, and network failures", async () => {
    const fetcher = vi.fn()
      .mockImplementationOnce((_url: string, { signal }: RequestInit) => new Promise<Response>((_resolve, reject) => signal?.addEventListener("abort", () => reject(signal.reason), { once: true })))
      .mockResolvedValueOnce(Response.json(null, { status: 403 }))
      .mockResolvedValueOnce(Response.json(null, { status: 503 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetcher);
    const oldAccount = new AbortController();
    const old = expect(requestRecordingInstitutionLookup("institutions", "a", oldAccount.signal)).rejects.toMatchObject({ name: "AbortError" });
    oldAccount.abort();
    await old;
    const current = new AbortController().signal;
    await expect(requestRecordingInstitutionLookup("institutions", "b", current)).rejects.toMatchObject({ reason: "session" });
    await expect(requestRecordingInstitutionLookup("institutions", "b", current)).rejects.toMatchObject({ reason: "service" });
    await expect(requestRecordingInstitutionLookup("institutions", "b", current)).rejects.toMatchObject({ reason: "network" });
  });
});
