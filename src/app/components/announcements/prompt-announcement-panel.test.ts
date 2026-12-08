import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { parse } from "node-html-parser";
import { describe, expect, it, vi } from "vitest";
import { PromptAnnouncementComposer } from "./PromptAnnouncementPanel";

describe("announcement from a prompt front door", () => {
  it("renders an independent prompt and optional example upload without Canvas or required course selection", () => {
    const generate = vi.fn();
    const root = parse(renderToStaticMarkup(createElement(PromptAnnouncementComposer, { signedIn: true, generate })));
    root.querySelectorAll("style").forEach(style => style.remove());
    expect(root.querySelector('section[aria-label="Announcement from a prompt"]')).not.toBeNull();
    expect(root.querySelector('input[type="file"]')?.getAttribute("accept")).toContain(".md");
    expect(root.querySelector('input[type="file"]')?.getAttribute("accept")).toContain(".txt");
    expect(root.querySelectorAll("label").map(label => label.textContent)).toContain("Course or audience label (optional)");
    expect(root.querySelectorAll("button").find(button => button.textContent === "Generate announcement")?.hasAttribute("disabled")).toBe(true);
    expect(root.querySelectorAll("select")).toHaveLength(0); expect(generate).not.toHaveBeenCalled();
    expect(root.textContent).toContain("No Canvas connection or course selection is required");
  });
  it("renders the same editable front door signed out with a clear generation requirement", () => {
    const root = parse(renderToStaticMarkup(createElement(PromptAnnouncementComposer, { signedIn: false })));
    expect(root.textContent).toContain("Sign in to generate an announcement");
    expect(root.querySelector("textarea")).not.toBeNull(); expect(root.querySelector('input[type="file"]')).not.toBeNull();
  });
  it("mounts the prompt branch without the posting composer and contains no posting capability", () => {
    const page = readFileSync(new URL("../../page.tsx", import.meta.url), "utf8");
    const panel = readFileSync(new URL("./PromptAnnouncementPanel.tsx", import.meta.url), "utf8");
    expect(page).toContain('announcementsView === "prompt" && <PromptAnnouncementPanel />');
    expect(panel).toContain("draftPromptAnnouncementAction"); expect(panel).toContain("navigator.clipboard.writeText");
    expect(panel).not.toMatch(/postAnnouncement|createAnnouncement|CanvasTab|InstitutionSwitcher/);
    expect(panel).toContain('surface: "messaging"');
  });
});
