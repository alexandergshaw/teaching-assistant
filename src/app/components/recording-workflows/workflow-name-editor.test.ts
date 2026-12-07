import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { describe, expect, it, vi } from "vitest";
import { WorkflowNameEditor } from "./workflow-name-editor";
import { WorkflowNameControl } from "./WorkflowName";

function fixture(instanceId?: string) {
  const dependencies = { current: () => true, request: vi.fn<(command: object) => Promise<object>>(async () => ({})), perform: vi.fn(async (operation: () => Promise<void>) => operation()) };
  const controller = new WorkflowNameEditor({ workflowId: "workflow", ...(instanceId ? { instanceId } : {}) }, dependencies);
  return { dependencies, controller };
}
const render = (controller: WorkflowNameEditor, worker = false, busy = false) => {
  const root = parse(renderToStaticMarkup(createElement(WorkflowNameControl, { name: "Old name", worker, controller, busy })));
  root.querySelectorAll("style").forEach(style => style.remove()); return root;
};

describe("inline workflow and worker renaming", () => {
  it.each([undefined, "instance"])("Enter saves a trimmed name for %s using its exact captured prior name", async instanceId => {
    const { controller, dependencies } = fixture(instanceId);
    controller.begin("  Old name  "); controller.change("  New name  "); await controller.key("Enter");
    expect(dependencies.request).toHaveBeenCalledWith({ action: instanceId ? "renameInstance" : "renameWorkflow", workflowId: "workflow",
      ...(instanceId ? { instanceId } : {}), previousName: "  Old name  ", name: "New name" });
    expect(controller.getSnapshot()).toMatchObject({ editing: false, saving: false, focus: "trigger" });
  });
  it("Escape discards the edit without dispatching and requests focus back on Rename", async () => {
    const { controller, dependencies } = fixture(); controller.begin("Old name"); controller.change("Unused"); await controller.key("Escape");
    expect(controller.getSnapshot()).toMatchObject({ editing: false, focus: "trigger" }); expect(dependencies.request).not.toHaveBeenCalled();
    controller.focused(); expect(controller.getSnapshot().focus).toBeUndefined();
    controller.begin("Latest saved name"); expect(controller.getSnapshot()).toMatchObject({ value: "Latest saved name", previousName: "Latest saved name", focus: "input" });
  });
  it("keeps the draft and original concurrency token through failure and retry, including legacy long names", async () => {
    const { controller, dependencies } = fixture("instance"); const previousName = "Legacy ".repeat(25);
    dependencies.request.mockRejectedValueOnce(new Error("The saved name changed. Refresh the library."));
    controller.begin(previousName); controller.change("My worker"); await controller.save();
    expect(controller.getSnapshot()).toMatchObject({ editing: true, value: "My worker", previousName, saving: false, focus: "input" });
    const failed = render(controller, true);
    expect(failed.querySelector('input[value="My worker"]')).not.toBeNull(); expect(failed.querySelector('[role="alert"]')?.textContent).toContain("Your edit is kept");
    await controller.save(); expect(dependencies.request).toHaveBeenCalledTimes(2);
    expect(dependencies.request.mock.calls.map(call => call[0])).toEqual(Array(2).fill({ action: "renameInstance", workflowId: "workflow", instanceId: "instance", previousName, name: "My worker" }));
    expect(controller.getSnapshot().editing).toBe(false);
  });
  it("renders named adjacent MUI actions and the real edit form with keyboard hints and a bounded input", () => {
    for (const worker of [false, true]) {
      const { controller } = fixture(worker ? "instance" : undefined);
      const closed = render(controller, worker);
      expect(closed.querySelector(`button[aria-label="Rename ${worker ? "worker" : "workflow"} Old name"]`)?.textContent).toBe("Rename");
      controller.begin("Old name");
      const open = render(controller, worker);
      expect(open.querySelector(`form[aria-label="Rename ${worker ? "worker" : "workflow"}"]`)).not.toBeNull();
      expect(open.querySelector("label")?.textContent).toBe(worker ? "Worker name" : "Workflow name");
      expect(open.querySelector("input")?.getAttribute("maxLength")).toBe("120");
      expect(open.textContent).toContain("Enter to save. Escape to cancel.");
      expect(open.querySelector('button[type="submit"]')?.textContent).toBe("Save name");
      expect(open.querySelector('button[type="button"]')?.textContent).toBe("Cancel rename");
    }
  });
  it("rejects empty, oversized or control-character names and lets the user correct them", async () => {
    const { controller, dependencies } = fixture(); controller.begin("Old name");
    for (const invalid of [" ", "x".repeat(121), "Bad\nname"]) {
      controller.change(invalid); await controller.save(); expect(controller.getSnapshot().error).toContain("1–120");
    }
    expect(dependencies.request).not.toHaveBeenCalled(); controller.change("Corrected"); await controller.save(); expect(dependencies.request).toHaveBeenCalledOnce();
  });
  it("prevents duplicate submissions and cancellation while saving, then preserves input on a skipped global operation", async () => {
    const { controller, dependencies } = fixture(); let release!: () => void;
    dependencies.request.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve({}); }));
    controller.begin("Old name"); controller.change("New name"); const pending = controller.save();
    await controller.key("Enter"); await controller.key("Escape"); expect(dependencies.request).toHaveBeenCalledOnce(); expect(controller.getSnapshot().editing).toBe(true);
    expect(render(controller).querySelector("input")?.hasAttribute("disabled")).toBe(true); release(); await pending;
    controller.begin("New name"); controller.change("Retry name"); dependencies.perform.mockImplementationOnce(async () => {}); await controller.save();
    expect(controller.getSnapshot()).toMatchObject({ editing: true, saving: false, value: "Retry name", focus: "input" });
    expect(controller.getSnapshot().error).toContain("Another operation");
  });
});
