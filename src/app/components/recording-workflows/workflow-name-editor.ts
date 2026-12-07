type NameTarget = { workflowId: string; instanceId?: string };
type Dependencies = { current(): boolean; request(command: object): Promise<unknown>; perform(operation: () => Promise<void>): Promise<void> };
type NameEdit = { editing: boolean; value: string; previousName: string; saving: boolean; error: string; focus?: "input" | "trigger" };

export class WorkflowNameEditor {
  private state: NameEdit = { editing: false, value: "", previousName: "", saving: false, error: "" };
  private listeners = new Set<() => void>();
  constructor(private target: NameTarget, private dependencies: Dependencies) {}
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.state;
  private set(change: Partial<NameEdit>) { this.state = { ...this.state, ...change }; this.listeners.forEach(listener => listener()); }
  begin(name: string) {
    if (!this.dependencies.current() || this.state.saving) return;
    this.set({ editing: true, value: name, previousName: name, error: "", focus: "input" });
  }
  change(value: string) { if (!this.state.saving) this.set({ value, error: "" }); }
  cancel() { if (!this.state.saving) this.set({ editing: false, error: "", focus: "trigger" }); }
  focused() { if (this.state.focus) this.set({ focus: undefined }); }
  async key(key: string) {
    if (key === "Escape") this.cancel();
    if (key === "Enter") await this.save();
  }
  async save() {
    if (!this.state.editing || this.state.saving || !this.dependencies.current()) return;
    const name = this.state.value.trim();
    if (!name || name.length > 120 || /[\u0000-\u001f]/.test(name)) {
      this.set({ error: "Use a name of 1–120 characters without control characters.", focus: "input" }); return;
    }
    const previousName = this.state.previousName;
    if (name === previousName) { this.cancel(); return; }
    this.set({ saving: true, error: "", focus: undefined });
    let attempted = false;
    try {
      await this.dependencies.perform(async () => {
        attempted = true;
        try {
          await this.dependencies.request({ action: this.target.instanceId ? "renameInstance" : "renameWorkflow", ...this.target, previousName, name });
          if (this.dependencies.current()) this.set({ editing: false, saving: false, error: "", focus: "trigger" });
        } catch (error) {
          if (this.dependencies.current()) this.set({ saving: false, error: error instanceof Error ? error.message : "The name could not be saved.", focus: "input" });
        }
      });
    } catch (error) {
      if (this.dependencies.current()) this.set({ saving: false, error: error instanceof Error ? error.message : "The name could not be saved.", focus: "input" });
    } finally {
      if (this.dependencies.current() && !attempted) this.set({ saving: false, error: "Another operation is running. Retry Save name.", focus: "input" });
    }
  }
}
