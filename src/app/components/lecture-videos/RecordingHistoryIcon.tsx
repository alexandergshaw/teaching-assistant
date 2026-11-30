import SvgIcon from "@mui/material/SvgIcon";
import type { RecordingHistoryKind } from "./recording-history-store";

const paths: Record<RecordingHistoryKind, string> = {
  captions: "M3 5h18v14H3z M10 10H7v4h3 M17 10h-3v4h3",
  narration: "M5 10v4 M9 6v12 M13 3v18 M17 7v10 M21 10v4",
  announcement: "M3 10h5l11-5v14L8 14H3z M8 14l2 6h4l-3-5",
  slides: "M3 4h18v14H3z M12 18v4 M7 22h10 M7 9h10 M7 13h7",
};

export default function RecordingHistoryIcon({ kind }: { kind: RecordingHistoryKind | "expand" | "collapse" }) {
  const disclosure = kind === "expand" || kind === "collapse";
  return <SvgIcon aria-hidden="true" viewBox="0 0 24 24" sx={{ fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinejoin: "round", strokeLinecap: "round" }}>
    <path d={disclosure ? kind === "expand" ? "M7 10l5 5 5-5" : "M7 14l5-5 5 5" : paths[kind]} />
  </SvgIcon>;
}
