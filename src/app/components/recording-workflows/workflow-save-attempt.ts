export type WorkflowSaveAttempt = {
  epoch: symbol; content: string; file: File | null; sourceId: string | null; url: string | null; id: string; complete: boolean;
};

/** Preserve a request identifier after a lost save response; account changes never reuse it. */
export function workflowSaveAttempt(previous: WorkflowSaveAttempt | undefined, input: {
  epoch: symbol; content: string; file: File | null; sourceId?: string | null; url?: string | null;
}, createId: () => string): WorkflowSaveAttempt {
  const sourceId = input.sourceId ?? null;
  const url = input.url ?? null;
  if (previous?.epoch === input.epoch && previous.content === input.content && previous.file === input.file && previous.sourceId === sourceId && (previous.url ?? null) === url) return previous;
  return { ...input, sourceId, url, id: createId(), complete: false };
}
