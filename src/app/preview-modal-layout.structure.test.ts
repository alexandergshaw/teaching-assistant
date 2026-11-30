import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("sizes centered previews from available viewport space even with short content", () => {
  const css = readFileSync(new URL("./page.module.css", import.meta.url), "utf8");
  const backdrop = /^\.previewBackdrop\s*\{([^}]+)\}/m.exec(css)?.[1];
  const panel = /^\.previewModal\s*\{([^}]+)\}/m.exec(css)?.[1];
  expect(backdrop).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  expect(backdrop).toMatch(/place-items:\s*center/);
  expect(panel).toMatch(/width:\s*min\(100%,\s*980px\)/);
});
