import { normalizeWorkflowUrl, type ManagedInstance, type ManagedWorkflow } from "@/lib/recorded-workflow-manager";

export type InstanceWindowSnapshot = {
  ownerId: string; workflowId: string; instanceId: string; institutionId: string; institutionRevision?: number; url: string; windowId: number; tabId: number;
  bindingToken: string; dedicatedWindowSession: string;
  state: "opened" | "ready" | "permission-required" | "blocked" | "closed";
  status: string; preview?: string; consentRequired?: boolean; provisional?: boolean;
  previousWindowId?: number | null; previousDedicatedWindowSession?: string | null; previousWindowClosed?: boolean;
};
export type InstanceWindowReply = { window?: InstanceWindowSnapshot; windows?: InstanceWindowSnapshot[]; bindingToken?: string };
export type InstanceWindowView = {
  url: string; institutionId: string; institutionRevision: number; state: InstanceWindowSnapshot["state"] | "unopened" | "disconnected";
  status: string; windowId?: number; dedicatedWindowSession?: string; preview?: string; capturedAt?: number; busy?: boolean;
};
type Target = { instance: ManagedInstance; url: string; revision: number };
type Dependencies = {
  ownerId: string; current(): boolean;
  send(message: object): Promise<InstanceWindowReply>;
  claim(command: object): Promise<unknown>;
};
const captureInterval = 3000;
const statusInterval = 15000;
const previewImage = (value: unknown): value is string => typeof value === "string" && value.length <= 8 * 1024 * 1024 && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
const describe = (error: unknown) => error instanceof Error ? error.message : "The Chrome companion could not be reached.";

/** One serial scheduler for every instance in a view; pixels exist only in this memory. */
export class WorkflowWindowController {
  private targets = new Map<string, Target>();
  private views: Record<string, InstanceWindowView> = {};
  private snapshot = { views: this.views, visible: false };
  private listeners = new Set<() => void>();
  private chain: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private bindingToken = "";
  private active = false;
  private visible = false;
  private lastStatus = 0;
  private lastCapture = -Infinity;
  private cursor = 0;
  private revision = 0;
  private pending = new Set<string>();
  private demand = new Set<string>();
  constructor(private dependencies: Dependencies) {}
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.snapshot;
  private emit() { this.snapshot = { views: this.views, visible: this.visible }; this.listeners.forEach(listener => listener()); }
  private valid(target: Target) {
    return this.active && this.dependencies.current() && this.targets.get(target.instance.id)?.revision === target.revision;
  }
  private matches(target: Target, window: InstanceWindowSnapshot, provisional = false) {
    return window.ownerId === this.dependencies.ownerId && window.workflowId === target.instance.workflowId &&
      window.instanceId === target.instance.id && window.institutionId === target.instance.institutionId &&
      (window.institutionRevision ?? 0) === (target.instance.institutionRevision ?? 0) && window.url === target.url && window.bindingToken === this.bindingToken &&
      (provisional || (window.windowId === target.instance.windowId && window.dedicatedWindowSession === target.instance.dedicatedWindowSession));
  }
  configure(instances: readonly ManagedInstance[], workflows: readonly ManagedWorkflow[]) {
    const next = new Map<string, Target>();
    for (const instance of instances) {
      if (instance.archivedQueueRun) continue;
      const workflow = workflows.find(item => item.id === instance.workflowId);
      let url: string | null = null;
      try { url = normalizeWorkflowUrl(workflow?.url); } catch { /* Unsupported addresses never become browser requests. */ }
      if (url) {
        const previous = this.targets.get(instance.id);
        const revision = previous?.url === url && previous.instance.institutionId === instance.institutionId &&
          (previous.instance.institutionRevision ?? 0) === (instance.institutionRevision ?? 0) && previous.instance.windowId === instance.windowId &&
          previous.instance.dedicatedWindowSession === instance.dedicatedWindowSession ? previous.revision : ++this.revision;
        next.set(instance.id, { instance, url, revision });
      }
    }
    this.targets = next;
    this.views = Object.fromEntries([...next].map(([id, target]) => [id, this.views[id]?.url === target.url && this.views[id]?.institutionId === target.instance.institutionId &&
      this.views[id]?.institutionRevision === (target.instance.institutionRevision ?? 0) && this.views[id]?.windowId === target.instance.windowId &&
      this.views[id]?.dedicatedWindowSession === target.instance.dedicatedWindowSession ? this.views[id] :
      { url: target.url, institutionId: target.instance.institutionId, institutionRevision: target.instance.institutionRevision ?? 0, state: "unopened", status: "Open this instance's URL in its own Chrome window." }]));
    this.lastStatus = 0; this.emit();
  }
  start(visible: boolean) { this.active = true; this.setVisible(visible); }
  setDemand(ids: string[]) {
    this.demand = new Set(ids);
    this.views = Object.fromEntries(Object.entries(this.views).map(([id, view]) => [id, this.demand.has(id) ? view : { ...view, preview: undefined, capturedAt: undefined }]));
    this.emit();
  }
  stop() { this.active = false; clearTimeout(this.timer); this.timer = undefined; this.views = {}; this.bindingToken = ""; this.emit(); }
  setVisible(visible: boolean) {
    this.visible = visible; clearTimeout(this.timer); this.timer = undefined;
    if (!visible) this.views = Object.fromEntries(Object.entries(this.views).map(([id, value]) => [id, { ...value, preview: undefined, capturedAt: undefined }]));
    this.emit();
    if (visible && this.active) this.schedule(0);
  }
  private schedule(delay = captureInterval) {
    if (!this.active || !this.visible || !this.dependencies.current()) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.enqueue(() => this.tick()).finally(() => this.schedule()); }, delay);
  }
  private enqueue(work: () => Promise<void>) {
    const result = this.chain.then(async () => { if (this.active && this.dependencies.current()) await work(); });
    this.chain = result.catch(() => {}); return result;
  }
  private apply(target: Target, window: InstanceWindowSnapshot, capture = false) {
    if (!this.valid(target) || !this.matches(target, window)) return;
    const previous = this.views[target.instance.id];
    const image = capture && this.visible && this.demand.has(target.instance.id) && window.state === "ready" && previewImage(window.preview) ? window.preview : undefined;
    this.views = { ...this.views, [target.instance.id]: { url: target.url, institutionId: target.instance.institutionId, institutionRevision: target.instance.institutionRevision ?? 0, state: window.state, status: window.status,
      windowId: window.windowId, dedicatedWindowSession: window.dedicatedWindowSession, busy: this.pending.has(target.instance.id),
      preview: image ?? (!capture && window.state === "ready" && this.visible ? previous?.preview : undefined),
      capturedAt: image ? Date.now() : !capture && window.state === "ready" && this.visible ? previous?.capturedAt : undefined } };
    this.emit();
  }
  private fail(target: Target, error: unknown) {
    if (!this.valid(target)) return;
    this.views = { ...this.views, [target.instance.id]: { url: target.url, institutionId: target.instance.institutionId, institutionRevision: target.instance.institutionRevision ?? 0, state: "disconnected", status: describe(error), busy: this.pending.has(target.instance.id) } }; this.emit();
  }
  private async status() {
    const reply = await this.dependencies.send({ action: "workflowWindowStatus", ownerId: this.dependencies.ownerId, instanceIds: [...this.targets.keys()] });
    if (!this.active || !this.dependencies.current()) return;
    if (!Array.isArray(reply.windows) || !reply.bindingToken) throw new Error("Update and enable the Chrome companion to use dedicated instance windows.");
    this.bindingToken = reply.bindingToken; this.lastStatus = Date.now();
    for (const target of this.targets.values()) {
      const found = reply.windows.find(window => window.instanceId === target.instance.id && window.url === target.url);
      if (found && this.matches(target, found)) this.apply(target, found);
      else {
        this.views = { ...this.views, [target.instance.id]: { url: target.url, institutionId: target.instance.institutionId, institutionRevision: target.instance.institutionRevision ?? 0, state: "unopened", status: "Open this instance's URL in its own Chrome window." } };
      }
    }
    this.emit();
  }
  private command(action: string, target: Target) {
    return { action, ownerId: this.dependencies.ownerId, workflowId: target.instance.workflowId,
      instanceId: target.instance.id, institutionId: target.instance.institutionId, institutionRevision: target.instance.institutionRevision ?? 0, url: target.url, bindingToken: this.bindingToken };
  }
  private async tick() {
    if (!this.visible || !this.targets.size) return;
    try { if ((!this.bindingToken && !this.lastStatus) || Date.now() - this.lastStatus >= statusInterval) await this.status(); }
    catch (error) { this.lastStatus = Date.now(); for (const target of this.targets.values()) this.fail(target, error); return; }
    if (!this.bindingToken || !this.visible || !this.dependencies.current() || Date.now() - this.lastCapture < captureInterval) return;
    const eligible = [...this.targets.values()].filter(target => this.demand.has(target.instance.id) && ["ready", "opened", "permission-required"].includes(this.views[target.instance.id]?.state));
    if (!eligible.length) return;
    const target = eligible[this.cursor++ % eligible.length];
    this.lastCapture = Date.now();
    try {
      const reply = await this.dependencies.send(this.command("workflowWindowCapture", target));
      if (reply.window && this.visible) {
        if (!this.matches(target, reply.window) || (reply.window.state === "ready" && !previewImage(reply.window.preview))) throw new Error("The companion returned no verified current image for this instance.");
        this.apply(target, reply.window, true);
      }
      else if (this.valid(target) && this.visible) throw new Error("The companion returned no current window preview.");
    } catch (error) { this.fail(target, error); }
  }
  action(instanceId: string, action: "workflowWindowOpen" | "workflowWindowFocus" | "workflowWindowConsent" | "retry") {
    const initialTarget = this.targets.get(instanceId);
    if (!initialTarget || !this.valid(initialTarget) || this.pending.has(instanceId)) return Promise.resolve();
    this.pending.add(instanceId); this.views = { ...this.views, [instanceId]: { ...this.views[instanceId], busy: true } }; this.emit();
    return this.enqueue(async () => {
      let target = initialTarget;
      try {
        await this.status();
        if (!this.valid(target)) return;
        if (action === "retry") { await this.tick(); return; }
        const reply = await this.dependencies.send(this.command(action, target));
        const result = reply.window;
        if (!result || !this.matches(target, result, result.provisional === true && action === "workflowWindowOpen")) throw new Error("The companion returned no verified instance window. Update it and retry.");
        if (result.provisional) {
          try {
            if (!this.valid(target)) throw new Error("The account or saved workflow URL changed before the window was linked.");
            if (!Number.isInteger(result.windowId) || result.windowId < 0 || !result.dedicatedWindowSession ||
              (result.previousWindowId ?? null) !== target.instance.windowId ||
              (result.previousDedicatedWindowSession ?? null) !== (target.instance.dedicatedWindowSession ?? null)) {
              throw new Error("The selected instance window changed before it could be linked. Refresh the library.");
            }
            await this.dependencies.claim({ action: "claimWorkflowWindow", workflowId: target.instance.workflowId, instanceId, institutionId: target.instance.institutionId, expectedInstitutionRevision: target.instance.institutionRevision ?? 0,
              url: target.url, windowId: result.windowId, dedicatedWindowSession: result.dedicatedWindowSession,
              previousWindowId: result.previousWindowId ?? null, previousDedicatedWindowSession: result.previousDedicatedWindowSession ?? null,
              ...(result.previousWindowClosed ? { previousWindowClosed: true } : {}) });
          } catch (error) {
            await this.dependencies.send(this.command("workflowWindowRelease", target)).catch(() => {}); throw error;
          }
          const current = this.targets.get(instanceId);
          if (!this.active || !this.dependencies.current() || !current || current.url !== target.url ||
            current.instance.institutionId !== target.instance.institutionId ||
            (current.instance.institutionRevision ?? 0) !== (target.instance.institutionRevision ?? 0)) return;
          if (current.revision !== target.revision && (current.instance.windowId !== result.windowId || current.instance.dedicatedWindowSession !== result.dedicatedWindowSession)) return;
          // Advance only this confirmed CAS result, so delayed old-window images cannot survive a reopen.
          target = { ...current, instance: { ...current.instance, windowId: result.windowId, dedicatedWindowSession: result.dedicatedWindowSession }, revision: ++this.revision };
          this.targets.set(instanceId, target);
          const confirmed = await this.dependencies.send(this.command("workflowWindowFocus", target));
          if (!confirmed.window || !this.matches(target, confirmed.window)) throw new Error("The saved window could not be confirmed. Retry its status before opening another window.");
          this.apply(target, confirmed.window);
        } else this.apply(target, result);
      } catch (error) { this.fail(target, error); }
      finally {
        this.pending.delete(instanceId);
        if (this.valid(target)) { this.views = { ...this.views, [instanceId]: { ...this.views[instanceId], busy: false } }; this.emit(); }
      }
    });
  }
}
