import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// These hosts have app-wide Material UI equivalents. Browser media, SVG,
// rich-text semantics and native option/file-picker behavior are independent.
const migratedHosts = new Set([
  "button", "a", "label", "hr", "progress", "input", "textarea", "select", "form", "fieldset", "legend",
  "div", "span", "main", "section", "article", "aside", "header", "footer", "nav",
  "p", "h1", "h2", "h3", "h4", "h5", "h6",
  "ul", "ol", "li", "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td", "col", "colgroup",
  "details", "summary", "pre", "code", "figure", "figcaption", "dl", "dt", "dd",
]);
const possibleHost = new RegExp(`<(?:${[...migratedHosts].join("|")})(?=[\\s/>])`);

function viewFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return viewFiles(path);
    return path.endsWith(".tsx") && !path.endsWith(".test.tsx") ? [path] : [];
  });
}

function intrinsicViolations(path: string, contents: string): string[] {
  if (!possibleHost.test(contents)) return [];
  const file = ts.createSourceFile(path, contents, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const violations: string[] = [];
  function visit(node: ts.Node, inSvg: boolean) {
    const element = ts.isJsxElement(node) ? node.openingElement
      : ts.isJsxSelfClosingElement(node) ? node : undefined;
    const tag = element?.tagName;
    if (tag && ts.isIdentifier(tag)) {
      if (!inSvg && migratedHosts.has(tag.text) && !(tag.text === "input" && element && hiddenInput(element.attributes))) {
        const { line } = file.getLineAndCharacterOfPosition(tag.getStart(file));
        violations.push(`${path}:${line + 1} <${tag.text}>`);
      }
      if (tag.text === "svg") inSvg = true;
      if (tag.text === "foreignObject") inSvg = false;
    }
    ts.forEachChild(node, (child) => visit(child, inSvg));
  }
  visit(file, false);
  return violations;
}

function hiddenInput(attributes: ts.JsxAttributes): boolean {
  const props = attributes.properties.filter(ts.isJsxAttribute);
  const value = (name: string) => props.find(prop => prop.name.getText() === name)?.initializer?.getText();
  const type = value("type")?.replace(/^["']|["']$/g, "");
  if (type === "hidden") return true;
  if (type !== "file") return false;
  return props.some(prop => prop.name.getText() === "hidden" && (!prop.initializer || prop.initializer.getText() === "{true}"))
    || value("style") === "{visuallyHidden}"
    || /^\{\{\s*display:\s*["']none["']\s*\}\}$/.test(value("style") ?? "")
    || value("className") === "{tableStyles.hiddenInput}";
}

describe("Material UI adoption in app views", () => {
  it("allows hidden browser pickers and catches visible fields, including a false hidden flag", () => {
    const example = '<><input type="hidden" /><input type="file" hidden /><input type="file" hidden={false} /><input type="color" /><textarea /><select /></>';
    expect(intrinsicViolations("fields.tsx", example)).toEqual(["input", "input", "textarea", "select"].map(tag => `fields.tsx:1 <${tag}>`));
  });
  it("uses Material components for migrated controls, layouts, lists, tables and typography", () => {
    expect(viewFiles("src/app").flatMap((path) => intrinsicViolations(path, readFileSync(path, "utf8")))).toEqual([]);
  }, 60_000);

  it("recognizes JSX hosts across layouts and nested SVG namespaces", () => {
    const example = `<>
      <div>{ready && <button>Save</button>}</div>
      <table><tbody><tr><td><a href="/">Open</a></td></tr></tbody></table>
      <svg><a href="#area"><text>Area</text></a><foreignObject><p>HTML</p></foreignObject></svg>
    </>`;
    expect(intrinsicViolations("view.tsx", example)).toEqual([
      "view.tsx:2 <div>", "view.tsx:2 <button>", "view.tsx:3 <table>",
      "view.tsx:3 <tbody>", "view.tsx:3 <tr>", "view.tsx:3 <td>",
      "view.tsx:3 <a>", "view.tsx:4 <p>",
    ]);
  });

  it("preserves native document, media and inline semantics and ignores embedded document strings", () => {
    const example = `<html><body><Box component="main">
      <Typography component="h1"><strong>Recorded</strong> <time>today</time></Typography>
      <video controls><track kind="captions" /></video><canvas /><audio /><img alt="Example" />
      <svg><title>Plot</title><a href="#plot"><path /></a></svg>
      <iframe srcDoc={'<p><a href="#reading">Handout</a></p>'} />
    </Box></body></html>`;
    expect(intrinsicViolations("view.tsx", example)).toEqual([]);
  });
});
