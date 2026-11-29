import { afterEach, describe, expect, it, vi } from "vitest";
import { gatherRecordingContext } from "@/app/components/caption-studio/utils/captions";
import { clearVoiceId, resolveVoiceId, setVoiceId } from "./voice-id";

vi.mock("@/app/actions", () => ({ listElevenVoicesAction: vi.fn(async () => ({ voices: [] })) }));

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("Recording account storage in shared media helpers", () => {
  it("reads narration voice and opt-out state only from the supplied account", async () => {
    const accountA = memoryStorage();
    const accountB = memoryStorage();
    const browser = memoryStorage();
    vi.stubGlobal("window", { localStorage: browser });
    browser.setItem("ta-voice-id", "browser-voice");
    setVoiceId("voice-a", accountA);
    setVoiceId("voice-b", accountB);
    expect(await resolveVoiceId(accountA)).toBe("voice-a");
    expect(await resolveVoiceId(accountB)).toBe("voice-b");
    clearVoiceId(accountA);
    expect(await resolveVoiceId(accountA)).toBeUndefined();
    expect(await resolveVoiceId(accountB)).toBe("voice-b");
    expect(browser.getItem("ta-voice-id")).toBe("browser-voice");
    expect(accountA.getItem("ta-voice-optout")).toBe("1");
  });

  it("builds caption context from the supplied account's script and title cards", () => {
    const account = memoryStorage();
    const browser = memoryStorage();
    vi.stubGlobal("window", { localStorage: browser });
    browser.setItem("ta-rec-script-topic", "Other person's topic");
    account.setItem("ta-rec-script-topic", "My lecture");
    account.setItem("ta-rec-cards", "1");
    account.setItem("ta-rec-card-secs", "7");
    const result = gatherRecordingContext(account);
    expect(result.text).toContain("My lecture");
    expect(result.text).not.toContain("Other person's topic");
    expect(result.cardSeconds).toBe(7);
  });
});
