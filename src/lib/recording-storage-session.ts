import { RecordingAccountConflict, type RecordingAccountEntry } from "./recording-account-state";

export type RecordingStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type RecordingStorageStatus = "saved" | "saving" | "failed" | "conflict";
type PreferenceValue = string | false;

export function createRecordingStorageSession(
  initial: Iterable<readonly [string, RecordingAccountEntry]>,
  read: (key: string) => Promise<RecordingAccountEntry | null>,
  write: (key: string, value: PreferenceValue, revision: number) => Promise<number>,
  status: (value: RecordingStorageStatus) => void,
) {
  const saved = new Map(initial);
  const pending = new Map<string, PreferenceValue>();
  const failures = new Map<string, "failed" | "conflict">();
  let working = false;
  function getItem(key: string) {
    const value = pending.has(key) ? pending.get(key) : saved.get(key)?.value;
    return typeof value === "string" ? value : null;
  }
  function report() {
    status(working ? "saving" : failures.size === 0 ? "saved"
      : [...failures.values()].includes("conflict") ? "conflict" : "failed");
  }
  async function drain() {
    if (working) return;
    working = true;
    report();
    for (const [key, value] of pending) {
      if (failures.has(key)) continue;
      try {
        const revision = await write(key, value, saved.get(key)?.revision ?? 0);
        saved.set(key, { value, revision });
      } catch (error) {
        // A request may commit even if the browser loses its response.
        const actual = await read(key).catch(() => null);
        if (actual?.value === value) saved.set(key, actual);
        else {
          failures.set(key, error instanceof RecordingAccountConflict ? "conflict" : "failed");
          continue;
        }
      }
      if (pending.get(key) === value) pending.delete(key);
      else {
        const latest = pending.get(key)!;
        pending.delete(key);
        pending.set(key, latest);
      }
    }
    working = false;
    report();
  }
  function set(key: string, value: string | null) {
    if (getItem(key) === value) return;
    // A non-null tombstone keeps the cleared key from being imported again.
    pending.set(key, value ?? false);
    void drain();
  }
  const storage: RecordingStorage = { getItem, setItem: set, removeItem: (key) => set(key, null) };
  return {
    storage,
    retry() {
      for (const [key, failure] of failures) if (failure === "failed") failures.delete(key);
      void drain();
    },
  };
}
