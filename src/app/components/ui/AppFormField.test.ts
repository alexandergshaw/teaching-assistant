import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ThemeProvider } from "@mui/material";
import { describe, expect, it } from "vitest";
import theme from "@/app/theme";
import { AppCheckbox, AppInput, AppSelect, AppTextarea } from "./AppFormField";

describe("app Material form fields", () => {
  it("puts the label binding, validation attributes, initial value, and class on one native input", () => {
    const html = renderToStaticMarkup(createElement(AppInput, {
      type: "email", id: "email", name: "address", className: "email-field", autoComplete: "email",
      required: true, maxLength: 140, defaultValue: "student@example.test", "aria-describedby": "email-help",
    }));
    expect(html).toMatch(/^<input\b[^>]*\/>$/);
    for (const attribute of ['id="email"', 'name="address"', 'type="email"', 'autoComplete="email"', 'required=""',
      'maxLength="140"', 'value="student@example.test"', 'aria-describedby="email-help"', 'email-field']) {
      expect(html).toContain(attribute);
    }
  });

  it("preserves textareas and the SSR escape for a leading newline", () => {
    const html = renderToStaticMarkup(createElement(AppTextarea, {
      name: "notes", rows: 3, defaultValue: "\nfirst line\nsecond line", readOnly: true,
    }));
    expect(html).toMatch(/^<textarea\b[^>]*>\n\nfirst line\nsecond line<\/textarea>$/);
    expect(html).toContain('rows="3"');
    expect(html).toContain('readOnly=""');
    expect(html).not.toContain('type="text"');
  });

  it("retains native select children and a controlled option value", () => {
    const html = renderToStaticMarkup(createElement(AppSelect, {
      id: "student", name: "studentId", value: "02", onChange: () => {},
    }, createElement("option", { value: "01" }, "First Student"),
    createElement("option", { value: "02" }, "Second Student")));
    expect(html).toMatch(/^<select\b[^>]*><option value="01">First Student<\/option><option value="02" selected="">Second Student<\/option><\/select>$/);
    expect(html).toContain('name="studentId"');
    expect(html).not.toContain('value="Second Student"');
  });

  it("the Material picker keeps a native file input and styles its own selector button", () => {
    const html = renderToStaticMarkup(createElement(AppInput, {
      type: "file", id: "attachment", name: "attachments", accept: ".pdf,.txt", multiple: true, required: true,
      "aria-label": "Attach files",
    }));
    expect(html).toContain("::file-selector-button");
    const markup = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, "");
    expect(markup).toMatch(/^<input\b[^>]*\/>$/);
    for (const attribute of ['type="file"', 'id="attachment"', 'name="attachments"', 'accept=".pdf,.txt"',
      'multiple=""', 'required=""', 'aria-label="Attach files"']) expect(markup).toContain(attribute);
    expect(markup).not.toContain("value=");
  });

  it("keeps the browser color chooser and its labeled field value", () => {
    const html = renderToStaticMarkup(createElement(AppInput, {
      type: "color", name: "accent", defaultValue: "#235782", "aria-label": "Accent color",
    }));
    expect(html).toMatch(/^<input\b[^>]*\/>$/);
    for (const attribute of ['type="color"', 'name="accent"', 'value="#235782"', 'aria-label="Accent color"']) {
      expect(html).toContain(attribute);
    }
  });

  it("uses the current scheme's file-selector colors, including when disabled", () => {
    const html = renderToStaticMarkup(createElement(ThemeProvider, { theme },
      createElement(AppInput, { type: "file", disabled: true })));
    expect(html).toMatch(/::file-selector-button\{[^}]*background-color:var\(--mui-palette-background-paper\)[^}]*color:var\(--mui-palette-text-primary\)/);
    expect(html).toContain("::file-selector-button:hover{background-color:var(--mui-palette-action-hover)");
    expect(html).toContain("::file-selector-button{color:var(--mui-palette-text-disabled)");
  });

  it("puts the name, checked state, and ARIA label on the actual checkbox", () => {
    const html = renderToStaticMarkup(createElement(AppCheckbox, {
      type: "checkbox", id: "confirm", name: "confirm", checked: true, disabled: true,
      "aria-label": "Confirm selection",
    }));
    const input = html.match(/<input\b[^>]*>/)?.[0];
    expect(input).toBeDefined();
    for (const attribute of ['type="checkbox"', 'id="confirm"', 'name="confirm"', 'checked=""',
      'disabled=""', 'aria-label="Confirm selection"']) {
      expect(input).toContain(attribute);
    }
  });
});
