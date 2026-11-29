import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("loads one border-box default for the document and its generated content", () => {
  const layout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

  expect(layout).toMatch(/^import "\.\/globals\.css";$/m);
  const reset = /^([*,\s:a-z-]+)\{\s*box-sizing:\s*border-box;\s*\}/m.exec(css);
  expect(reset?.[1].split(",").map((selector) => selector.trim()).sort()).toEqual(["*", "*::after", "*::before"]);
  expect(css).toMatch(/^\*\s*\{\s*padding:\s*0;\s*margin:\s*0;/m);
});
