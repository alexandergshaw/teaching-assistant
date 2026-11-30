import Button from "@mui/material/Button";
import { ThemeProvider } from "@mui/material/styles";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import RouteLoading from "@/app/loading";
import appTheme from "@/app/theme";
import { LoadingProgress, LoadingSpinner, LoadingStatus, LoadingTextPlaceholder } from "./AppLoading";

describe("shared loading states", () => {
  it("renders an inline polite status with visible content and one decorative indicator", () => {
    const html = renderToStaticMarkup(jsx(LoadingStatus, {
      component: "span",
      children: "Loading grade evidence…",
    }));
    expect(html).toMatch(/<span[^>]*role="status"[^>]*aria-atomic="true"/);
    expect(html).toMatch(/role="progressbar"[^>]*aria-hidden="true"/);
    expect(html).toContain("Loading grade evidence…");
    expect(html).not.toContain("aria-busy");
    expect(html).not.toContain("aria-valuenow");
  });

  it("renders the route loading boundary from the server", () => {
    const html = renderToStaticMarkup(createElement(RouteLoading));
    expect(html).toContain('role="status"');
    expect(html).toContain("Loading Teaching Assistant…");
    expect(html).not.toContain("aria-valuenow");
  });

  it("keeps a decorative button indicator out of the accessibility tree", () => {
    const html = renderToStaticMarkup(createElement("button", { disabled: true },
      createElement(LoadingSpinner, { size: 16 }), "Refreshing…"));
    expect(html).toContain('disabled=""');
    expect(html).toMatch(/role="progressbar"[^>]*aria-hidden="true"/);
    expect(html).toContain("Refreshing…");
  });

  it("keeps MUI buttons named and disables their spinner motion on request", () => {
    const html = renderToStaticMarkup(createElement(ThemeProvider, {
      theme: appTheme,
    }, createElement(Button, { loading: true, loadingPosition: "start" }, "Saving changes…")));
    const buttonId = html.match(/<button[^>]+id="([^"]+)"/)?.[1];
    expect(buttonId).toBeDefined();
    expect(html).toContain('disabled=""');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain(`aria-labelledby="${buttonId}"`);
    expect(html).toContain("Saving changes…");
    expect(html).toMatch(/@media \(prefers-reduced-motion: reduce\)\{[^{}]*\.MuiCircularProgress-root\{(?:-webkit-animation:none;)?animation:none/);
  });

  it("keeps the decorative placeholder out of the accessibility tree", () => {
    const html = renderToStaticMarkup(createElement(LoadingTextPlaceholder));
    expect(html).toContain('aria-hidden="true"');
    expect(html.match(/<span[^>]+class="[^"]*MuiSkeleton-root/g)).toHaveLength(3);
    expect(html).not.toContain('role="status"');
  });
  it("uses meaningful totals and exposes measured zero", () => {
    const html = renderToStaticMarkup(createElement(LoadingProgress, {
      "aria-label": "Grading assignments",
      "aria-valuetext": "0 of 7 graded",
      value: 0,
      max: 7,
    }));
    expect(html).toContain('aria-label="Grading assignments"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('aria-valuenow="0"');
    expect(html).toContain('aria-valuemax="7"');
    expect(html).toContain('aria-valuetext="0 of 7 graded"');
  });

  it("renders half of the track when 3 of 6 items are measured", () => {
    const html = renderToStaticMarkup(createElement(LoadingProgress, {
      "aria-label": "Grading assignments",
      "aria-valuetext": "3 of 6 graded",
      value: 3,
      max: 6,
    }));
    expect(html).toContain('aria-valuenow="3"');
    expect(html).toContain('aria-valuemax="6"');
    expect(html).toContain('aria-valuetext="3 of 6 graded"');
    expect(html).toContain("transform:translateX(-50%)");
  });
  it.each([[undefined, undefined], [null, undefined], [Number.NaN, 100], [1, 0]])(
    "exposes no invented measurement for value %s (total %s)",
    (value, max) => {
      const html = renderToStaticMarkup(createElement(LoadingProgress, {
        "aria-labelledby": "archive-label",
        "aria-valuetext": "0 of 0 bytes",
        value,
        max,
      }));
      expect(html).toContain('aria-labelledby="archive-label"');
      expect(html).toContain('role="progressbar"');
      expect(html).not.toMatch(/aria-value(?:min|max|now|text)/);
    },
  );
});

it("routes authored JSX loading primitives through the shared components", () => {
  const root = join(process.cwd(), "src/app");
  const offenders = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".tsx") && entry.name !== "AppLoading.tsx")
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => /<(?:CircularProgress|LinearProgress|Skeleton)\b|--animation-spin|ta-spin/.test(readFileSync(file, "utf8")));
  expect(offenders).toEqual([]);
}, 20_000);
