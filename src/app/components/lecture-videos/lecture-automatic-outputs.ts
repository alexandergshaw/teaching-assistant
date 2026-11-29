export type LectureAutomaticOutput = "video" | "slides" | "announcement";
export type LectureAutomaticSettings = Partial<Record<LectureAutomaticOutput, boolean>>;
export type LectureAutomaticProgress = {
  recordingId: string;
  outputs: Partial<Record<LectureAutomaticOutput, string>>;
};
type OutputTask = (progress: (message: string) => void) => Promise<void>;

/** One recording snapshot feeds every enabled output. A failed output leaves its siblings running. */
export async function runAutomaticLectureOutputs(
  settings: LectureAutomaticSettings | undefined,
  tasks: Record<LectureAutomaticOutput, OutputTask>,
  signal: AbortSignal,
  report: (kind: LectureAutomaticOutput, message: string) => void,
) {
  const kinds = Object.keys(tasks) as LectureAutomaticOutput[];
  await Promise.all(kinds.filter((kind) => settings?.[kind]).map(async (kind) => {
    let running = true;
    const progress = (message: string) => { if (running && !signal.aborted) report(kind, message); };
    try {
      signal.throwIfAborted();
      progress("Starting…");
      await tasks[kind](progress);
      progress("Ready. Download requested.");
    } catch (cause) {
      progress(cause instanceof Error ? cause.message : "Generation failed. Try the tile action again.");
    } finally {
      running = false;
    }
  }));
}
