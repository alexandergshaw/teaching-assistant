// Source wiring only. Browser layout and focus require the actual-component fixture.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (path: string) => readFileSync(join(process.cwd(), "src/app/components", path), "utf8");
const panel = read("grading-chat/GradingChatPanel.tsx");
const css = read("grading-chat/grading-chat.module.css");
const results = read("GradingResults.tsx");
const context = read("grading-results/GradingResultsContext.tsx");

function composerContainsOnlyInput(source: string): boolean {
  const start = source.indexOf("<Box ref={submissionsRef} role="region" aria-label="Add submission" tabIndex={-1} className={chatStyles.stickyComposer}>");
  if (start < 0) return false;
  const dock = source.slice(start, source.indexOf("</Box>", start));
  return dock.includes("<ChatComposer") && !/<(?:LedgerNotice|RecordingSplitConfirm|GradingProgress|ChatRepositoryEvidence|ChatRepositoryMappings|ChatFileRolePreview)\b/.test(dock);
}

describe("responsive grading chat presentation wiring", () => {
  it("keeps every intake surface in flow, with only the input inside the dock", () => {
    expect(composerContainsOnlyInput(panel)).toBe(true);
    const dock = panel.indexOf("<Box ref={submissionsRef} role="region" aria-label="Add submission" tabIndex={-1} className={chatStyles.stickyComposer}>");
    for (const name of ["LedgerNotice", "RecordingSplitConfirm", "GradingProgress"]) {
      expect(panel.indexOf("<" + name)).toBeGreaterThan(-1);
      expect(panel.indexOf("<" + name)).toBeLessThan(dock);
    }
    expect(composerContainsOnlyInput('<Box ref={submissionsRef} role="region" aria-label="Add submission" tabIndex={-1} className={chatStyles.stickyComposer}><LedgerNotice /><ChatComposer /></div>')).toBe(false);
  });

  it("keeps MUI setup disclosure in the user's chosen state when grading starts", () => {
    expect(panel).toContain('<Accordion className={chatStyles.setupDisclosure} expanded={setupExpanded}');
    expect(panel).toContain('sessionReady ? "Assignment setup (locked)" : "Assignment setup"');
    expect(panel).not.toContain("setSetupExpanded(false)");
    const reset = panel.slice(panel.indexOf("const handleNewSession"), panel.indexOf("const withPreparing"));
    expect(reset.indexOf("window.confirm")).toBeLessThan(reset.indexOf("setSetupExpanded(true)"));
  });

  it("turns sticking off for narrow or short viewports and bounds the rendered floor", () => {
    expect(css).toMatch(/@media \(max-width: 1024px\), \(max-height: 700px\)\s*\{\s*\.stickyComposer\s*\{\s*position: static/);
    expect(css).toContain("min-height: min(var(--composer-floor, 0px), 25vh)");
    expect(css).toContain("max-height: 25vh");
    expect(css).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
  });

  it("keeps the composer in normal flow whenever results are present", () => {
    expect(panel).toMatch(/\{hasRows && driver\.run && \([\s\S]*?<Box ref=\{resultsRef\} tabIndex=\{-1\} component="section" aria-label="Grading results" className=\{chatStyles\.stream\} aria-busy=\{busy\}>/);
    expect(panel.indexOf("chatStyles.stream")).toBeLessThan(panel.indexOf("chatStyles.stickyComposer"));
    expect(css).toMatch(/\.stream\s*~\s*\.stickyComposer\s*\{\s*position:\s*static\s*;/);
  });

  it("names focusable local scroll regions, keeps the matrix, and opts in only chat", () => {
    expect(panel).toMatch(/diagnosticsScroll\} role="region" aria-label="Run diagnostics table" tabIndex=\{0\}/);
    expect(results).toMatch(/layout.tableScroll[^>]+role="region" aria-label="Grading results table" tabIndex=\{0\}/);
    expect(results).toContain("Scroll the table sideways for all criteria and actions.");
    expect(results).toContain("<ResultsTableHeaderRow");
    expect(panel.slice(panel.indexOf("<GradingResults"), panel.indexOf("<RunDiagnostics"))).toContain("compactContext");
    expect(context).toContain("return compactContext ? (");
    expect(context).toContain('summary={<>Grading context</>}');
    expect(context).toContain("<AppDisclosure");
    expect(context).not.toMatch(/<AppDisclosure[^>]*\b(?:expanded|defaultExpanded)[=\s>]/);
    for (const path of ["GradingTab.tsx", "GithubGradingPanel.tsx", "LiveFeedPanel.tsx"]) expect(read(path)).not.toContain("compactContext");
  });
});
