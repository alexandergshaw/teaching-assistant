import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Source contracts for the two rails that previously used MUI's fixed,
// overflow-hidden default. Rendered pointer behavior needs a browser check.
function supportsMobileOverflow(source: string): boolean {
  const file = ts.createSourceFile("view.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let opening: ts.JsxOpeningElement | undefined;
  function visit(node: ts.Node): void {
    if (!opening && ts.isJsxOpeningElement(node) && node.tagName.getText(file) === "Tabs") opening = node;
    ts.forEachChild(node, visit);
  }
  visit(file);
  if (!opening) return false;
  const props = opening.attributes.properties.filter(ts.isJsxAttribute);
  const literal = (name: string) => {
    const value = props.find((prop) => prop.name.getText(file) === name)?.initializer;
    return value && ts.isStringLiteral(value) ? value.text : undefined;
  };
  const mobile = props.find((prop) => prop.name.getText(file) === "allowScrollButtonsMobile");
  return literal("variant") === "scrollable" && literal("scrollButtons") === "auto"
    && !!mobile && !mobile.initializer && !!literal("aria-label");
}

describe("mobile overflow for primary and conditional repository tabs", () => {
  for (const path of ["src/app/page.tsx", "src/app/components/RepoDetail.tsx"]) {
    it(`${path} exposes scroll controls at narrow widths`, () => {
      const source = readFileSync(resolve(process.cwd(), path), "utf8");
      expect(supportsMobileOverflow(source)).toBe(true);
      const fixed = source.replace('variant="scrollable"', 'variant="standard"');
      expect(fixed).not.toBe(source);
      expect(supportsMobileOverflow(fixed)).toBe(false);
      const hiddenMobileControls = source.replace("allowScrollButtonsMobile", "");
      expect(hiddenMobileControls).not.toBe(source);
      expect(supportsMobileOverflow(hiddenMobileControls)).toBe(false);
    });
  }
});
