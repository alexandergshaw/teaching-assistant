import { describe, it, expect, vi } from "vitest";

import fs from "fs";
import path from "path";
import ts from "typescript";

// L15: this file walks a real directory tree / reads many real files.
// vitest's 5000ms default testTimeout treats that as slow-but-fine when
// run alone, and as a false timeout under concurrent `npm test` load from
// sibling agents (measured: the slowest single top-level it() here runs
// well under 1s alone). Raised to the repo's existing slow-test
// convention of 30_000, already used by canvas-client-boundary.
// transitive.test.ts and runtime-import-graph.test.ts - this changes
// nothing about what any test asserts.
vi.setConfig({ testTimeout: 30_000 });

// A11y regression guard (workflows/lecture UX audit, A1/A3/A9): every <th>
// under this directory must carry a `scope=` attribute - `scope="col"` for a
// column header, `scope="row"` for a row header - or a screen reader has no
// programmatic association between a data cell and the header that names it.
// vitest here is node-env and renders no component (vitest.config.ts), so
// this is a text-level structural guard, not a rendered-DOM assertion -
// matching automation-draft-persistence.test.ts's own regex/text-scan idiom
// (this directory) rather than anything that needs a DOM.
//
// What this catches TODAY (before this guard existed, all three were true):
//   - run-input/RunInputTable.tsx's sortable column headers (A1) and its
//     selection-checkbox/detail headers had no `scope=` at all.
//   - run-results.tsx's five schedule-summary headers had no `scope=`.
// Both are fixed as part of this same change; this test is what keeps them
// (and any future <th> added anywhere under workflows/**) from regressing.
const WORKFLOWS_DIR = path.resolve(process.cwd(), "src/app/components/workflows");

function listTsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listTsxFiles(full, out);
    } else if (entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

// Resolve JSX through the MUI import and its rendered component, ignoring strings.
function headerTags(source: string): { text: string; scoped: boolean }[] {
  const file = ts.createSourceFile("headers.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const cells = new Set<string>();
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const moduleName = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (moduleName === "@mui/material/TableCell" && clause?.name) cells.add(clause.name.text);
    if (moduleName === "@mui/material" && clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const name of clause.namedBindings.elements) {
        if ((name.propertyName ?? name.name).text === "TableCell") cells.add(name.name.text);
      }
    }
  }
  const headers: { text: string; scoped: boolean }[] = [];
  function visit(node: ts.Node): void {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(file);
      const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
      const rendered = attrs.find((attr) => attr.name.getText(file) === "component")?.initializer;
      const isHeader = tag === "th" || (cells.has(tag) && rendered && ts.isStringLiteral(rendered) && rendered.text === "th");
      if (isHeader) headers.push({ text: node.getText(file), scoped: attrs.some((attr) => attr.name.getText(file) === "scope" && !!attr.initializer) });
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return headers;
}

describe("every <th under workflows/** carries a scope= attribute", () => {
  const files = listTsxFiles(WORKFLOWS_DIR);

  it("finds .tsx files to scan - a check over nothing proves nothing", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it("finds at least one <th to prove the scan is live, not a vacuous pass", () => {
    const anyTh = files.some((f) => headerTags(fs.readFileSync(f, "utf-8")).length > 0);
    expect(anyTh).toBe(true);
  });

  it("detects scoped MUI headers and rejects headers without scope", () => {
    const prefix = 'import { TableCell as Cell } from "@mui/material";';
    expect(headerTags(prefix + 'const x = <Cell component="th" scope="col" />;')).toEqual([expect.objectContaining({ scoped: true })]);
    expect(headerTags(prefix + 'const x = <Cell component="th" />;')).toEqual([expect.objectContaining({ scoped: false })]);
    expect(headerTags('const x = "<th>";')).toEqual([]);
  });

  it("never renders a <th without scope=", () => {
    const violations: string[] = [];
    for (const file of files) {
      const source = fs.readFileSync(file, "utf-8");
      const rel = path.relative(process.cwd(), file).split(path.sep).join("/");
      const matches = headerTags(source);
      for (const tag of matches) {
        if (!tag.scoped) {
          violations.push(`${rel}: ${tag.text.replace(/\s+/g, " ").trim()}`);
        }
      }
    }
    expect(violations, `\n${violations.join("\n")}`).toEqual([]);
  });
});
