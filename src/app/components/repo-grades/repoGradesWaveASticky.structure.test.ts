import { readHostSource } from "@/test/material-host-source";
// RG-SEARCH-STICKY Wave A (docs/repo-grades-wave-a-sticky-shell-test-notes.md):
// source/CSS-text pins for the sticky working-header shell. Nothing renders
// under vitest, so these prove the MECHANISM is present, not that it sticks on
// screen - that is the owner walk AC-F2-4 (offset under wrap, both themes,
// narrow width). Each CSS pin slices its OWN class rule block: the grid already
// had a sticky thead and the run bar already had a sticky rule, so a file-wide
// position:sticky match would pass vacuously.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "fs";
import { join } from "path";

const read = (name: string): string => name === "index.tsx" ? readFileSync(join(__dirname, name), "utf8") : readHostSource(join(__dirname, name), "utf8");

function withoutCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function withoutLineComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\/\/.*$/, ""))
    .join("\n");
}

function ruleBlock(css: string, selector: string, from = 0): string {
  const sel = css.indexOf(selector, from);
  expect(sel, `expected a ${selector} rule`).toBeGreaterThan(-1);
  const open = css.indexOf("{", sel);
  const close = css.indexOf("}", open);
  expect(open, `open brace for ${selector}`).toBeGreaterThan(-1);
  expect(close, `close brace for ${selector}`).toBeGreaterThan(open);
  return css.slice(open + 1, close);
}

const CSS = withoutCssComments(read("repo-grades.module.css"));
const INDEX = withoutLineComments(read("index.tsx"));
const HEADER = withoutLineComments(read("RepoGradesStickyHeader.tsx"));
const TYPEAHEAD = withoutLineComments(read("RepoGradesGradeSetTypeahead.tsx"));

// Slice one element by its own anchors; both ends must resolve or the test
// fails here rather than silently widening to the whole file. Duplicated on
// purpose (importing from another test file would re-run its describe blocks).
function sliceBetween(src: string, start: string, end: string): string {
  const a = src.indexOf(start);
  expect(a, `start anchor ${start}`).toBeGreaterThan(-1);
  const b = src.indexOf(end, a);
  expect(b, `end anchor ${end} after ${start}`).toBeGreaterThan(a);
  return src.slice(a, b);
}

describe("Wave A CSS: the sticky shell", () => {
  it("W-A1: .stickyShell is bounded and scrolls", () => {
    const block = ruleBlock(CSS, ".stickyShell");
    expect(block).toMatch(/(^|[\s;{])max-height\s*:/);
    expect(block).toMatch(/overflow(-y)?\s*:\s*(auto|scroll)/);
  });

  it("W-A2: every scroll container in the sheet is height-bounded", () => {
    const re = /overflow(?:-x|-y)?\s*:\s*(?:auto|scroll)/g;
    const unbounded: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(CSS)) !== null) {
      const block = CSS.slice(CSS.lastIndexOf("{", m.index) + 1, CSS.indexOf("}", m.index));
      if (!/(^|[\s;{])max-height\s*:/.test(block)) unbounded.push(block.trim().slice(0, 60));
    }
    expect(unbounded).toEqual([]);
  });

  it("W-A2: the table shares the sticky shell's scroll container", () => {
    const block = ruleBlock(CSS, ".grid");
    expect(block).not.toMatch(/overflow(-x|-y)?\s*:\s*(auto|scroll)/);
    expect(read("RepoGradesGrid.tsx")).not.toMatch(/<TableContainer/);
  });

  it("W-A3: .stickyWorkingHeader is a left/top-pinned opaque top tier", () => {
    const block = ruleBlock(CSS, ".stickyWorkingHeader");
    expect(block).toMatch(/position\s*:\s*sticky/);
    expect(block).toMatch(/(^|[\s;{])top\s*:\s*0\b/);
    expect(block).toMatch(/(^|[\s;{])left\s*:\s*0\b/);
    expect(block).toMatch(/z-index\s*:\s*4\b/);
    expect(block).toMatch(/background\s*:\s*var\(/);
  });

  it("W-A4: the thead offset references the header height and sits at z-index 2", () => {
    const block = ruleBlock(CSS, ".grid thead th");
    expect(block).toMatch(/position\s*:\s*sticky/);
    expect(block).toMatch(/top\s*:\s*var\(--rg-working-header-h/);
    expect(block).toMatch(/z-index\s*:\s*2\b/);
    expect(block).toMatch(/background\s*:\s*var\(/);
  });

  it("W-A5: the narrow-width thead un-stick survives", () => {
    const first = CSS.indexOf(".grid thead th");
    const block = ruleBlock(CSS, ".grid thead th", first + 1);
    expect(block).toMatch(/position\s*:\s*static/);
  });
});

describe("Wave A wiring", () => {
  it("W-A6: index.tsx imports AND mounts RepoGradesStickyHeader", () => {
    expect(INDEX).toMatch(/import\s+RepoGradesStickyHeader\s+from\s+["']\.\/RepoGradesStickyHeader["']/);
    expect(INDEX).toMatch(/<RepoGradesStickyHeader\b/);
  });

  it("W-A7: the run bar is GONE from the sticky header (REPO-GRADES-HEADER-SETUP-VISUAL C1); the grid thead owns Grade/Post", () => {
    expect(HEADER).not.toMatch(/RepoGradesRunBar/);
    expect(HEADER).not.toMatch(/\brunBar\b/);
    expect(INDEX).not.toMatch(/RepoGradesRunBar/);
    expect(INDEX).not.toMatch(/\brunBar\b/);
    expect(existsSync(join(__dirname, "RepoGradesRunBar.tsx"))).toBe(false);
    expect(CSS).not.toMatch(/\.runBar/);
  });

  it("W-A8: shell, then working header (holding the control slots), then children", () => {
    const shell = HEADER.indexOf("styles.stickyShell");
    const hdr = HEADER.indexOf("styles.stickyWorkingHeader");
    const slot = HEADER.indexOf("{statusBanner}");
    const kids = HEADER.indexOf("{children}");
    expect(shell).toBeGreaterThan(-1);
    expect(hdr).toBeGreaterThan(shell);
    expect(slot).toBeGreaterThan(hdr);
    expect(kids).toBeGreaterThan(slot);
  });

  it("W-A9: the header height var is published by the component", () => {
    expect(HEADER).toContain("--rg-working-header-h");
    expect(HEADER).toMatch(/setProperty\(\s*["']--rg-working-header-h["']/);
  });

  it("W-A10: Wave A leaves the plan inputs alone and keeps the banned identifiers out of the header", () => {
    expect(INDEX).toMatch(/rows=\{displayedRows\}/);
    // Wave B retires the bodyRows ban for index.tsx ONLY (it legitimately feeds
    // the grid's bodyRows prop); the full ban stays on the header.
    for (const [name, src, banned] of [
      ["index.tsx", INDEX, ["planRows"]],
      ["RepoGradesStickyHeader.tsx", HEADER, ["visibleRepoRows", "bodyRows", "planRows"]],
    ] as const) {
      for (const id of banned) {
        expect(src, `${name} must not contain ${id}`).not.toContain(id);
      }
    }
  });
});

describe("REPO-HEADER-VISUAL VH-10 pins", () => {
  it("VH-10(a): .stickyWorkingHeader never clips (no overflow => popup escapes)", () => {
    const block = ruleBlock(CSS, ".stickyWorkingHeader");
    expect(block).not.toMatch(/overflow(?:-x|-y)?\s*:/);
  });

  it("VH-10(b): both header inputs carry the shared .headerInput class", () => {
    const searchInput = sliceBetween(HEADER, "<InputBase", "/>");
    expect(searchInput, "search input (StickyHeader) must carry styles.headerInput").toMatch(/styles\.headerInput\b/);
    const typeaheadInput = sliceBetween(TYPEAHEAD, "renderInput={(params)", '"aria-label": "Choose repositories to grade"');
    expect(typeaheadInput).toMatch(/htmlInput:\s*\{\s*\.\.\.params\.slotProps\.htmlInput,\s*className:\s*\[params\.slotProps\.htmlInput\.className, styles\.headerInput\]/);
  });

  it("VH-10(c): delegates the bounded grade-set popup to MUI's portalled Autocomplete", () => {
    expect(TYPEAHEAD).toContain('import Autocomplete from "@mui/material/Autocomplete"');
    expect(TYPEAHEAD).toContain("<Autocomplete");
    expect(TYPEAHEAD).toContain(".slice(0, MAX_OPTIONS)");
    expect(TYPEAHEAD).toMatch(/const MAX_OPTIONS = 50;/);
    expect(TYPEAHEAD).not.toContain("disablePortal");
  });

  it("VH-10(d): each selected repository has a named remove button using Autocomplete's deletion handler", () => {
    const renderValue = sliceBetween(TYPEAHEAD, "renderValue=", "renderInput=");
    expect(renderValue).toContain("getItemProps({ index })");
    const chip = sliceBetween(renderValue, "<Chip", "/>");
    expect(chip).toContain("{...itemProps}");
    expect(chip).toContain('component="button"');
    expect(chip).toContain('type="button"');
    expect(chip).toContain('aria-label={`Remove ${row.repo} from the grade set`}');
    expect(chip).toContain("onClick={onDelete}");
    expect(chip).toContain("onDelete={onDelete}");
    expect(TYPEAHEAD).toContain("onToggleRepo(details.option.repo)");
  });
});

// REPO-GRADES-STATUS-PROMINENCE: the grading banner is bound to VIEW-LEVEL
// state (so it renders for both the run-bar start and the all-folders column
// start) and is visual-only (no role, no aria-live).
describe("REPO-GRADES-STATUS-PROMINENCE: sticky grading banner", () => {
  const PIN_INDEX = withoutLineComments(read("index.tsx"));
  const PIN_HEADER = withoutLineComments(read("RepoGradesStickyHeader.tsx"));
  const bannerProp = (): string => {
    const start = PIN_INDEX.indexOf("statusBanner={");
    expect(start, "statusBanner prop in index.tsx").toBeGreaterThan(-1);
    const end = PIN_INDEX.indexOf("gradeSetControl={", start);
    expect(end).toBeGreaterThan(start);
    return PIN_INDEX.slice(start, end);
  };

  it("AC-2: bound to bulkRunningFolder/bulkProgress, independent of folder scope, rendered in the sticky header", () => {
    const banner = bannerProp();
    expect(banner).toContain("bulkRunningFolder ?");
    expect(banner).toContain("bulkProgress");
    expect(banner).not.toContain("ALL_FOLDERS");
    expect(banner).not.toContain("currentSelectedFolder");
    expect(PIN_HEADER).toMatch(/\{statusBanner\}/);
    const hdr = sliceBetween(PIN_HEADER, "styles.stickyWorkingHeader", "{children}");
    expect(hdr).toContain("{statusBanner}");
  });

  it("AC-3: exactly one aria-live attribute in index.tsx, and the banner carries no role or aria-live", () => {
    expect((PIN_INDEX.match(/aria-live/g) ?? []).length).toBe(1);
    const banner = bannerProp();
    expect(banner).not.toContain("aria-live");
    expect(banner).not.toMatch(/\brole=/);
  });
});

// REPO-PAGE-OVERHAUL W3 (re-scan in the sticky header).
describe("REPO-PAGE-OVERHAUL W3: re-scan control in the sticky header", () => {
  const W_INDEX = withoutLineComments(read("index.tsx"));
  const W_HEADER = withoutLineComments(read("RepoGradesStickyHeader.tsx"));
  const W_CONTROLS = withoutLineComments(read("RepoGradesControls.tsx"));
  const rescanProp = (): string => sliceBetween(W_INDEX, "rescanControl={", "folderControl={");

  it("AC-W3-1: the header accepts and renders rescanControl inside .stickyWorkingHeader; index passes it", () => {
    expect(W_HEADER).toMatch(/rescanControl\?: ReactNode/);
    expect(sliceBetween(W_HEADER, "styles.stickyWorkingHeader", "{children}")).toContain("{rescanControl}");
    expect(W_INDEX).toContain("<RepoGradesStickyHeader");
    expect(rescanProp()).toContain('<Button type="button"');
  });

  it("AC-W3-2: Refresh keeps focus and refuses to restart an in-flight scan", () => {
    const node = rescanProp();
    expect(node).toContain("aria-disabled={scanLoading || saved.pending}");
    expect(node).not.toMatch(/\sdisabled=/);
    expect(node).toMatch(/onClick=\{\(\) => \{\s*if \(scanLoading \|\| saved\.pending\) return;\s*if \(!missingOrg\) reloadScan\(\);\s*if \(ownerId\) saved\.refresh\(\);/);
  });

  it("AC-W3-3: the Refresh button and its props are gone from RepoGradesControls and its call", () => {
    expect(W_CONTROLS).not.toContain("onRefreshScan");
    expect(W_CONTROLS).not.toContain("scanLoading");
    expect(W_CONTROLS).not.toContain("Refresh");
    expect(W_INDEX).not.toContain("onRefreshScan");
  });
});

describe("REPO-PAGE-OVERHAUL W4: Grading settings and status disclosure", () => {
  const W_INDEX = INDEX;
  const disclosure = () => sliceBetween(W_INDEX, "<Accordion ", "</Accordion>");

  it("the single settings disclosure starts collapsed and opens on request", () => {
    expect(W_INDEX.match(/<Accordion\b/g)).toHaveLength(1);
    const opening = sliceBetween(disclosure(), "<Accordion ", "<AccordionSummary");
    expect(opening).not.toMatch(/\s(?:defaultExpanded|expanded|onChange)\b/);
    const summary = sliceBetween(disclosure(), "<AccordionSummary", "</AccordionSummary>");
    expect(summary).toContain("Grading settings and status");
  });

  it("VISUAL-B: startup status and setup warnings remain visible in the collapsed summary", () => {
    const summary = sliceBetween(disclosure(), "<AccordionSummary", "</AccordionSummary>");
    expect(summary).toContain("expandIcon={<SvgIcon>");
    expect(summary).toContain("<RepoGradesStartupBrief />");
    expect(summary).toMatch(/\{\(coursesError \|\| missingOrg \|\| scanError \|\| rosterError \|\| assignmentsError \|\| canvasGateBlockedReason \|\| assignmentsEmpty \|\| scan\?\.truncated \|\| scan\?\.rateLimit\) &&\s*<Typography[^>]+role="status">Run setup needs attention/);
    const controls = withoutLineComments(read("RepoGradesControls.tsx"));
    expect(controls).toContain('<section aria-label="Grading settings">');
    expect(controls).toContain("<p>Grading settings - {settingsSummary}</p>");
    expect(controls).not.toMatch(/<(?:Accordion|details)\b/);
  });

  it("VISUAL-A: the working header uses the compact padding, bottom-aligns its fields, captions Target branch (not Search) and names both", () => {
    expect(ruleBlock(CSS, ".stickyWorkingHeader")).toMatch(/padding:\s*var\(--space-2\) var\(--space-3\)/);
    expect(ruleBlock(CSS, ".stickyWorkingHeader")).toMatch(/display:\s*grid/);
    expect(ruleBlock(CSS, ".stickyWorkingHeader")).toMatch(/align-items:\s*end/);
    expect(HEADER).not.toMatch(/>Search</);
    expect(W_INDEX).toMatch(/<Box component="span" className=\{styles\.headerInputLabel\}>Target branch<\/Box>/);
    expect(W_INDEX).not.toMatch(/>Target branch \(merged to\)</);
    expect(HEADER).toContain('"aria-label": "Search students or repositories to grade"');
    expect(HEADER).toContain('placeholder="Search repos or students"');
    expect(W_INDEX).toMatch(/slotProps=\{\{ input: \{ className: styles\.headerInput, "aria-label": "Target branch \(merged to\)"/);
  });

  it("AC-12: header actions share a top-right menu while progress stays visible", () => {
    expect(ruleBlock(CSS, ".grid thead th")).toMatch(/vertical-align:\s*top/);
    expect(CSS).not.toContain(".columnHeaderFolder");
    expect(ruleBlock(CSS, ".actionHeading .actionTrigger")).toMatch(/inset-inline-end:\s*0/);
    const grid = withoutLineComments(read("RepoGradesGrid.tsx"));
    const header = sliceBetween(grid, "className={styles.actionHeading}", "</RepoGradeActionsMenu>");
    const menu = sliceBetween(header, "<RepoGradeActionsMenu", '<MenuItem key="options"');
    expect(menu).toContain("onGradeColumn(column.folder)");
    expect(menu).toContain('onControlGradeColumn(column.folder, "stop")');
    expect(menu).toContain("onPostColumn(column, pointsPossible)");
    expect(menu).toContain("aria-describedby={gradingThisColumn ? queueStatusId : undefined}");
    expect(menu).toMatch(/secondary=\{gradingThisColumn \? null : !column\.folder[\s\S]*Uses saved automatic grading settings for this assignment\./);
    const options = sliceBetween(grid, "<Collapse in={folderOptionsOpen}", "</Collapse>");
    expect(options).toContain("onAssignmentChange(column.folder, value?.id ?? null)");
    expect(options).toContain('"aria-label": `Canvas assignment for the ${column.folder} column`');
    const progress = sliceBetween(grid, "<span id={queueStatusId}", '{busy && <span');
    expect(grid.indexOf(progress)).toBeGreaterThan(grid.indexOf("</RepoGradeActionsMenu>"));
    expect(progress).toContain('role="status"');
    expect(progress).toContain("bulkProgress.done");
    expect(grid).not.toContain("<span className={pageStyles.fieldHint}>Select</span>");
  });

  it("AC-W4-7: the disclosure groups setup and detailed status, with course filters and the gradebook outside", () => {
    const details = sliceBetween(disclosure(), "<AccordionDetails", "</AccordionDetails>");
    expect(details).toContain("<RepoGradesStartupStatus />");
    expect(details).toContain("<RepoGradeReservationRecovery />");
    expect(details).toContain("<RepoGradesDashboard");
    expect(details).toContain("<RepoGradesControls");
    expect(details).toContain("<RepoGradesStatusBanners");
    expect(W_INDEX).not.toContain("<LinkUsernamesPanel");
    const close = W_INDEX.indexOf("</Accordion>");
    expect(W_INDEX.indexOf("<RepoGradeCourseFilters")).toBeGreaterThan(close);
    expect(W_INDEX.indexOf("<RepoGradesStickyHeader")).toBeGreaterThan(close);
  });

  it("AC-W4-4: still exactly one aria-live in comment-stripped index.tsx", () => {
    expect((W_INDEX.match(/aria-live/g) ?? []).length).toBe(1);
  });
});
