import { readHostSource } from "@/test/material-host-source";
import { describe, it, expect, vi } from "vitest";

import * as path from "path";

// This file is the second half of a split of
// walkthrough-announcement.structure.test.ts, which reached the repo's
// 1000-line ceiling with zero headroom. Split boundary: everything from the
// A19 timing groups onward (originally lines 681-1000 of the pre-split
// file) moved here unmodified; the mount-wiring, ta- key canary, P1/G2/B2/
// G3/G1/G6 and A18 groups stayed in the sibling file. This is a pure move -
// no assertion was reworded, reordered, or merged with another.
//
// vi.setConfig mirrors the sibling file's own reasoning (this file also
// reads real source files off disk under concurrent `npm test` load).
vi.setConfig({ testTimeout: 30_000 });

const WALKTHROUGH_ANNOUNCEMENT_DIR = path.resolve(process.cwd(), "src/app/components/walkthrough-announcement");

// ---------------------------------------------------------------------------
// A19 (docs/a19-scope.md): two tones over the same captured pages. AC-6,
// AC-7 and AC-11 each use the anchor-resolves construction copied verbatim
// from docs/a18-scope.md's Ruling W3 (this file's own A18 blocks above use
// the same shape): every indexOf-based slice asserts BOTH boundaries
// resolve (> -1) before trusting the slice, because an unresolved indexOf
// returns -1 and `.slice(-1, end)` or `.slice(start, -1)` silently widens
// to nearly the whole file instead of going red.
// ---------------------------------------------------------------------------

describe("A19 AC-6: draftOne forwards ctx.timing into WalkthroughAnnouncementDraftInput.timing, sliced structurally", () => {
  // The adapter supplies the same timing input for prompt review and drafting.
  const panelSource = readHostSource(
    path.join(WALKTHROUGH_ANNOUNCEMENT_DIR, "useWalkthroughGenerationAdapters.ts"),
    "utf-8"
  );

  const startIdx = panelSource.indexOf("const draftOne = useCallback(");
  const closing = /\},\s*\[scopeKey, reviewPrompt\]\s*\);/.exec(panelSource.slice(startIdx));
  const endIdx = closing ? startIdx + closing.index : -1;

  it("finds draftOne's own useCallback opening (start anchor resolves)", () => {
    expect(startIdx, "expected to find draftOne's own useCallback opening").toBeGreaterThan(-1);
  });

  it("finds draftOne's closing dependency array (end anchor resolves)", () => {
    expect(endIdx, "expected to find draftOne's closing dependency array").toBeGreaterThan(-1);
  });

  it("the bounded slice forwards timing: ctx.timing", () => {
    const slice = panelSource.slice(startIdx, endIdx);
    expect(slice).toMatch(/timing:\s*ctx\.timing/);
    expect(slice).toContain("prepareWalkthroughAnnouncementPromptAction(input)");
    expect(slice).toContain("draftWalkthroughAnnouncementAction({ ...input,");
  });
});

describe("A19 AC-7: draftWalkthroughAnnouncementAction forwards input.timing into the composer call, sliced structurally", () => {
  const ACTION_PATH = path.resolve(process.cwd(), "src/app/actions/walkthrough-announcement.ts");
  const actionSource = readHostSource(ACTION_PATH, "utf-8");

  const startIdx = actionSource.indexOf("export async function draftWalkthroughAnnouncementAction(");

  // "Next top-level export" boundary (section 6's own alternative to a
  // bracket-depth scan): the function's return type itself contains object
  // literals with their own braces (`Promise<({...} | {...}) & {...}>`), so
  // a naive brace-depth count from the first `{` after startIdx closes on
  // the RETURN TYPE's own brace, not the function body's - the very
  // widening hazard Ruling V3 exists to close, just via a different
  // mechanism than an unresolved indexOf. The next top-level export
  // (draftWalkthroughVideoScriptAction, confirmed adjacent by direct
  // reading of the source file) is a reliable, simpler boundary here.
  const endIdx = actionSource.indexOf("export async function draftWalkthroughVideoScriptAction(", startIdx);
  const composerStart = actionSource.indexOf("function composeProviderPrompt(");
  const composerEnd = actionSource.indexOf("function promptSignature(", composerStart);

  it("finds draftWalkthroughAnnouncementAction's own opening (start anchor resolves)", () => {
    expect(startIdx, "expected to find draftWalkthroughAnnouncementAction's own opening").toBeGreaterThan(-1);
  });

  it("finds draftWalkthroughAnnouncementAction's closing brace (end anchor resolves)", () => {
    expect(endIdx, "expected to find draftWalkthroughAnnouncementAction's closing brace").toBeGreaterThan(-1);
  });

  it("the bounded slice forwards timing: input.timing", () => {
    expect(composerStart).toBeGreaterThan(-1);
    expect(composerEnd).toBeGreaterThan(composerStart);
    expect(composerEnd).toBeLessThan(startIdx);
    const action = actionSource.slice(startIdx, endIdx);
    const composer = actionSource.slice(composerStart, composerEnd);
    expect(action).toContain("composeProviderPrompt(input, styleBlock)");
    expect(composer).toMatch(/buildWalkthroughAnnouncementPrompt\(\{[^]*?timing:\s*input\.timing/);
  });
});

describe("A19 AC-11: the per-slot timing control is reachable from the rendered row, sliced structurally", () => {
  const source = readHostSource(path.join(WALKTHROUGH_ANNOUNCEMENT_DIR, "AnnouncementDraftSlot.tsx"), "utf-8");

  // DECISION 5 / RULING 35 (docs/a24-a32-waves.md section 6.4.1): renamed
  // from "Timing" to "Written for" so the content-framing choice cannot be
  // mistaken for the new per-slot Canvas-visibility control that now sits
  // directly beside it ("Visible to students (optional)", below). Neither
  // control's label may contain the substring "Timing" after A32 - see
  // that section's own note on why indexOf's first-match behaviour makes a
  // "Timing"-prefixed new label a silent hazard, not merely a rename.
  const startIdx = source.indexOf('label="Written for"');
  const endIdx = source.indexOf("</TextField>", startIdx);

  it("finds the timing control's own label (start anchor resolves)", () => {
    expect(startIdx, "expected to find the new per-slot timing control's own label").toBeGreaterThan(-1);
  });

  it("finds the timing control's closing tag (end anchor resolves)", () => {
    expect(endIdx, "expected to find the timing control's closing tag").toBeGreaterThan(-1);
  });

  it("the bounded slice wires onChooseTiming (reading claim: no component is rendered by any test here)", () => {
    const slice = source.slice(startIdx, endIdx);
    expect(slice).toContain("onChooseTiming");
  });
});

describe('A32/RULING 35: neither per-slot control may be named "Timing" or contain it as a substring', () => {
  const source = readHostSource(path.join(WALKTHROUGH_ANNOUNCEMENT_DIR, "AnnouncementDraftSlot.tsx"), "utf-8");

  it('no rendered label CONTAINS "Timing", in a quoted literal OR a braced string expression, and no label is a bare identifier (round-2 MAJOR R2-3: label={"Timing preset"} escaped the old literal-only regex)', () => {
    const labels = source.match(/label=\{?["'`][^"'`]*["'`]\}?/g) ?? [];
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(label).not.toMatch(/Timing/);
    expect(source).not.toMatch(/label=\{[A-Za-z_$][\w$]*\}/);
  });

  it('the new Canvas-visibility control is labelled "Visible to students (optional)" - verbatim, from announcements-panel.tsx:463', () => {
    expect(source).toContain('label="Visible to students (optional)"');
  });
});

describe("A32/RULING 66/M4: AnnouncementDraftSlot.tsx imports and CALLS resolveScheduledVisibility, not a hand-rolled substitute with the same field names", () => {
  const source = readHostSource(path.join(WALKTHROUGH_ANNOUNCEMENT_DIR, "AnnouncementDraftSlot.tsx"), "utf-8");

  it("imports and calls resolveScheduledVisibility(...)", () => {
    expect(source).toMatch(/import\s*\{\s*resolveScheduledVisibility\s*\}\s*from\s*"\.\/scheduled-visibility"/);
    expect(source).toMatch(/const visibility = resolveScheduledVisibility\(/);
  });
});

describe("A32/REQ-A32-1: the consequence copy and all five ConfirmArmButtons labels read ONE resolved value, sliced structurally", () => {
  const source = readHostSource(path.join(WALKTHROUGH_ANNOUNCEMENT_DIR, "AnnouncementDraftSlot.tsx"), "utf-8");

  // Anchored on "wta-post-consequence", never a bare "consequenceId=" - a
  // SECOND ConfirmArmButtons block for Regenerate follows immediately after
  // with its own "wta-regenerate-consequence" id (docs/a24-a32-waves.md 6.4.3).
  // W3: the consequence paragraph now renders BELOW the button row (so Confirm
  // does not shift when it appears), which makes the ConfirmArmButtons
  // consequenceId prop the first textual "wta-post-consequence". Anchor on the
  // paragraph's own id attribute instead.
  const consequenceStart = source.indexOf("id={`wta-post-consequence");
  const consequenceEnd = source.indexOf("</p>", consequenceStart);

  it("both anchors resolve", () => {
    expect(consequenceStart, "expected the wta-post-consequence anchor").toBeGreaterThan(-1);
    expect(consequenceEnd, "expected the consequence paragraph's closing </p>").toBeGreaterThan(-1);
  });

  // round-2: also pins isScheduled's DEFINITION below (BLOCKER R2-2), and
  // M5 disposition: the branch split below RESTORES, stronger and
  // per-branch, the whole-slice length ban round 1's remediation withdrew.
  it("the outer branch condition is literally isScheduled, not a separate length-derived boolean (RULING 66/M1)", () => {
    const slice = source.slice(consequenceStart, consequenceEnd);
    expect(slice).toMatch(/aria-live="polite">\s*\{isScheduled\s*\?/);
    expect(slice).not.toMatch(/aria-live="polite">\s*\{slot\.scheduledAt/);
  });

  it('isScheduled is DEFINED as visibility.kind === "scheduled" (BLOCKER R2-2)', () => {
    expect(source).toMatch(/const isScheduled = visibility\.kind === "scheduled";/);
    expect(source).not.toMatch(/const isScheduled =[^\n]*scheduledAt/);
  });

  it("the two branches say different things, each bound to its own side of the ternary (round-2 MAJOR R2-1/R2-5)", () => {
    const slice = source.slice(consequenceStart, consequenceEnd);
    const qIdx = slice.indexOf("?");
    const cIdx = slice.indexOf(":", qIdx);
    const scheduledBranch = slice.slice(qIdx, cIdx);
    const immediateBranch = slice.slice(cIdx);
    expect(scheduledBranch).toMatch(/schedules this announcement to become visible/);
    expect(scheduledBranch).not.toMatch(/publishes this announcement to every student|scheduledAt\.(trim\(\)\.)?length/);
    expect(immediateBranch).toMatch(/publishes this announcement to every student[\s\S]*immediately/);
    expect(immediateBranch).not.toMatch(/schedules this announcement to become visible|scheduledAt\.(trim\(\)\.)?length/);
  });

  // RULING 66/M3: the OLD assertions only checked each prop STARTS WITH
  // isScheduled - satisfied even when both ternary branches are hard-coded
  // to the identical string. twoBranches() extracts BOTH literals and each
  // check below requires them to differ and each carry its own wording -
  // idleAriaLabel/confirmAriaLabel are the ACCESSIBLE names a screen reader
  // announces, not optional companions to the visible pair.
  const idlePostStart = source.indexOf('idleLabel={isScheduled');
  const confirmArmButtonsBlockEnd = source.indexOf("<ConfirmArmButtons", source.indexOf("<ConfirmArmButtons") + 1);

  it("both label-block anchors resolve", () => {
    expect(idlePostStart, "expected idleLabel driven by isScheduled").toBeGreaterThan(-1);
    expect(confirmArmButtonsBlockEnd, "expected a second <ConfirmArmButtons block").toBeGreaterThan(-1);
  });

  const slice = source.slice(idlePostStart, confirmArmButtonsBlockEnd);

  function twoBranches(pattern: RegExp): [string, string] {
    const m = slice.match(pattern);
    expect(m, `expected ${pattern} to match within the Post ConfirmArmButtons block`).toBeTruthy();
    return [m![1], m![2]];
  }

  it("idleLabel's two branches differ and each carries its own wording", () => {
    const [scheduled, immediate] = twoBranches(/idleLabel=\{isScheduled\s*\?\s*"([^"]+)"\s*:\s*"([^"]+)"\}/);
    expect(scheduled).not.toBe(immediate);
    expect(scheduled).toMatch(/Schedule/);
    expect(immediate).toMatch(/Post/);
    expect(immediate).not.toMatch(/Schedule/);
  });

  it("confirmLabel's two branches differ and each carries its own wording", () => {
    const [scheduled, immediate] = twoBranches(/confirmLabel=\{isScheduled\s*\?\s*"([^"]+)"\s*:\s*"([^"]+)"\}/);
    expect(scheduled).not.toBe(immediate);
    expect(scheduled).toMatch(/schedule/);
    expect(immediate).toMatch(/post/);
    expect(immediate).not.toMatch(/schedule/i);
  });

  it("loadingLabel's two branches differ and each carries its own wording", () => {
    const [scheduled, immediate] = twoBranches(/loadingLabel=\{isScheduled\s*\?\s*"([^"]+)"\s*:\s*"([^"]+)"\}/);
    expect(scheduled).not.toBe(immediate);
    expect(scheduled).toMatch(/Scheduling/);
    expect(immediate).toMatch(/Posting/);
    expect(immediate).not.toMatch(/Scheduling/);
  });

  it("idleAriaLabel's two branches differ and each carries its own wording (the accessible name)", () => {
    const [scheduled, immediate] = twoBranches(/idleAriaLabel=\{isScheduled\s*\?\s*`([^`]+)`\s*:\s*`([^`]+)`\}/);
    expect(scheduled).not.toBe(immediate);
    expect(scheduled).toMatch(/Schedule/);
    expect(immediate).toMatch(/Post/);
    expect(immediate).not.toMatch(/Schedule/);
  });

  it("confirmAriaLabel's two branches differ and each carries its own wording (the accessible name)", () => {
    const [scheduled, immediate] = twoBranches(
      /confirmAriaLabel=\{\s*isScheduled\s*\?\s*`([^`]+)`\s*:\s*`([^`]+)`\s*\}/
    );
    expect(scheduled).not.toBe(immediate);
    expect(scheduled).toMatch(/scheduling/);
    expect(immediate).toMatch(/posting/);
    expect(immediate).not.toMatch(/scheduling/i);
  });
});

describe("A32/RULING 66/M6: the datetime-local control forwards the REAL typed value, not a constant that leaves scheduledAt permanently empty", () => {
  const source = readHostSource(path.join(WALKTHROUGH_ANNOUNCEMENT_DIR, "AnnouncementDraftSlot.tsx"), "utf-8");

  // Bounded on the control's own label, mirroring A19 AC-11 above. A
  // mutation that keeps the onSetScheduledAt identifier but always forwards
  // "" (permanently empty) would satisfy a bare toContain check on that
  // name alone - this asserts the CALL's real argument instead.
  const startIdx = source.indexOf('label="Visible to students (optional)"');
  const endIdx = source.indexOf("</p>", startIdx);

  it("both anchors resolve", () => {
    expect(startIdx, "expected the Canvas-visibility control's own label").toBeGreaterThan(-1);
    expect(endIdx, "expected the control's trailing hint paragraph").toBeGreaterThan(-1);
  });

  it("onChange forwards the real typed value - onSetScheduledAt(slot.id, e.target.value) - never a constant", () => {
    const slice = source.slice(startIdx, endIdx);
    expect(slice).toMatch(/onChange=\{\(e\) => onSetScheduledAt\(slot\.id, e\.target\.value\)\}/);
  });
});

// A32/RULING 64: the success sentence must not claim "can see it now" on the
// scheduled path - it must branch honestly on whether the post that
// actually succeeded was scheduled (mirroring the sibling's own branching
// success copy at announcements-panel.tsx:280-283). Asserts BOTH branches
// are present and distinct, not merely that scheduled wording exists
// somewhere in the file.
describe("A32/RULING 64: the postedTo success sentence branches honestly on postedScheduledLabel", () => {
  const source = readHostSource(path.join(WALKTHROUGH_ANNOUNCEMENT_DIR, "AnnouncementDraftSlot.tsx"), "utf-8");

  const startIdx = source.indexOf("{slot.postedTo && (");
  const endIdx = source.indexOf(")}", startIdx);

  it("both anchors resolve", () => {
    expect(startIdx, "expected the {slot.postedTo && ( block").toBeGreaterThan(-1);
    expect(endIdx, "expected the block's closing )}").toBeGreaterThan(-1);
  });

  const slice = source.slice(startIdx, endIdx);

  it("the block's own condition is the WHOLE postedScheduledLabel value, not an optional-chain/derived boolean (round-2 MAJOR R2-2: postedScheduledLabel?.length === -1 satisfied the old regex)", () => {
    expect(slice).toMatch(/\{slot\.postedScheduledLabel\s*\n?\s*\?(?!\.)/);
  });

  it("the scheduled branch does not say students can see it now, and the immediate branch keeps the original honest sentence", () => {
    const qIdx = slice.indexOf("?");
    const cIdx = slice.indexOf(":", qIdx);
    expect(qIdx, "expected the ternary's ?").toBeGreaterThan(-1);
    expect(cIdx, "expected the ternary's :").toBeGreaterThan(qIdx);
    const scheduledBranch = slice.slice(qIdx, cIdx);
    const immediateBranch = slice.slice(cIdx);
    expect(scheduledBranch).not.toMatch(/can see it now/);
    expect(scheduledBranch).toMatch(/Students will see it/);
    expect(immediateBranch).toMatch(/can see it now/);
  });
});

describe("A19 AC-15: researchFingerprint does NOT include timing (a deliberate non-goal, section 4)", () => {
  // Retargeted with draftOne (W3 R-AC16): researchFingerprint now lives in
  // useWalkthroughGenerationAdapters.ts.
  const panelSource = readHostSource(
    path.join(WALKTHROUGH_ANNOUNCEMENT_DIR, "useWalkthroughGenerationAdapters.ts"),
    "utf-8"
  );

  const startIdx = panelSource.indexOf("const researchFingerprint = useCallback(");
  const endIdx = panelSource.indexOf("}, []);", startIdx);

  it("finds researchFingerprint's own definition (start anchor resolves)", () => {
    expect(startIdx, "expected to find researchFingerprint's own definition").toBeGreaterThan(-1);
  });

  it("finds researchFingerprint's own closing (end anchor resolves)", () => {
    expect(endIdx, "expected to find researchFingerprint's own closing").toBeGreaterThan(-1);
  });

  it("the fingerprint's own JSON.stringify array does not reference timing", () => {
    const slice = panelSource.slice(startIdx, endIdx);
    expect(slice).not.toMatch(/\btiming\b/i);
  });
});

describe("A19 AC-12: staleTiming mirrors staleChoice - static source-text token comparison, not a runtime read", () => {
  const source = readHostSource(path.join(WALKTHROUGH_ANNOUNCEMENT_DIR, "AnnouncementDraftSlot.tsx"), "utf-8");

  const startIdx = source.indexOf("const staleTiming =");
  const endIdx = source.indexOf(";", startIdx);

  it("finds staleTiming's own expression (start anchor resolves)", () => {
    expect(startIdx, "expected to find staleTiming's own declaration").toBeGreaterThan(-1);
  });

  it("finds staleTiming's own statement terminator (end anchor resolves)", () => {
    expect(endIdx, "expected to find staleTiming's own statement terminator").toBeGreaterThan(-1);
  });

  it("staleTiming's own expression compares with !==, mirroring staleChoice's own guard-pair shape", () => {
    const slice = source.slice(startIdx, endIdx);
    expect(slice).toMatch(/phase === "drafted" && slot\.draft\.phase === "drafted"/);
    expect(slice).toContain("!==");
  });
});

// ---------------------------------------------------------------------------
// MOVED VERBATIM from walkthrough-announcement.structure.test.ts (SMOOTH-
// WALKTHROUGH W3): the A18 AC-1 / AC-3 / 5.9 blocks below, none of which use
// comment stripping, moved here so the sibling file stays under the repo's
// 1000-line ceiling after the W3 surface pins landed. The ONLY edit is the
// W3-R9 re-anchor inside the two disclosure blocks (first </fieldset>, plus the
// no-later-hint guard) - the fieldset split made lastIndexOf latch the wrong
// fieldset.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// A18 AC-1: the empty-material hint stops claiming the app "records" - it
// reads a shared screen and discards the frames, never saves video. The
// anchor is a whitespace-tolerant regex (not a plain indexOf) because this
// file's own neighbouring hints at :800-803 and :885-887 are already
// multi-line, so a realistic reflow of this hint into the same shape must
// not defeat the check.
// ---------------------------------------------------------------------------

describe("A18 AC-1: the empty-material hint no longer says the app records", () => {
  const panelSource = readHostSource(
    path.join(WALKTHROUGH_ANNOUNCEMENT_DIR, "WalkthroughAnnouncementPanel.tsx"),
    "utf-8"
  );

  const ANCHOR_RE = /\{!hasMaterial\s*&&\s*<p\s+className=\{styles\.fieldHint\}>/;
  const anchorMatch = panelSource.match(ANCHOR_RE);

  it("finds the empty-material hint's conditional + <p className={styles.fieldHint}> opening (anchor resolves)", () => {
    expect(
      anchorMatch,
      "expected to find the empty-material hint's conditional + <p className={styles.fieldHint}> opening " +
        "(whitespace-tolerant); if this is not found, the conditional's returned content was likely replaced " +
        "with something other than a reworded <p> - e.g. null - which is the wrong fix"
    ).toBeTruthy();
  });

  it("finds the hint's closing </p> after the anchor (anchor resolves)", () => {
    const afterAnchor = anchorMatch!.index! + anchorMatch![0].length;
    const closeIdx = panelSource.indexOf("</p>", afterAnchor);
    expect(closeIdx, "expected to find the hint's closing </p>").toBeGreaterThan(-1);
  });

  function hintText(): string {
    const afterAnchor = anchorMatch!.index! + anchorMatch![0].length;
    const closeIdx = panelSource.indexOf("</p>", afterAnchor);
    return panelSource.slice(afterAnchor, closeIdx).replace(/\s+/g, " ").trim();
  }

  it("does not contain the whole word record/recording", () => {
    expect(hintText()).not.toMatch(/\brecord(ing)?\b/i);
  });

  it("still mentions capturing or reading, so the hint was reworded, not deleted", () => {
    const text = hintText();
    expect(text.length).toBeGreaterThan(0);
    expect(text).toMatch(/\b(captur|read)\w*\b/i);
  });
});

// ---------------------------------------------------------------------------
// A18 AC-3: the privacy disclosure drops the word "record" from its first
// sentence only. The second sentence (the screen/window recommendation and
// the three named surfaces to close) is frozen as an exact literal per
// ruling W2 - a keyword-only check was demonstrated to pass an
// advice-inverting rewrite that keeps every keyword.
// ---------------------------------------------------------------------------

describe("A18 AC-3: the privacy disclosure's first sentence drops \"record\"; the second sentence is frozen verbatim", () => {
  const fieldsetSource = readHostSource(
    path.join(WALKTHROUGH_ANNOUNCEMENT_DIR, "AnnouncementCourseFieldset.tsx"),
    "utf-8"
  );

  // The disclosure now sits above the collapse branch; anchor on its own text.
  const pOpenIdx = fieldsetSource.lastIndexOf(
    '<p className={styles.fieldHint}>',
    fieldsetSource.indexOf("Frames from your screen")
  );

  it("finds the privacy disclosure's opening <p> by its own text (anchor resolves)", () => {
    expect(
      pOpenIdx,
      "expected to find the privacy disclosure's opening <p> by its own text"
    ).toBeGreaterThan(-1);
  });

  const pCloseIdx = fieldsetSource.indexOf("</p>", pOpenIdx);

  it("finds the disclosure's closing </p> (anchor resolves)", () => {
    expect(pCloseIdx, "expected to find the disclosure's closing </p>").toBeGreaterThan(-1);
  });

  const raw = fieldsetSource.slice(pOpenIdx + '<p className={styles.fieldHint}>'.length, pCloseIdx);
  const normalized = raw.replace(/\s+/g, " ").trim();

  const FROZEN_SECOND_SENTENCE =
    "Share a single window rather than your whole screen, and close any " +
    "gradebook, inbox, or student submission first.";

  it("the second sentence is byte-equal to the frozen literal - it must not change by even one character", () => {
    expect(
      normalized.endsWith(FROZEN_SECOND_SENTENCE),
      "the disclosure's second sentence - the screen/window recommendation and the three named surfaces - " +
        "must not change by even one character"
    ).toBe(true);
  });

  const firstSentence = normalized.slice(0, normalized.length - FROZEN_SECOND_SENTENCE.length).trim();

  it("the first sentence is non-empty", () => {
    expect(
      firstSentence.length,
      "expected non-empty text before the frozen second sentence"
    ).toBeGreaterThan(0);
  });

  it("the first sentence does not contain the whole word record/recording", () => {
    expect(firstSentence).not.toMatch(/\brecord(ing)?\b/i);
  });

  it("the first sentence still says what is transmitted (Frames)", () => {
    expect(firstSentence).toMatch(/\bframes\b/i);
  });

  it("the first sentence still names the recipient as third-party", () => {
    expect(firstSentence).toMatch(/third-party/i);
  });

  it("the first sentence still names the recipient type as an AI provider", () => {
    expect(firstSentence).toMatch(/AI provider/i);
  });
});

// ---------------------------------------------------------------------------
// docs/a18-test-notes.md 5.9: a hedge denylist is the unbounded denylist the
// caps forbid. Freeze the whole disclosure whole instead - this row changed
// exactly one word in it (the fact regexes above stay, for the readable
// diff on a mismatch; equality is what actually discriminates a hedge).
// ---------------------------------------------------------------------------

describe("A18 5.9: the privacy disclosure is frozen whole (Ruling 5's option 1, applied to this block)", () => {
  const fieldsetSource = readHostSource(
    path.join(WALKTHROUGH_ANNOUNCEMENT_DIR, "AnnouncementCourseFieldset.tsx"),
    "utf-8"
  );

  // First </fieldset>, not the last: see the A18 AC-3 block above (W3 M1 added
  // a SECOND fieldset after the one holding the disclosure).
  const fieldsetCloseIdx = fieldsetSource.indexOf("</fieldset>");
  const pOpenIdx = fieldsetSource.lastIndexOf(
    '<p className={styles.fieldHint}>',
    fieldsetSource.indexOf("Frames from your screen")
  );
  const pCloseIdx = fieldsetSource.indexOf("</p>", pOpenIdx);
  const raw = fieldsetSource.slice(pOpenIdx + '<p className={styles.fieldHint}>'.length, pCloseIdx);
  const normalized = raw.replace(/\s+/g, " ").trim();

  const FROZEN_DISCLOSURE =
    "Frames from your screen are sent to a third-party AI provider to be read while you capture. " +
    "Share a single window rather than your whole screen, and close any gradebook, inbox, or student submission first.";

  it("both anchors resolve", () => {
    expect(fieldsetCloseIdx).toBeGreaterThan(-1);
    expect(pOpenIdx).toBeGreaterThan(-1);
    expect(pCloseIdx).toBeGreaterThan(-1);
  });

  it("no later hint sits between the disclosure's </p> and the first </fieldset> - the anchor resolved to the disclosure, not a sibling", () => {
    // WALKTHROUGH-MIMIC-CHAT: the disclosure moved above the collapse branch
    // (before the first fieldset), so the anchor is its own text; the opening
    // <p> must sit directly on it.
    const between = fieldsetSource.slice(pOpenIdx + '<p className={styles.fieldHint}>'.length, fieldsetSource.indexOf("Frames from your screen"));
    expect(between.trim()).toBe("");
  });

  it("the whole disclosure, whitespace-normalized, is byte-equal to the frozen literal", () => {
    expect(normalized).toBe(FROZEN_DISCLOSURE);
  });
});
