import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import Typeahead from "./Typeahead";

it("puts the supplied label target and description on the native combobox", () => {
  const markup = renderToStaticMarkup(createElement(Typeahead, {
    id: "course-selection", label: "Course", required: true,
    "aria-describedby": "course-help", options: [], value: "", onChange: () => {},
  }));
  const input = /<input\b[^>]*>/.exec(markup)?.[0];
  expect(input).toContain('role="combobox"');
  expect(input).toContain('id="course-selection"');
  expect(input).toContain('aria-describedby="course-help"');
  expect(markup).toMatch(/<label\b[^>]*\bfor="course-selection"/);
});
