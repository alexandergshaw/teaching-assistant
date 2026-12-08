import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import RecordingWorkflowCompanion from "../RecordingWorkflowCompanion";

const state = vi.hoisted(() => ({ manager: {} as Record<string, unknown>, windows: { visible: true, views: {}, action: vi.fn() } }));
const useManager = vi.hoisted(() => vi.fn(() => state.manager));
const useWindows = vi.hoisted(() => vi.fn(() => state.windows));
vi.mock("./useWorkflowManager", () => ({ useWorkflowManager: useManager }));
vi.mock("./useWorkflowWindowPreviews", () => ({ useWorkflowWindowPreviews: useWindows }));

const workflow: ManagedWorkflow = { id: "w", title: "CIS376 review", version: 1, url: "https://fac.strayer.edu/grading/needs-grading", sourceRecordingId: null,
  sourceRecordingName: null, assignmentInstitutionIds: ["school"], recipe: { title: "Grade", steps: [
    { kind: "rubricFromReport", target: "Rubric", timeSec: 0 }, { kind: "generateFeedback", target: "Draft", timeSec: 1 }],
    queue: { source: "strayer-needs-grading", courseCode: "CIS376", sections: "all", assignment: "all-assignments", weeks: [], policy: "existing-and-new" } } };

beforeEach(() => {
  vi.clearAllMocks();
  state.manager = { ownerId: "owner", busy: false, current: () => true, bindingToken: "browser", workers: [], windows: [],
    queueAvailable: true, backlogAvailable: true, recordedQueueConfigurationAvailable: true, generalAssignmentAssessmentAvailable: true,
    data: { ownerId: "owner", workflows: [workflow], instances: [{ id: "a", name: "A", workflowId: "w", institutionId: "school", windowId: null }],
      institutions: [{ id: "school", label: "Strayer", origin: "https://canvas.strayer.edu" }] }, perform: vi.fn(), request: vi.fn() };
});

describe("workflow tab's rendered content order", () => {
  it("puts a visible Create entry before the single Quick start and library while retaining a hidden authoring draft", () => {
    const root = parse(renderToStaticMarkup(createElement(RecordingWorkflowCompanion)));
    root.querySelectorAll("style").forEach(style => style.remove());
    const sections = root.querySelectorAll("section[aria-label]").filter(section => !section.closest("[hidden]")).map(section => section.getAttribute("aria-label"));
    expect(sections).toEqual(["Quick start workflows", "Saved recorded workflows"]);
    const labels = root.querySelectorAll('button, [role="button"]').filter(button => !button.closest("[hidden]")).map(button => button.getAttribute("aria-label") || button.textContent.trim());
    expect(labels.indexOf("Create workflow")).toBeLessThan(labels.indexOf("Start grading A"));
    expect(labels.indexOf("Start grading A")).toBeLessThan(labels.indexOf("Refresh library"));
    expect(labels).not.toContain("Choose recording");
    const authoring = root.querySelector('section[aria-label="Teach a workflow from a recording"]');
    expect(authoring?.closest("[hidden]")?.id).toBe("workflow-authoring");
    expect(root.querySelector('button[aria-controls="workflow-authoring"]')?.getAttribute("aria-expanded")).toBe("false");
    expect(root.querySelectorAll('section[aria-label="Quick start workflows"]')).toHaveLength(1);
    expect(useManager).toHaveBeenCalledOnce(); expect(useWindows).toHaveBeenCalledOnce();
    expect(state.windows.action).not.toHaveBeenCalled(); expect(state.manager.perform).not.toHaveBeenCalled();
  });
  it.each(["signed out", "loading"])("keeps authoring available while %s", phase => {
    if (phase === "signed out") state.manager.ownerId = "";
    state.manager.data = undefined;
    const root = parse(renderToStaticMarkup(createElement(RecordingWorkflowCompanion)));
    expect(root.querySelectorAll('section[aria-label="Teach a workflow from a recording"]')).toHaveLength(1);
    expect(root.querySelectorAll('[role="button"]').some(button => button.textContent.includes("Choose recording"))).toBe(true);
    const create = root.querySelector('button[aria-controls="workflow-authoring"]');
    expect(create?.closest("[hidden]")).toBeNull();
    expect(create?.hasAttribute("disabled")).toBe(false);
    expect(root.querySelectorAll('section[aria-label="Quick start workflows"]')).toHaveLength(0);
    expect(useManager).toHaveBeenCalledOnce(); expect(useWindows).toHaveBeenCalledOnce();
  });
});
