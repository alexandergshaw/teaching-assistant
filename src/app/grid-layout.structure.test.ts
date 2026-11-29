import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

function applicationFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return applicationFiles(path);
    return /\.(css|tsx)$/.test(path) && !path.endsWith(".test.tsx") ? [path] : [];
  });
}

const flexDisplay = /^(inline-)?flex$/;

describe("app-owned UI positioning", () => {
  it("uses Grid in view styles instead of declaring Flexbox containers", () => {
    const violations: string[] = [];
    for (const path of applicationFiles("src/app")) {
      const content = readFileSync(path, "utf8");
      if (path.endsWith(".css")) {
        if (/\bdisplay\s*:\s*(inline-)?flex\b/.test(content.replace(/\/\*[\s\S]*?\*\//g, ""))) violations.push(path);
        continue;
      }
      const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      function visit(node: ts.Node) {
        let value: ts.Expression | undefined;
        if (ts.isPropertyAssignment(node) && /^['"]?display['"]?$/.test(node.name.getText(source))) value = node.initializer;
        if (ts.isJsxAttribute(node) && node.name.getText(source) === "display") {
          value = node.initializer && ts.isJsxExpression(node.initializer) ? node.initializer.expression
            : node.initializer && ts.isStringLiteral(node.initializer) ? node.initializer : undefined;
        }
        if (value && ts.isStringLiteralLike(value) && flexDisplay.test(value.text)) {
          violations.push(`${path}:${source.getLineAndCharacterOfPosition(value.getStart(source)).line + 1}`);
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
    expect(violations).toEqual([]);
  });
});
