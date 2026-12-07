export type WorkflowSaveAttempt = {
  epoch: symbol; content: string; file: File | null; sourceId: string | null; id: string; complete: boolean;
};

/** Preserve a request identifier after a lost save response; account changes never reuse it. */
export function workflowSaveAttempt(previous: WorkflowSaveAttempt | undefined, input: {
  epoch: symbol; content: string; file: File | null; sourceId?: string | null;
}, createId: () => string): WorkflowSaveAttempt {
  const sourceId = input.sourceId ?? null;
  if (previous?.epoch === input.epoch && previous.content === input.content && previous.file === input.file && previous.sourceId === sourceId) return previous;
  return { ...input, sourceId, id: createId(), complete: false };
}
