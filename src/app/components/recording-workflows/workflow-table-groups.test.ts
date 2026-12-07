import { describe, expect, it } from "vitest";
import type { ManagedWorkflow, WorkflowManagerState } from "@/lib/recorded-workflow-manager";
import { workflowTableGroups } from "./workflow-table-groups";
const workflow = (id: string, title: string, assignmentInstitutionIds = ["s1", "s2"]): ManagedWorkflow => ({ id, title, version: 1, assignmentInstitutionIds,
  sourceRecordingId: null, sourceRecordingName: null, recipe: { title, steps: [{ kind: "manual", target: "Review", timeSec: 0 }] } });
const data: WorkflowManagerState = { ownerId: "owner", institutions: [{ id: "s2", label: "Alpha", origin: null }, { id: "s1", label: "Alpha", origin: null }],
  workflows: [workflow("w2", "Zulu"), workflow("w1", "Alpha"), workflow("free", "Unassigned", [])],
  instances: [{ id: "i2", workflowId: "w1", institutionId: "s2", name: "Same name", windowId: 22 }, { id: "i1", workflowId: "w1", institutionId: "s1", name: "Same name", windowId: 11 }] };
describe("workflow management group identities", () => {
  it("sorts parent labels alphabetically with stable ID ties and includes unassigned workflows", () => {
    expect(workflowTableGroups(data, "workflow", "").map(group => group.id)).toEqual(["w1", "free", "w2"]);
    expect(workflowTableGroups(data, "institution", "").map(group => group.id)).toEqual(["institution:s1", "institution:s2", "institution:unassigned"]);
  });
  it("keeps each child identity and window in its own institution even when names and workflows match", () => {
    const groups = workflowTableGroups(data, "institution", "");
    expect(groups[0].items.flatMap(item => item.instances.map(instance => [instance.id, instance.windowId]))).toEqual([["i1", 11]]);
    expect(groups[1].items.flatMap(item => item.instances.map(instance => [instance.id, instance.windowId]))).toEqual([["i2", 22]]);
    expect(groups.flatMap(group => group.items.flatMap(item => item.instances))).toHaveLength(2);
  });
  it("searches school, workflow and child names without creating assignments or duplicating records", () => {
    expect(workflowTableGroups(data, "institution", "same name").flatMap(group => group.items.flatMap(item => item.instances.map(instance => instance.id)))).toEqual(["i1", "i2"]);
    expect(workflowTableGroups(data, "workflow", "zulu").map(group => group.id)).toEqual(["w2"]);
    expect(workflowTableGroups(data, "institution", "alpha")).toHaveLength(2);
    expect(workflowTableGroups({ ...data, instances: [...data.instances].reverse(), institutions: [...data.institutions].reverse() }, "institution", "")).toEqual(workflowTableGroups(data, "institution", ""));
  });
});
