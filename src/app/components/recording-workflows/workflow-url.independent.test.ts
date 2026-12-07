import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { describe, expect, it, vi } from "vitest";
import WorkflowUrl from "./WorkflowUrl";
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
  it("renders a canonical native new-tab anchor with opener protection", () => {
    const html = renderToStaticMarkup(createElement(WorkflowUrl, { workflow: { ...workflow, url: "HTTPS://EXAMPLE.EDU:443/course?assignment=3#rubric" }, manager }));
    const root = parse(html);
    const anchors = root.querySelectorAll("a");
    expect(anchors).toHaveLength(1);
    expect(anchors[0].getAttribute("href")).toBe("https://example.edu/course?assignment=3#rubric");
    expect(anchors[0].getAttribute("target")).toBe("_blank");
    expect(anchors[0].getAttribute("rel")?.split(" ").sort()).toEqual(["noopener", "noreferrer"]);
    expect(anchors[0].getAttribute("aria-label")).toContain("in a new tab");
    expect(root.textContent).toContain("Edit URL");
    expect(manager.perform).not.toHaveBeenCalled();
    expect(manager.request).not.toHaveBeenCalled();
  });
  it.each([undefined, null, "", "javascript:alert(1)"])("renders no link for legacy empty or unsafe URL %j", url => {
    const root = parse(renderToStaticMarkup(createElement(WorkflowUrl, { workflow: { ...workflow, url }, manager })));
    expect(root.querySelectorAll("a")).toHaveLength(0);
    expect(root.textContent).toContain("Add URL");
  });
});
