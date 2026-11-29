import { describe, expect, it } from "vitest";
import { expressiveSynthesisText, isNarrationVoiceOptions, narrationDelivery, narrationPhrases, narrationPhraseText, readDirectedPhrases } from "./lecture-narration-delivery";

describe("lecture narration delivery", () => {
  it("defaults an older project to Natural and conserves speech separately from provider tags", () => {
    expect(narrationDelivery(undefined)).toEqual({ mode: "natural" });
    const phrases = readDirectedPhrases([{ text: "[happy] Look at values [0].", direction: "pause" },
      { text: "Try a < b > c.", direction: "sad" }, { text: "Explain the result.", direction: "arbitrary tag" }]);
    expect(phrases).toEqual([{ text: "Look at values [0].", direction: "pause" }, { text: "Try a < b > c.", direction: "sad" }, { text: "Explain the result." }]);
    expect(narrationPhraseText(phrases!)).toBe("Look at values [0]. Try a < b > c. Explain the result.");
    expect(expressiveSynthesisText(phrases!)).toBe("[short pause] Look at values (0). [sad] Try a < b > c. Explain the result.");
  });

  it("retains an empty phrase while editing without accepting it in a synthesis request", () => {
    const phrases = [{ text: "", direction: "hesitation" as const }, { text: "Check the result.", direction: "restart" as const }];
    expect(narrationPhrases("Check the result.", phrases)).toBe(phrases);
    expect(isNarrationVoiceOptions("Check the result.", { phrases })).toBe(false);
    expect(isNarrationVoiceOptions("Check the result.", { phrases: phrases.slice(1) })).toBe(true);
    expect(isNarrationVoiceOptions("Different text.", { phrases: phrases.slice(1) })).toBe(false);
    expect(expressiveSynthesisText(phrases)).toBe("[brief false start, then restarts clearly] Check the result.");
  });
});
