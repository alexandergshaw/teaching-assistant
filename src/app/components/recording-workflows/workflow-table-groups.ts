import type { ManagedInstance, ManagedWorkflow, WorkflowManagerState } from "@/lib/recorded-workflow-manager";

export type WorkflowGrouping = "workflow" | "institution";
export type WorkflowTableGroup = { id: string; label: string; kind: WorkflowGrouping;
  items: { workflow: ManagedWorkflow; instances: ManagedInstance[] }[] };
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
const compare = (a: { id: string; label: string }, b: { id: string; label: string }) => collator.compare(a.label, b.label) || a.id.localeCompare(b.id);
export const workflowRowScope = (group: WorkflowTableGroup, workflowId: string) => group.kind === "workflow" ? workflowId : `${group.id}:${workflowId}`;

export function workflowTableGroups(data: WorkflowManagerState | undefined, grouping: WorkflowGrouping, query: string): WorkflowTableGroup[] {
  if (!data) return [];
  const search = query.trim().toLowerCase();
  const institutions = new Map(data.institutions.map(item => [item.id, item.label]));
  const names = (workflow: ManagedWorkflow) => `${workflow.title} ${workflow.sourceRecordingName || ""}`.toLowerCase();
  const orderedInstances = (instances: ManagedInstance[]) => [...instances].sort((a, b) => compare({ id: a.id, label: a.name }, { id: b.id, label: b.name }));
  if (grouping === "workflow") return data.workflows.map(workflow => {
    const instances = data.instances.filter(instance => instance.workflowId === workflow.id);
    const parentMatches = !search || names(workflow).includes(search) || workflow.assignmentInstitutionIds.some(id => institutions.get(id)?.toLowerCase().includes(search));
    const children = parentMatches ? instances : instances.filter(instance => instance.name.toLowerCase().includes(search));
    return { id: workflow.id, label: workflow.title, kind: grouping, items: parentMatches || children.length ? [{ workflow, instances: orderedInstances(children) }] : [] };
  }).filter(group => group.items.length).sort(compare);
  const ids = new Set([...data.workflows.flatMap(workflow => workflow.assignmentInstitutionIds), ...data.instances.map(instance => instance.institutionId)]);
  const groups: WorkflowTableGroup[] = [...ids].map(id => ({ id: `institution:${id}`, label: institutions.get(id) || `Unavailable institution (${id})`, kind: grouping,
    items: data.workflows.filter(workflow => workflow.assignmentInstitutionIds.includes(id) || data.instances.some(instance => instance.workflowId === workflow.id && instance.institutionId === id))
      .flatMap(workflow => {
        const instances = data.instances.filter(instance => instance.workflowId === workflow.id && instance.institutionId === id);
        const parentMatches = !search || names(workflow).includes(search) || institutions.get(id)?.toLowerCase().includes(search);
        const children = parentMatches ? instances : instances.filter(instance => instance.name.toLowerCase().includes(search));
        return parentMatches || children.length ? [{ workflow, instances: orderedInstances(children) }] : [];
      }).sort((a, b) => compare({ id: a.workflow.id, label: a.workflow.title }, { id: b.workflow.id, label: b.workflow.title })) }));
  const unassigned = data.workflows.filter(workflow => !workflow.assignmentInstitutionIds.length && (!search || names(workflow).includes(search)))
    .sort((a, b) => compare({ id: a.id, label: a.title }, { id: b.id, label: b.title })).map(workflow => ({ workflow, instances: [] }));
  if (unassigned.length) groups.push({ id: "institution:unassigned", label: "Unassigned workflows", kind: grouping, items: unassigned });
  return groups.filter(group => group.items.length).sort(compare);
}
