import SvgIcon from "@mui/material/SvgIcon";

// Match the recording library's MUI SvgIcon convention without another icon package.
const paths = {
  expand: "M7 10l5 5 5-5", collapse: "M7 14l5-5 5 5",
  open: "M14 3h7v7 M21 3l-11 11 M10 3H3v18h18v-7",
  edit: "M4 16l-1 5 5-1L20 8l-4-4Z M13 7l4 4",
  save: "M4 3h13l4 4v14H3V3Z M7 3v6h10V3 M7 21v-8h10v8",
  clear: "M5 5l14 14 M19 5L5 19",
  review: "M5 3h14v18H5Z M8 7h8 M8 11h8 M8 15h5",
  play: "M7 4l14 8-14 8Z", pause: "M7 4v16 M17 4v16",
  stop: "M5 5h14v14H5Z", remove: "M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7",
  download: "M12 3v12 M7 10l5 5 5-5 M4 17v4h16v-4",
  institution: "M3 9l9-6 9 6Z M5 10v10 M10 10v10 M14 10v10 M19 10v10 M3 21h18",
  add: "M12 4v16 M4 12h16", refresh: "M20 8a8 8 0 1 0 0 8 M20 3v5h-5",
  consent: "M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z M8 12l3 3 5-6",
  focus: "M8 3H3v5 M16 3h5v5 M21 16v5h-5 M8 21H3v-5 M8 8h8v8H8Z",
  workflow: "M3 3h7v6H3Z M14 15h7v6h-7Z M6 9v9h8",
  select: "M3 3h18v18H3Z M7 12l4 4 6-8",
  watch: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  disconnect: "M9 3v5 M15 3v5 M5 8h14 M7 8v5l5 4 5-4V8 M12 17v4 M3 3l18 18",
} as const;

export default function WorkflowActionIcon({ kind }: { kind: keyof typeof paths }) {
  return <SvgIcon aria-hidden="true" focusable="false" viewBox="0 0 24 24"
    sx={{ width: 16, height: 16, flexShrink: 0, fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinejoin: "round", strokeLinecap: "round" }}>
    <path d={paths[kind]} />
  </SvgIcon>;
}
