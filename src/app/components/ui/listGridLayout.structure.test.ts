import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), "src/app", path), "utf8");
const gridLists: Record<string, string[]> = {
  "page.module.css": ["lessonSlideCard", "institutionTypeaheadOption", "adaptRow", "matrixFileItem", "assignmentStepCard", "exampleCard", "bulkRow"],
  "components/TopBar.module.css": ["instItem"],
  "account/security/security.module.css": ["migrationRow", "factor"],
  "components/accommodations/AccommodationsPanel.module.css": ["row"],
  "components/template-tools.module.css": ["paragraphCard"],
  "components/KnowledgeTab.module.css": ["attachmentRow"],
  "components/one-off-tasks/OneOffTasks.module.css": ["row"],
  "components/recording/DiscussionRepliesPanel.module.css": ["resourceItem"],
  "components/repo-grades/repo-grades.module.css": ["candidateItem"],
  "components/snapshot-grading/SnapshotGrading.module.css": ["suggestionItem"],
  "components/tasks/taskAttachments.module.css": ["attachmentRow"],
  "components/workflows/WorkflowPanel.module.css": ["runProgressStepRow"],
};

function gridOverride(css: string, name: string): boolean {
  const rule = css.match(new RegExp(`\\.${name}:global\\(\\.MuiListItem-root\\)[^{}]*\\{([^}]*)\\}`));
  return !!rule && /\bdisplay:\s*grid\s*;/.test(rule[1]);
}

describe("authored grid rows inside Material lists", () => {
  for (const [file, names] of Object.entries(gridLists)) {
    it(`${file} retains its grid layout after the MUI list-item display reset`, () => {
      const css = read(file);
      for (const name of names) {
        expect(gridOverride(css, name), name).toBe(true);
        expect(gridOverride(css.replaceAll(":global(.MuiListItem-root)", ""), name), name).toBe(false);
      }
    });
  }

  it("positions the task checkbox, readable body and actions in DOM order, with a full-width editor", () => {
    const source = read("components/one-off-tasks/TaskRow.tsx");
    const file = ts.createSourceFile("TaskRow.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const rows: string[][] = [];
    function visit(node: ts.Node): void {
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText(file) === "ListItem") {
        const classes = node.children.flatMap((child) => {
          const opening = ts.isJsxElement(child) ? child.openingElement : ts.isJsxSelfClosingElement(child) ? child : undefined;
          const attr = opening?.attributes.properties.find((prop) => ts.isJsxAttribute(prop) && prop.name.getText(file) === "className");
          return attr ? [attr.getText(file)] : [];
        });
        rows.push(classes);
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
    expect(rows).toContainEqual(["className={styles.checkbox}", "className={styles.rowBody}", "className={styles.rowActions}"]);
    expect(rows).toContainEqual(["className={styles.editForm}"]);
    const css = read("components/one-off-tasks/OneOffTasks.module.css");
    expect(css).toMatch(/grid-template-columns:\s*auto minmax\(0, 1fr\) auto/);
    expect(css).toMatch(/\.editForm\s*\{[^}]*grid-column:\s*1 \/ -1/);
    expect(css).toMatch(/@media \(max-width: 600px\)[\s\S]*grid-template-columns:\s*auto minmax\(0, 1fr\)/);
    expect(css).toMatch(/@media \(max-width: 600px\)[\s\S]*\.rowActions\s*\{[^}]*grid-column:\s*2;\s*grid-row:\s*2/);
  });
});
