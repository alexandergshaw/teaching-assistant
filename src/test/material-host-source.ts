import ts from "typescript";
import { readFileSync } from "node:fs";

export function readHostSource(file: string | URL, encoding: "utf8" | "utf-8", tables = false): string {
  const source = readFileSync(file, encoding);
  return (typeof file === "string" ? file : file.pathname).endsWith(".tsx") ? materialHostSource(source, tables) : source;
}

/**
 * Expose host elements to structural tests of DOM nesting and accessibility.
 * Resolve actual Material imports, literal host overrides and matching closing
 * tags. Preserve dynamic/custom components and all behavior-bearing attributes.
 */
export function materialHostSource(source: string, tables = false): string {
  const tree = ts.createSourceFile("view.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const defaults: Record<string, string> = { Box: "div", FormLabel: "label", Link: "a", List: "ul", ListItem: "li" };
  if (tables) Object.assign(defaults, { Table: "table", TableHead: "thead", TableBody: "tbody", TableFooter: "tfoot", TableRow: "tr", TableCell: "td" });
  const bindings = new Map<string, string>();
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const path = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (clause?.name && path.startsWith("@mui/material/")) bindings.set(clause.name.text, path.slice(14));
    const named = clause?.namedBindings;
    if (path === "@mui/material" && named && ts.isNamedImports(named)) {
      for (const item of named.elements) bindings.set(item.name.text, (item.propertyName ?? item.name).text);
    }
  }
  const edits: { start: number; end: number; text: string }[] = [];
  function visit(node: ts.Node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const material = bindings.get(node.tagName.getText(tree));
      if (material && (material in defaults || material === "Typography")) {
        const props = node.attributes.properties.filter(ts.isJsxAttribute);
        const override = props.find(p => p.name.getText(tree) === "component");
        const host = override ? override.initializer && ts.isStringLiteral(override.initializer) && override.initializer.text : defaults[material];
        if (host && /^[a-z][a-z0-9]*$/.test(host)) {
          edits.push({ start: node.tagName.getStart(tree), end: node.tagName.end, text: host });
          for (const prop of props) {
            if (prop === override || (material === "Typography" && prop.name.getText(tree) === "variant")) {
              edits.push({ start: prop.pos, end: prop.end, text: "" });
            }
          }
          if (ts.isJsxElement(node.parent) && node.parent.openingElement === node) {
            const close = node.parent.closingElement.tagName;
            edits.push({ start: close.getStart(tree), end: close.end, text: host });
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    source = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
  }
  return source;
}
