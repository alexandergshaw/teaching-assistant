import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkflowWindowController, type InstanceWindowReply, type InstanceWindowSnapshot } from "./workflow-window-controller";
import type { ManagedInstance, ManagedWorkflow } from "@/lib/recorded-workflow-manager";

const workflow: ManagedWorkflow = { id: "workflow", title: "Window", version: 1, url: "https://example.edu/course", sourceRecordingId: null, sourceRecordingName: null,
  assignmentInstitutionIds: ["school"], recipe: { title: "Window", steps: [{ kind: "manual", target: "Inspect the page", timeSec: 0 }] } };
const instance = (id = "a"): ManagedInstance => ({ id, name: `Instance ${id}`, workflowId: workflow.id, institutionId: "school", windowId: 10, dedicatedWindowSession: `session-${id}` });
const snapshot = (id = "a", extra: Partial<InstanceWindowSnapshot> = {}): InstanceWindowSnapshot => ({ ownerId: "owner", workflowId: workflow.id, instanceId: id,
  institutionId: "school", institutionRevision: 0, url: workflow.url!, windowId: 10, tabId: 20, bindingToken: "browser", dedicatedWindowSession: `session-${id}`, state: "ready", status: "Ready", ...extra });
const image = "data:image/jpeg;base64,YQ==";
let controllers: WorkflowWindowController[];
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(10000); controllers = []; });
afterEach(() => { controllers.forEach(controller => controller.stop()); vi.useRealTimers(); });
function setup(instances = [instance()], custom?: (message: Record<string, unknown>) => Promise<InstanceWindowReply>, claim: (command: object) => Promise<unknown> = vi.fn(async () => ({}))) {
  let accountCurrent = true;
  const send = vi.fn(async (value: object): Promise<InstanceWindowReply> => {
    const message = value as Record<string, unknown>;
    if (custom) return custom(message);
    if (message.action === "workflowWindowStatus") return { bindingToken: "browser", windows: instances.map(item => snapshot(item.id)) };
    return { window: snapshot(String(message.instanceId), { preview: image }) };
  });
  const controller = new WorkflowWindowController({ ownerId: "owner", current: () => accountCurrent, send, claim });
  controllers.push(controller); controller.configure(instances, [workflow]); controller.setDemand(instances.map(item => item.id)); controller.start(true);
  return { controller, send, claim, changeAccount: () => { accountCurrent = false; } };
}
describe("instance preview serial scheduler", () => {
  it("rotates visible child instances with one capture every three seconds and never executes a worker", async () => {
    const { controller, send } = setup([instance("a"), instance("b")]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(send.mock.calls.map(call => (call[0] as Record<string, unknown>).action).filter(action => action === "workflowWindowCapture")).toHaveLength(3);
    expect(send.mock.calls.filter(call => (call[0] as Record<string, unknown>).action === "workflowWindowCapture").map(call => (call[0] as Record<string, unknown>).instanceId)).toEqual(["a", "b", "a"]);
    expect(controller.getSnapshot().views.b.preview).toBe(image);
    expect(send.mock.calls.some(call => /workerStart|replay/.test(String((call[0] as Record<string, unknown>).action)))).toBe(false);
  });
  it("clears images and stops requests when hidden, and spends no captures on collapsed children", async () => {
    const { controller, send } = setup([instance("a"), instance("b")]);
    controller.setDemand(["b"]); await vi.advanceTimersByTimeAsync(0);
    expect(controller.getSnapshot().views.b.preview).toBe(image); expect(controller.getSnapshot().views.a.preview).toBeUndefined();
    controller.setVisible(false); const calls = send.mock.calls.length; await vi.advanceTimersByTimeAsync(30000);
    expect(send).toHaveBeenCalledTimes(calls); expect(controller.getSnapshot().views.b.preview).toBeUndefined();
    controller.setVisible(true); controller.setDemand([]); await vi.advanceTimersByTimeAsync(6000);
    expect(send.mock.calls.filter(call => (call[0] as Record<string, unknown>).action === "workflowWindowCapture")).toHaveLength(1);
  });
  it("drops a delayed capture after an institution A-B-A change or hidden app", async () => {
    let finish: ((reply: InstanceWindowReply) => void) | undefined;
    const { controller } = setup([instance()], async message => message.action === "workflowWindowStatus"
      ? { bindingToken: "browser", windows: [snapshot()] } : new Promise(resolve => { finish = resolve; }));
    await vi.advanceTimersByTimeAsync(0);
    controller.configure([{ ...instance(), institutionId: "other", institutionRevision: 1 }], [workflow]);
    controller.configure([{ ...instance(), institutionRevision: 2 }], [workflow]);
    finish?.({ window: snapshot("a", { preview: image }) }); await Promise.resolve(); await Promise.resolve();
    expect(controller.getSnapshot().views.a.preview).toBeUndefined();
    controller.setVisible(false); expect(controller.getSnapshot().views.a.preview).toBeUndefined();
  });
  it("never displays foreign or non-image payloads and clears previous preview on disconnection", async () => {
    const { controller } = setup([instance()], async message => message.action === "workflowWindowStatus" ? { bindingToken: "browser", windows: [snapshot()] }
      : { window: snapshot("a", { ownerId: "different-owner", preview: "https://external.example/image" }) });
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.getSnapshot().views.a.state).toBe("disconnected"); expect(controller.getSnapshot().views.a.preview).toBeUndefined();
  });
  it("drops an old-window capture held across a same-school dedicated window replacement", async () => {
    let finish: ((reply: InstanceWindowReply) => void) | undefined;
    const { controller } = setup([instance()], async message => message.action === "workflowWindowStatus"
      ? { bindingToken: "browser", windows: [snapshot()] } : new Promise(resolve => { finish = resolve; }));
    await vi.advanceTimersByTimeAsync(0);
    controller.configure([{ ...instance(), windowId: 22, dedicatedWindowSession: "replacement" }], [workflow]);
    finish?.({ window: snapshot("a", { preview: image }) }); await Promise.resolve(); await Promise.resolve();
    expect(controller.getSnapshot().views.a.preview).toBeUndefined();
    expect(controller.getSnapshot().views.a.windowId).not.toBe(10);
  });
  it("confirms a successfully claimed window and captures only its new assignment", async () => {
    let linked = false;
    const operations: string[] = [];
    const { controller } = setup([{ ...instance(), windowId: null, dedicatedWindowSession: undefined }], async message => {
      operations.push(String(message.action));
      if (message.action === "workflowWindowStatus") return { bindingToken: "browser", windows: linked ? [snapshot()] : [] };
      return { window: snapshot("a", message.action === "workflowWindowOpen"
        ? { provisional: true, previousWindowId: null, previousDedicatedWindowSession: null } : { preview: image }) };
    }, async () => { linked = true; operations.push("claim"); });
    await controller.action("a", "workflowWindowOpen");
    expect(operations).toEqual(["workflowWindowStatus", "workflowWindowOpen", "claim", "workflowWindowFocus"]);
    expect(controller.getSnapshot().views.a.windowId).toBe(10);
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.getSnapshot().views.a.preview).toBe(image);
  });
  it("claims a provisional window before confirmation and releases it if claim fails", async () => {
    const operations: string[] = [];
    const claim = vi.fn(async (command: object) => { void command; operations.push("claim"); throw new Error("Another instance edit won"); });
    const { controller, send } = setup([{ ...instance(), windowId: null, dedicatedWindowSession: undefined }], async message => {
      operations.push(String(message.action));
      if (message.action === "workflowWindowStatus") return { bindingToken: "browser", windows: [] };
      return { window: snapshot("a", { provisional: true, previousWindowId: null, previousDedicatedWindowSession: null }) };
    }, claim);
    await controller.action("a", "workflowWindowOpen");
    expect(operations).toEqual(["workflowWindowStatus", "workflowWindowOpen", "claim", "workflowWindowRelease"]);
    expect(claim.mock.calls[0][0]).toMatchObject({ action: "claimWorkflowWindow", instanceId: "a", institutionId: "school", expectedInstitutionRevision: 0 });
    expect(controller.getSnapshot().views.a.status).toContain("Another instance edit");
    expect(send.mock.calls.some(call => (call[0] as Record<string, unknown>).action === "workflowWindowFocus")).toBe(false);
  });
  it("claims a restart repair with the previous dedicated marker and positive closed proof when status has no local record", async () => {
    const claim = vi.fn(async () => ({}));
    const replacement = { windowId: 22, dedicatedWindowSession: "new-session" };
    const { controller } = setup([instance()], async message => {
      if (message.action === "workflowWindowStatus") return { bindingToken: "browser", windows: [] };
      return { window: snapshot("a", { ...replacement, ...(message.action === "workflowWindowOpen"
        ? { provisional: true, previousWindowId: 10, previousDedicatedWindowSession: "session-a", previousWindowClosed: true }
        : { preview: image }) }) };
    }, claim);
    await controller.action("a", "workflowWindowOpen");
    expect(claim).toHaveBeenCalledWith({ action: "claimWorkflowWindow", workflowId: "workflow", instanceId: "a", institutionId: "school",
      expectedInstitutionRevision: 0, url: workflow.url, ...replacement, previousWindowId: 10, previousDedicatedWindowSession: "session-a", previousWindowClosed: true });
    expect(controller.getSnapshot().views.a).toMatchObject(replacement);
  });
});
