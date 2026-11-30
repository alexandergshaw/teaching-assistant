import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AppDisclosure from "./AppDisclosure";

describe("MUI disclosure server markup", () => {
  it("starts collapsed with a keyboard-operable button and keeps form content mounted", () => {
    const html = renderToStaticMarkup(createElement(AppDisclosure, {
      summary: "Recording options",
    }, createElement("input", { name: "topic", defaultValue: "Saved draft" })));
    expect(html).toMatch(/<button[^>]*aria-expanded="false"/);
    expect(html).toContain("Recording options");
    const summaryId = html.match(/<button[^>]*id="([^"]+)"/)?.[1];
    const contentId = html.match(/<button[^>]*aria-controls="([^"]+)"/)?.[1];
    expect(summaryId).toBeDefined();
    expect(contentId).toBeDefined();
    expect(html).toContain(`aria-labelledby="${summaryId}"`);
    expect(html).toContain(`id="${contentId}"`);
    expect(html).toMatch(/<input[^>]*name="topic"[^>]*value="Saved draft"/);
  });

  it("supports an explicitly open initial state during server rendering", () => {
    const html = renderToStaticMarkup(createElement(AppDisclosure, {
      summary: "Repository evidence", defaultExpanded: true,
    }, "Staged evidence"));
    expect(html).toMatch(/<button[^>]*aria-expanded="true"/);
    expect(html).toContain("Staged evidence");
  });
});
