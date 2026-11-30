import { readFileSync } from "node:fs";
import { getContrastRatio } from "@mui/material/styles";
import { expect, it } from "vitest";
import theme from "./theme";

it.each(["light", "dark"] as const)("keeps regular-size primary button text readable in %s mode", (mode) => {
  const scheme = theme.colorSchemes[mode];
  if (!scheme) throw new Error(`Missing ${mode} theme`);
  const primary = scheme.palette.primary;
  expect(getContrastRatio(primary.contrastText, primary.main)).toBeGreaterThanOrEqual(4.5);
  expect(getContrastRatio(primary.contrastText, primary.dark)).toBeGreaterThanOrEqual(4.5);
});

it("pairs the custom sign-in button hover with the same theme foreground", () => {
  const css = readFileSync(new URL("./login/login.module.css", import.meta.url), "utf8");
  const button = /^\.button\s*\{([^}]+)\}/m.exec(css)?.[1];
  const hover = /^\.button:hover:not\(:disabled\)\s*\{([^}]+)\}/m.exec(css)?.[1];
  expect(button).toContain("color: var(--mui-palette-primary-contrastText)");
  expect(button).toContain("background: var(--mui-palette-primary-main)");
  expect(hover).toContain("background: var(--mui-palette-primary-dark)");
});
