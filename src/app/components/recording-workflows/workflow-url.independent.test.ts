import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { describe, expect, it, vi } from "vitest";
import WorkflowUrl from "./WorkflowUrl";
import InstanceWindowPreview from "./InstanceWindowPreview";
import type { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import type { useWorkflowManager } from "./useWorkflowManager";

const workflow: ManagedWorkflow = {
  id: "11111111-1111-4111-8111-111111111111", title: "Independent bookmark", version: 1,
  recipe: { title: "Independent bookmark", steps: [{ kind: "manual", target: "Inspect the current assignment", timeSec: 0 }] },
  sourceRecordingId: null, sourceRecordingName: null, assignmentInstitutionIds: [],
};
const manager = { busy: false, perform: vi.fn(), request: vi.fn(), current: () => true, setNotice: vi.fn() } as unknown as ReturnType<typeof useWorkflowManager>;

// This verifies real React/MUI server markup, not a DOM click or browser focus.
// Browser interaction remains an explicit independent acceptance step.
describe("independent workflow bookmark markup", () => {
  it("renders the canonical URL as an explicit named instance-window action with no tab fallback", () => {
    const onOpen = vi.fn();
    const html = renderToStaticMarkup(createElement(WorkflowUrl, { workflow: { ...workflow, url: "HTTPS://EXAMPLE.EDU:443/course?assignment=3#rubric" }, manager, onOpen }));
    const root = parse(html);
    root.querySelectorAll("style").forEach(style => style.remove());
    const anchors = root.querySelectorAll("a");
    expect(anchors).toHaveLength(0);
    const launcher = root.querySelectorAll("button").find(button => button.getAttribute("aria-label")?.startsWith("Open or choose an instance window"));
    expect(launcher?.textContent).toBe("https://example.edu/course?assignment=3#rubric");
    expect(launcher?.hasAttribute("disabled")).toBe(false);
    expect(root.querySelectorAll("img")).toHaveLength(0);
    expect(onOpen).not.toHaveBeenCalled();
    expect(root.textContent).toContain("Edit URL");
    expect(manager.perform).not.toHaveBeenCalled();
    expect(manager.request).not.toHaveBeenCalled();
  });
  it("renders thumbnail focus only for the exact child assignment and hides stale or hidden pixels", () => {
    const instance = { id: "child-a", name: "Morning grading", workflowId: workflow.id, institutionId: "school", windowId: 10, dedicatedWindowSession: "session" };
    const url = "https://example.edu/course";
    const action = vi.fn();
    const windows = { visible: true, action, views: { [instance.id]: { url, institutionId: "school", institutionRevision: 0, state: "ready", status: "Ready", windowId: 10, dedicatedWindowSession: "session", preview: "data:image/jpeg;base64,YQ==" } } } as ReturnType<typeof useWorkflowWindowPreviews>;
    const render = (visible: boolean, windowId: number) => parse(renderToStaticMarkup(createElement(InstanceWindowPreview, { instance: { ...instance, windowId }, workflow: { ...workflow, url }, windows: { ...windows, visible }, disabled: false })));
    const child = render(true, 10);
    expect(child.querySelectorAll("img")).toHaveLength(1);
    expect(child.querySelectorAll("button").some(button => button.getAttribute("aria-label") === "Focus Morning grading's Chrome window")).toBe(true);
    expect(child.querySelectorAll("a")).toHaveLength(0);
    expect(render(false, 10).querySelectorAll("img")).toHaveLength(0);
    expect(render(true, 22).querySelectorAll("img")).toHaveLength(0);
    expect(action).not.toHaveBeenCalled();
  });
  it.each([undefined, null, "", "javascript:alert(1)"])("renders no link for legacy empty or unsafe URL %j", url => {
    const root = parse(renderToStaticMarkup(createElement(WorkflowUrl, { workflow: { ...workflow, url }, manager })));
    expect(root.querySelectorAll("a")).toHaveLength(0);
    expect(root.textContent).toContain("Add URL");
  });
});
