export type InstanceDraft = { workflowId: string; institutionId: string; name: string; id: string };

/** Apply each field event to the latest draft, never to another newly opened form. */
export function updateInstanceDraft(current: InstanceDraft | undefined, expectedId: string,
  patch: Partial<Pick<InstanceDraft, "institutionId" | "name">>): InstanceDraft | undefined {
  return current?.id === expectedId ? { ...current, ...patch } : current;
}
