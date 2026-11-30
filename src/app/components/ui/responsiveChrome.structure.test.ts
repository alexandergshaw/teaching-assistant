import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

const read = (file: string) => readFileSync(resolve(process.cwd(), "src/app", file), "utf8");
const topbar = read("components/TopBar.tsx");
const chrome = read("components/TopBar.module.css");
const page = read("page.module.css");
const directory = read("components/institution-directory/InstitutionDirectory.module.css");

// Execute the real observer effect with a resizing element and CSS declaration.
function mountHeightEffect(previous = "") {
  const source = ts.createSourceFile("TopBar.tsx", topbar, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let effect = "";
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === "useEffect" && node.getText(source).includes("observer.observe(header)")) {
      effect = node.arguments[0].getText(source);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  expect(effect).not.toBe("");
  let height = 150;
  let value = previous;
  let resize = () => {};
  const style = { getPropertyValue: () => value, setProperty: vi.fn((_key: string, next: string) => { value = next; }), removeProperty: vi.fn(() => { value = ""; }) };
  const disconnect = vi.fn();
  class Observer {
    constructor(callback: () => void) { resize = callback; }
    observe = vi.fn();
    disconnect = disconnect;
  }
  const cleanup = new Function("headerRef", "document", "ResizeObserver", "return (" + effect + ")()")(
    { current: { getBoundingClientRect: () => ({ height }) } }, { documentElement: { style } }, Observer,
  );
  return { style, cleanup, disconnect, value: () => value, resize: (next: number) => { height = next; resize(); } };
}

describe("responsive application chrome", () => {
  it("publishes wrapped height, shrinks again, and avoids redundant writes", () => {
    const mounted = mountHeightEffect();
    expect(mounted.value()).toBe("150px");
    mounted.resize(58);
    expect(mounted.value()).toBe("58px");
    mounted.resize(58);
    expect(mounted.style.setProperty).toHaveBeenCalledTimes(2);
    mounted.cleanup();
    expect(mounted.value()).toBe("");
    expect(mounted.disconnect).toHaveBeenCalledOnce();
  });
  it("restores any preexisting inline offset on unmount", () => {
    const mounted = mountHeightEffect("64px");
    mounted.cleanup();
    expect(mounted.value()).toBe("64px");
  });
  it("keeps its own minimum independent of the measured sticky offset", () => {
    expect(chrome.match(/\.bar\s*\{([^}]+)/)?.[1]).toContain("min-height: 58px");
    expect(chrome.match(/\.bar\s*\{([^}]+)/)?.[1]).not.toContain("min-height: var(--topbar-height");
    expect(chrome).toContain("grid-template-columns: auto minmax(0, 1fr)");
    expect(chrome).toMatch(/@media \(max-width: 900px\)/);
    expect(chrome).toContain("grid-column: 1 / -1");
  });
  it("gives institution chips definite width and planning labels wrapping tracks", () => {
    const group = page.match(/\.lessonInnerTabs\s*\{([^}]+)/)?.[1] ?? "";
    expect(group).toContain("width: 100%");
    expect(group).not.toContain("fit-content");
    expect(group).toContain("min(100%, 5rem)");
    const toggle = page.match(/\.scheduleModeToggle\s*\{([^}]+)/)?.[1] ?? "";
    expect(toggle).toContain("repeat(auto-fit, minmax(min(100%, 9rem), 1fr))");
    expect(page.match(/\.scheduleModeBtn\s*\{([^}]+)/)?.[1]).toContain("white-space: normal");
  });
  it("lets the Institutions introduction fill space and stacks its action on phones", () => {
    expect(read("components/institution-directory/InstitutionDirectoryTab.tsx")).toContain('component="header" className={styles.header}');
    expect(directory).toContain("grid-template-columns: minmax(0, 1fr) auto");
    expect(directory).toMatch(/@media \(max-width: 600px\)[\s\S]*grid-template-columns: minmax\(0, 1fr\)/);
  });
});
