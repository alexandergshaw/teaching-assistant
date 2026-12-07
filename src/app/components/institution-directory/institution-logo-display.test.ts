import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import InstitutionLogo from "./InstitutionLogo";
import InstitutionLogoControls from "./InstitutionLogoControls";
import type { InstitutionDirectoryRecord } from "@/lib/institution-directory";
import { prepareInstitutionLogo } from "@/lib/institution-logo-image";

const record: InstitutionDirectoryRecord = {
  profile: { acronym: "TEST", fullName: "Test Institution", emailClient: "", emailClientOtherName: "", lmsOtherName: "", facultyPortalUrl: "", websiteUrl: "", department: "" },
  commonValues: { email: "", outlookUrl: "", lmsUrl: "", lmsType: "" }, values: {},
  createdAt: "2026-12-06T00:00:00.000Z", logoRevision: 0, logoSrc: null,
};
describe("institution logo markup", () => {
  it("uses a decorative contained raster next to separately readable institution text", async () => {
    const png = await sharp({ create: { width: 24, height: 24, channels: 4, background: "blue" } }).png().toBuffer();
    const src = await prepareInstitutionLogo(png, "image/png");
    const root = parse(renderToStaticMarkup(createElement(InstitutionLogo, { src, label: "Test Institution" })));
    const img = root.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(src); expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("aria-hidden")).toBe("true"); expect(img.getAttribute("width")).toBe("28");
    expect(root.querySelectorAll("a")).toHaveLength(0);
  });
  it("leaves the existing institution text as fallback for missing or unsafe sources", () => {
    for (const src of [undefined, null, "https://external.example/logo.png", "data:image/svg+xml,<svg/>"]) {
      expect(parse(renderToStaticMarkup(createElement(InstitutionLogo, { src, label: "Test Institution" }))).querySelectorAll("img")).toHaveLength(0);
    }
  });
  it("renders a named keyboard button with an icon and a constrained file picker", () => {
    const root = parse(renderToStaticMarkup(createElement(InstitutionLogoControls, { account: "owner-a", record, disabled: false, onChanged: async () => {} })));
    const button = root.querySelector('button[aria-label="Upload logo for Test Institution"]')!;
    expect(button).not.toBeNull(); expect(button.querySelector("svg")).not.toBeNull();
    expect(root.querySelector('input[type="file"]')?.getAttribute("accept")).toBe("image/png,image/jpeg,image/webp");
    expect(root.textContent).toContain("Transparent logos are supported");
  });
});
