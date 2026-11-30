import { expect, it } from "vitest";
import { materialHostSource } from "./material-host-source";

it("preserves nesting, handlers and ARIA attributes when resolving imported Material hosts", () => {
  const source = [
    'import Layout from "@mui/material/Box";',
    'import { Typography as Text } from "@mui/material";',
    'const view = <Layout component="section" role="group"><Text component="p" variant="inherit" id="hint">Help</Text><Layout onClick={open} /></Layout>;',
  ].join("\n");
  expect(materialHostSource(source)).toContain('<section role="group"><p id="hint">Help</p><div onClick={open} /></section>');
});

it("leaves custom components, dynamic host choices and embedded HTML strings intact", () => {
  const source = [
    'import Box from "./Box";',
    'import Layout from "@mui/material/Box";',
    'const sample = "<Layout />";',
    'const demo = <Box><Layout component={enabled ? "section" : "main"} /></Box>;',
  ].join("\n");
  expect(materialHostSource(source)).toBe(source);
});
