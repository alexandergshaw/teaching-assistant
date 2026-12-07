import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), client: vi.fn(), change: vi.fn(), read: vi.fn(), scope: vi.fn(), windowScope: vi.fn() }));
vi.mock("@/lib/supabase/auth", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/supabase/auth")>(), requireAppOwner: mocks.auth,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/recorded-workflow-manager-storage", () => ({ changeWorkflowManager: mocks.change, getWorkflowManager: mocks.read, getInstanceScope: mocks.scope, getWorkflowWindowScope: mocks.windowScope }));
import { GET, POST } from "./route";
import { SERVICE_UNAVAILABLE_MESSAGE } from "@/lib/supabase/auth";
import { WorkflowManagerError } from "@/lib/recorded-workflow-manager";

const db = {};
function request(body: unknown = { action: "assign" }, owner: string | null = "owner-a") {
  const headers = new Headers({ "content-type": "application/json" });
  if (owner !== null) headers.set("x-workflow-owner", owner);
  return new Request("https://app.test/api/recorded-grading-workflows", { method: "POST", headers, body: JSON.stringify(body) });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ id: "owner-a" }); mocks.client.mockResolvedValue(db);
  mocks.read.mockImplementation(async (_db, ownerId) => ({ ownerId, workflows: [], instances: [], institutions: [] }));
});

describe("authenticated recorded workflow route", () => {
  it.each(["renameWorkflow", "renameInstance"])("forwards account-scoped %s commands through the existing write boundary", async action => {
    const command = { action, workflowId: "workflow", previousName: "Old browser", name: "New browser", ...(action === "renameInstance" ? { instanceId: "instance" } : {}) };
    const result = await POST(request(command));
    expect(result.status).toBe(200);
    expect(mocks.change).toHaveBeenCalledExactlyOnceWith(db, "owner-a", command);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect((await POST(request(command, "owner-b"))).status).toBe(403);
    expect(mocks.change).toHaveBeenCalledTimes(1);
  });
  it.each([null, { source: "strayer-needs-grading", courseCode: "CIS376", sections: "all", assignment: "weekly-extra-credit-quiz", weeks: [], policy: "one-new" }])("returns saved workflow version and nullable validated queue authorization %#", async queueConfig => {
    const scope = { ownerId: "owner-a", windowId: 11, institutionId: "school@old", institutionOrigin: "https://canvas.strayer.edu", bindingToken: "binding", workflowVersion: 2, queueConfig };
    mocks.scope.mockResolvedValue(scope);
    const response = await GET(new Request("https://app.test/api/recorded-grading-workflows?probe=owner&workflowId=workflow&instanceId=instance", { headers: { origin: "chrome-extension://faemikklcnkaoaopggpgelpdlgkdbkpf" } }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(scope);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("returns only the authenticated saved bookmark through the dedicated window probe", async () => {
    const workflowId = "11111111-1111-4111-8111-111111111111";
    const instanceId = "22222222-2222-4222-8222-222222222222";
    const result = { ownerId: "owner-a", workflowId, instanceId, url: "https://example.test/course", windowId: null, bindingToken: null, dedicatedWindowSession: null, institutionId: "school", institutionOrigin: "https://school.test" };
    mocks.windowScope.mockResolvedValue(result);
    const origin = "chrome-extension://faemikklcnkaoaopggpgelpdlgkdbkpf";
    const response = await GET(new Request(`https://app.test/api/recorded-grading-workflows?probe=workflowWindow&workflowId=${workflowId}&instanceId=${instanceId}`, { headers: { origin, "sec-fetch-site": "cross-site" } }));
    expect(response.status).toBe(200); expect(await response.json()).toEqual(result);
    expect(mocks.windowScope).toHaveBeenCalledExactlyOnceWith(db, "owner-a", workflowId, instanceId);
    expect(response.headers.get("access-control-allow-origin")).toBe(origin);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.scope).not.toHaveBeenCalled(); expect(mocks.change).not.toHaveBeenCalled();
  });
  it("fails closed for a missing bookmark, missing ID and stale account window probe", async () => {
    const base = "https://app.test/api/recorded-grading-workflows?probe=workflowWindow";
    expect((await GET(new Request(base))).status).toBe(400);
    expect((await GET(new Request(base + "&workflowId=missing"))).status).toBe(400);
    expect(mocks.client).not.toHaveBeenCalled();
    mocks.windowScope.mockRejectedValue(new WorkflowManagerError("This workflow no longer has an available URL.", 404));
    expect((await GET(new Request(base + "&workflowId=missing&instanceId=missing"))).status).toBe(404);
    const calls = mocks.windowScope.mock.calls.length;
    expect((await GET(new Request(base + "&workflowId=missing&instanceId=missing", { headers: { "x-workflow-owner": "owner-b" } }))).status).toBe(403);
    expect(mocks.windowScope).toHaveBeenCalledTimes(calls);
    expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.change).not.toHaveBeenCalled();
  });
  it.each([["https://foreign.test", "GET"], ["chrome-extension://other", "GET"], ["chrome-extension://faemikklcnkaoaopggpgelpdlgkdbkpf", "POST"]])("restricts dedicated window probe origin/method %#", async (origin, method) => {
    const req = new Request("https://app.test/api/recorded-grading-workflows?probe=workflowWindow&workflowId=one", { method, headers: { origin, "sec-fetch-site": "cross-site" } });
    expect((await (method === "GET" ? GET(req) : POST(req))).status).toBe(403);
    expect(mocks.auth).not.toHaveBeenCalled(); expect(mocks.client).not.toHaveBeenCalled();
  });
  it("reads only the authenticated instance scope for a paired companion probe", async () => {
    const workflowId = "11111111-1111-4111-8111-111111111111";
    const instanceId = "22222222-2222-4222-8222-222222222222";
    const scope = { ownerId: "owner-a", windowId: 11, institutionId: "school@old", institutionOrigin: "https://school.test", bindingToken: "33333333-3333-4333-8333-333333333333" };
    mocks.scope.mockResolvedValue(scope);
    const response = await GET(new Request(`https://app.test/api/recorded-grading-workflows?probe=owner&workflowId=${workflowId}&instanceId=${instanceId}`, { headers: { origin: "chrome-extension://faemikklcnkaoaopggpgelpdlgkdbkpf" } }));
    expect(response.status).toBe(200); expect(await response.json()).toEqual(scope);
    expect(mocks.scope).toHaveBeenCalledExactlyOnceWith(db, "owner-a", workflowId, instanceId);
    expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.change).not.toHaveBeenCalled();
  });
  it.each(["workflowId=one", "instanceId=two"])("rejects an incomplete scoped probe %s before storage", async query => {
    const response = await GET(new Request(`https://app.test/api/recorded-grading-workflows?probe=owner&${query}`));
    expect(response.status).toBe(400); expect(mocks.scope).not.toHaveBeenCalled(); expect(mocks.client).not.toHaveBeenCalled();
  });
  it("does not replace revoked scope with unscoped identity or saved workflow data", async () => {
    mocks.scope.mockRejectedValue(new WorkflowManagerError("This instance no longer has a verified assignment and window.", 404));
    const response = await GET(new Request("https://app.test/api/recorded-grading-workflows?probe=owner&workflowId=one&instanceId=two"));
    expect(response.status).toBe(404); expect(await response.json()).toEqual({ error: "This instance no longer has a verified assignment and window." });
    expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.change).not.toHaveBeenCalled();
  });
  it("returns only authenticated owner identity to the exact companion probe without touching stored data", async () => {
    const origin = "chrome-extension://faemikklcnkaoaopggpgelpdlgkdbkpf";
    for (const ownerId of ["owner-a", "owner-b", "owner-a"]) {
      mocks.auth.mockResolvedValue({ id: ownerId, email: "private@example.test", token: "private" });
      const response = await GET(new Request("https://app.test/api/recorded-grading-workflows?probe=owner", {
        headers: { origin, "sec-fetch-site": "cross-site" },
      }));
      expect(response.status).toBe(200); expect(await response.json()).toEqual({ ownerId });
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("access-control-allow-origin")).toBe(origin);
      expect(response.headers.get("access-control-allow-credentials")).toBe("true");
      expect(response.headers.get("vary")).toBe("Origin");
    }
    expect(mocks.client).not.toHaveBeenCalled(); expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.change).not.toHaveBeenCalled();
  });
  it.each([
    ["chrome-extension://other", "?probe=owner", "GET"],
    ["https://foreign.test", "?probe=owner", "GET"],
    ["chrome-extension://faemikklcnkaoaopggpgelpdlgkdbkpf", "", "GET"],
    ["chrome-extension://faemikklcnkaoaopggpgelpdlgkdbkpf", "?probe=owner", "POST"],
  ])("does not extend probe privileges to other origins, data reads or writes %#", async (origin, query, method) => {
    const req = new Request(`https://app.test/api/recorded-grading-workflows${query}`, { method, headers: { origin, "sec-fetch-site": "cross-site", "x-workflow-owner": "owner-a" } });
    const response = await (method === "GET" ? GET(req) : POST(req));
    expect(response.status).toBe(403); expect(mocks.auth).not.toHaveBeenCalled();
    expect(response.headers.get("access-control-allow-origin")).toBeNull(); expect(mocks.client).not.toHaveBeenCalled();
  });
  it("refuses a stale-account probe and a signed-out companion", async () => {
    const req = () => new Request("https://app.test/api/recorded-grading-workflows?probe=owner", { headers: { origin: "chrome-extension://faemikklcnkaoaopggpgelpdlgkdbkpf", "x-workflow-owner": "owner-b" } });
    expect((await GET(req())).status).toBe(403);
    mocks.auth.mockRejectedValue(new Error("Unauthorized"));
    expect((await GET(req())).status).toBe(401);
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it.each([{ origin: "https://foreign.test" }, { "sec-fetch-site": "cross-site" }])("refuses cross-site commands before authentication %#", async headers => {
    const req = request(); Object.entries(headers).forEach(([key, value]) => req.headers.set(key, value));
    expect((await POST(req)).status).toBe(403);
    expect(mocks.auth).not.toHaveBeenCalled(); expect(mocks.client).not.toHaveBeenCalled();
  });
  it.each([["Unauthorized", 401], [SERVICE_UNAVAILABLE_MESSAGE, 503]])("maps account failure safely %#", async (message, status) => {
    mocks.auth.mockRejectedValue(new Error(String(message)));
    const req = request(); const body = vi.spyOn(req, "body", "get");
    const response = await POST(req);
    expect(response.status).toBe(status); expect(body).not.toHaveBeenCalled();
    expect(mocks.change).not.toHaveBeenCalled(); expect(mocks.read).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it.each([null, "owner-b"])("refuses absent or stale owner header %s before writes", async owner => {
    expect((await POST(request({}, owner))).status).toBe(403);
    expect(mocks.client).not.toHaveBeenCalled(); expect(mocks.change).not.toHaveBeenCalled();
  });
  it("isolates account A, B, then A and refuses stale reads after swap", async () => {
    for (const ownerId of ["owner-a", "owner-b", "owner-a"]) {
      mocks.auth.mockResolvedValue({ id: ownerId });
      const response = await GET(new Request("https://app.test/api/recorded-grading-workflows", { headers: { "x-workflow-owner": ownerId } }));
      expect(await response.json()).toMatchObject({ ownerId });
      expect(mocks.read).toHaveBeenLastCalledWith(db, ownerId);
    }
    mocks.auth.mockResolvedValue({ id: "owner-b" });
    const calls = mocks.read.mock.calls.length;
    expect((await GET(new Request("https://app.test/api/recorded-grading-workflows", { headers: { "x-workflow-owner": "owner-a" } }))).status).toBe(403);
    expect(mocks.read).toHaveBeenCalledTimes(calls);
  });
  it("passes only the authenticated owner to storage and reads its settled result", async () => {
    const command = { action: "assign", ownerId: "foreign-owner" };
    const response = await POST(request(command));
    expect(response.status).toBe(200);
    expect(mocks.change).toHaveBeenCalledExactlyOnceWith(db, "owner-a", command);
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith(db, "owner-a");
    expect(mocks.change.mock.invocationCallOrder[0]).toBeLessThan(mocks.read.mock.invocationCallOrder[0]);
  });
  it.each([null, [], "text", 4])("refuses non-object commands %#", async body => {
    expect((await POST(request(body))).status).toBe(400); expect(mocks.change).not.toHaveBeenCalled();
  });
  it("rejects malformed JSON and oversized bodies without mutation", async () => {
    for (const body of ["{", JSON.stringify({ data: "x".repeat(262145) })]) {
      const req = new Request("https://app.test/api/recorded-grading-workflows", { method: "POST", headers: { "content-type": "application/json", "x-workflow-owner": "owner-a" }, body });
      expect((await POST(req)).status).toBe(400);
    }
    expect(mocks.change).not.toHaveBeenCalled();
  });
  it("preserves command conflicts and redacts unexpected storage details", async () => {
    mocks.change.mockRejectedValueOnce(new WorkflowManagerError("Refresh this assignment.", 409));
    const conflict = await POST(request()); expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: "Refresh this assignment." });
    mocks.change.mockRejectedValueOnce(new Error("private database token"));
    const failure = await POST(request()); expect(failure.status).toBe(503);
    expect(await failure.text()).not.toContain("private database token"); expect(mocks.read).not.toHaveBeenCalled();
  });
});
