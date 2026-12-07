// THE ENFORCER (plan-v2.md "Enforcement (B5) - the deliverable gets an
// executing gate"). Measured before this file existed: nothing in `npm test`
// parses docs/backlog.yml or reads docs/BACKLOG.md, and `.github/**` has zero
// backlog references. That means the kind/area migration this wave ships
// could pass every other gate - lint, tsc, next build, every OTHER test in
// src/tools/backlog/ - while docs/BACKLOG.md still showed the old four flat
// state-keyed tables, or drifted from docs/backlog.yml the moment someone
// next hand-edits one file and not the other. This file is what makes that
// impossible: it is the one test in the suite that opens the REAL committed
// files on disk, not a fixture, and fails the instant they disagree.
//
// Three separate guarantees, each with its own `it`, because each fails for
// a different reason and a reader chasing a red run should not have to guess
// which invariant broke:
//   1. docs/BACKLOG.md is byte-identical to a fresh render of docs/backlog.yml
//      (the same check backlog:check-generated runs, but exercised by `npm
//      test` - which every gate in this repo already runs - rather than only
//      by a separate npm script an implementer could forget to invoke).
//   2. every row carries a `kind` this repo recognises and an `area` that is
//      registered in src/tools/backlog/areas.ts - the two fields this wave
//      added to the schema. A row with a stray or unregistered value would
//      already throw inside parseBacklogYaml, but asserting it explicitly
//      here means a future reader sees WHY the fixture matters, not just
//      that parsing happened not to throw.
//   3. the row count is a FROZEN LITERAL (31: the 29 this migration produced,
//      plus A14 and A15, the two live defects the N15a seam check found and
//      filed on 2026-09-15 - the bump below is what that filing looked like,
//      and it is the canary working as designed rather than an obstacle),
//      not `.length` compared to itself or to some derived
//      value. A silently dropped row - the exact failure mode a `.yml` merge
//      conflict or a careless hand-edit produces - changes what parses, and
//      a literal is the only assertion that notices when nothing else does.
//      This number must be bumped by hand, in the same commit, whenever a
//      row is legitimately added or removed - never loosened to `.length`
//      to make a future failure convenient.
//
// SABOTAGE-CHECKED 2026-09-15 per this wave's brief: docs/BACKLOG.md was
// hand-edited by one character (a single space inserted into the header
// prose), the suite was run and this file's byte-identity assertion went
// RED with a "first difference" line number, and the file was then restored
// by re-running `npm run backlog:render`. A test that was not watched fail
// is not evidence - this one was watched fail, on this exact file, before
// being trusted.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseBacklogYaml } from "./yaml-codec";
import { renderBacklogMarkdown } from "./render";
import { isBacklogKind } from "./types";
import { isBacklogArea } from "./areas";

const REPO_ROOT = process.cwd();
const YAML_PATH = resolve(REPO_ROOT, "docs/backlog.yml");
const MARKDOWN_PATH = resolve(REPO_ROOT, "docs/BACKLOG.md");

// Frozen literal (see header comment above for why `.length` is not an
// acceptable substitute). Bump this by hand, in the same commit, the next
// time a row is legitimately added to or removed from docs/backlog.yml.
// 53 -> 55: A40 and A41 filed 2026-09-23, the two defects the A39
// interaction census found in passing (docs/a39-census.md section 5.2 /
// RES-A39-3, and section 4 P7 / RES-A39-4).
// 55 -> 56: A42 filed 2026-09-23, the stripComments source-text-instrument
// defect found in passing while building 837f2e3 (see A42's own `from`).
// 71 -> 84: RES-FILL-1 through RES-FILL-13 filed 2026-09-28, transcribed from
// docs/a39-incremental-fill-architecture.md section 13's residual register
// (round 2 of two) - the A39 grading feature flag's flip condition requires
// these to exist as rows before the flag can turn on.
// 92 -> 99: backlog-hygiene filing pass 2026-10-04 added WA-POST-LOCK,
// WA-DRAFT-LOSS, GR-POST-ONE-CONFIRM, RG-GRADEALL-CONFIRM, SMOOTH-GRADER,
// SMOOTH-WALKTHROUGH and SMOOTH-BASELINE (seven new rows); A7 was updated in
// place, not added.
// 107 -> 110: ANNOUNCEMENTS-TAB group-close residuals filed 2026-10-04 -
// WA-MOVE-WALK (R-3 end-to-end browser walk), WA-SWITCHER-PLACEMENT (R-5
// switcher placement reads well), WA-RETIRED-POINTER (R-12 stale-pointer
// redirect, owner decision) - all owner-state follow-ups of the completed move.
// 110 -> 111: WA-S2M8-WALK filed 2026-10-04 at WALKTHROUGH-OVERHAUL close -
// the consolidated owner/browser walk residual for the S2 one-row + M8
// scroll-to-draft changes (felt/rendered behavior vitest cannot certify).
// 111 -> 113: WA-POST-LOCK recon (a7486132) surfaced two more announcement
// mass-republish paths its own fix does not close - WA-POST-RETRY (one-click
// re-post after an ambiguous failure, dispatchable after WA-POST-LOCK) and
// WA-POST-DEDUP (server-side idempotency, owner-blocked on a live Canvas +
// fail-open/closed policy). Filed 2026-10-04.
// 113 -> 114: GRADE-INFER-MERGE filed 2026-10-04 from the RES-FILL-3 scope
// recon (F15/R-4) - a wrong-student grade mis-attribution under model inference
// (byBase merges two distinct submitters), higher-severity than the refactor
// it was found under; the RES-FILL-3 oracle freezes its buggy before-state.
// 114 -> 115: WA-POST-RETRY-TAKE filed 2026-10-04 from the WA-POST-RETRY scope
// recon (F-1/R-4) - the take/recording announcement path shares the same
// arm-survives-error one-click re-post + over-claiming "Nothing was posted"
// copy; serializes after WA-POST-RETRY to copy its landed fix shape.
// 115 -> 117: two visual-overhaul requests filed 2026-10-05 (owner, direct chat) -
// REPO-HEADER-VISUAL (repo-grades table header) + GRADING-CHAT-VISUAL (llm-like
// grading tool); both look-and-feel only, disjoint file sets, worked concurrently.
// 117 -> 118: ONE-OFF-TASKS filed 2026-10-05 (owner, direct chat) - a new top-level
// "One-Off Tasks" tab + a simple cross-college task-management tool.
// 118 -> 119: N15-PHOTO-DOWNSCALE filed 2026-10-05 at the N15 W3 push - the phone-photo
// downscale fast-follow surfaced by the W3 scope check (F4/RES-N15-5), owner-gated on
// measuring one real photo against the 2752512-byte wire budget.
// 119 -> 120: RES-A39-3B filed 2026-10-05 from the A39 interaction-cost recon - the
// cartridge path grades against a two-label string, not a real assignment description
// (carved out of A39, previously unfiled per a39-census section 8 / A40 note).
// 120 -> 122: two owner direct requests filed 2026-10-06 - KNOWLEDGE-ASK-AI-UNGATE
// (Ask AI no longer hidden until the summary, shipped a441617f) + ASK-AI-VOICE-TOGGLE
// (in-my-voice vs informational toggle in the Ask AI chat modal).
// 122 -> 123: KNOWLEDGE-SWITCH-SPEED filed 2026-10-06 - institution switch on the
// Knowledge tab blocks on a full-body page reload; render the tree from summaries first.
// 123 -> 126: three owner direct requests filed 2026-10-06 - ONE-OFF-TASKS-MOVE
// (move the tab to a Courses rail item, resolving ONE-OFF-TASKS FORK 1),
// COURSES-COLUMN-SEARCH (per-column search), COURSES-TABLE-SPEED (slow load).
// 126 -> 127: KNOWLEDGE-ATTACHMENTS-DND filed 2026-10-06 (shipped c9211e11) - the
// knowledge attachments section accepts drag-and-dropped files.
// 127 -> 128: KNOWLEDGE-CREATE-LAG filed 2026-10-06 - creating a page full-refetches
// every page body via refresh(); fix = optimistic insert.
// 128 -> 129: KNOWLEDGE-ASK-AI-INDEPENDENT filed 2026-10-06 - Ask AI persists across
// page/institution nav + citations link out to the cited page.
// 132 -> 133: CHAT-GRADING-DND filed 2026-10-06 (shipped) - drag-and-drop files into the
// grading-chat composer, reusing the KNOWLEDGE-ATTACHMENTS-DND pattern + the onSubmitFiles path.
// 133 -> 134: GDRIVE-URL filed 2026-10-06 (W1 shipped) - the grading-chat URL mode accepts
// Google Drive sharing links (parse id -> direct-download fetch -> existing file-grading path).
// 134 -> 135: RECORDING-GRADER-UX filed 2026-10-06 (W1 shipped) - screen-recording-grader UX
// overhaul; W1 setup-collapse + notices extraction (panel 1000 -> 996); FORK 1 = keep OCR.
// 135 -> 136: GRADING-CHAT-CONTROLS filed 2026-10-06 (harshness seam W1 shipped) - clear fields,
// copy feedback, harshness control, loading indicators; harshness prompt seam landed, rest pending.
// 136 -> 137: RECORDING-DETECTION-RELIABILITY filed 2026-10-06 - the recording grader silently
// misses discussion posts (the keep gate has no scroll term; the "too fast" notice is backpressure-bound).
// 137 -> 138: COMPOSITE-SUBMISSION filed 2026-10-06 (W1 seam shipped) - one student's submission
// can be multiple parts (file + url + text) graded as one row; W1 union+merge+action+driver.
// 138 -> 139: ANNOUNCEMENT-VIEW-CHAT-MIMIC filed 2026-10-06 - the announcements-from-a-recording
// view (TakeAnnouncementPanel) restyled to mimic the grading-chat view; serializes after the composer chain.
// 139 -> 140: RECORD-SCREEN-SUBMISSION filed 2026-10-06 (shipped) - a Record mode on the chat grading
// composer captures screen frames as image parts graded as one row via the composite path.
// 140 -> 141: ZIP-LINK-SUBMISSION filed 2026-10-07 (shipped) - zip grading resolves Canvas *_link.html
// URL submissions (github / vscode.dev->github) and grades the linked content, not the redirect page.
// 141 -> 142: CHAT-GRADING-TABLE-SEARCH filed 2026-10-07 (shipped) - a default-off searchable prop on
// GradingResults filters the chat grading table; the 3 non-chat mounts stay byte-identical.
// 142 -> 143: WALKTHROUGH-ANNOUNCEMENT-CHAT-MIMIC filed 2026-10-07 (shipped) - WalkthroughAnnouncementPanel
// restyled to the grading-chat look (bare-sibling root + cross-imported annChat skin, orphan-neutral).
// 143 -> 144: REGRADE-AFTER-BATCH filed 2026-10-08 (shipped) - a per-row Regrade control on the chat
// grading table re-runs a graded row in place (driver.regrade + the edits-shadow clear).
// 144 -> 145: FEEDBACK-LENGTH-CONTROL filed 2026-10-08 (W1 seam shipped) - a word-count control for the
// grading feedback length; W1 is the byte-identical prompt seam (8th param), W2 the numeric panel control.
// 145 -> 146: SUBMISSION-LABELS filed 2026-10-08 (shipped) - the optional label field extended to file + url
// submission modes; driver override guarded to single-entry submissions so multi-student sources keep their names.
// 146 -> 147: ZIP-UPLOAD-LAG filed 2026-10-08 (FIX-1 shipped) - a big zip was rejected by the upload size caps
// before extraction with no client pre-flight (the "clocking"); FIX-1 adds a client size pre-flight + worded error.
// 186 -> 187: automatic dispatch implementation row filed 2026-10-13.
// Instrument: npm.cmd run test:paths src/tools/backlog/backlog-file.structure.test.ts
// observed the added row against the prior frozen literal.
// 187 -> 186: A40-D5 closed with the checked typed-origin boundary, 2026-10-13.
// 186 -> 187: repo-owned continuous-loop feature filed, 2026-10-13.
// 187 -> 188: measured agnostic-loop delay controls filed, 2026-10-13.
// 188 -> 191: Tier-3 tab waves 2-4 filed 2026-10-15 from scope section 10 R3.
// 191 -> 192: owner-requested PowerPoint template slide library filed 2026-10-15.
// 192 -> 193: owner-requested document/PDF template abstraction filed 2026-10-15.
// 193 -> 194: owner-requested Courses column drag reordering filed 2026-10-15.
// Instrument: node counts /^- id:/gm in docs/backlog.yml; backlog-file test parses it.
// 2026-11-08: `rg -c '^- id:' docs/backlog.yml` measured 234 rows on the
// clean main YAML; nine newly filed rows and four rows retained from the
// committed rendered backlog bring the candidate to 247 row-start lines.
// The prior 194 canary was already stale; this does not reconcile its history.
// 2026-11-24: the committed YAML declares 273 rows. Measured independently
// from the parser by counting lines beginning with `- id:`.
// 2026-12-06: `rg -c '^- id:' docs/backlog.yml` measured 275 rows after
// adding the live Strayer verification and its LMS-family worker follow-up.
// The verified live Strayer prerequisite was then closed; the same command
// measured 274 remaining rows, with its worker follow-up retained.
const EXPECTED_ROW_COUNT = 274;

describe("docs/backlog.yml <-> docs/BACKLOG.md, read from the REAL committed files (not a fixture)", () => {
  const yamlText = readFileSync(YAML_PATH, "utf-8");
  const markdownText = readFileSync(MARKDOWN_PATH, "utf-8");
  const items = parseBacklogYaml(yamlText);

  it("has exactly the row count this migration produced - a silently dropped row must fail this, not slide through as a smaller-but-still-green suite", () => {
    expect(items.length).toBe(EXPECTED_ROW_COUNT);
  });

  it("renders docs/backlog.yml byte-for-byte identical to the committed docs/BACKLOG.md", () => {
    const fresh = renderBacklogMarkdown(items);
    expect(fresh).toBe(markdownText);
  });

  it("gives every row a `kind` this repo recognises (bug, feature, or chore - never null, never a stray string)", () => {
    const badRows = items.filter((item) => !isBacklogKind(item.kind));
    expect(badRows.map((r) => r.id)).toEqual([]);
  });

  it("gives every row an `area` registered in src/tools/backlog/areas.ts (never free text, never a typo'd slug)", () => {
    const badRows = items.filter((item) => !isBacklogArea(item.area));
    expect(badRows.map((r) => r.id)).toEqual([]);
  });
});
