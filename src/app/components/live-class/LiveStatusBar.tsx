"use client";

// The persistent, unmistakable recording indicator (U3). The user explicitly
// decided this feature ships with a PERSISTENT VISIBLE indicator while active
// and NO consent-acknowledgement gate - it must stay obvious, without
// scrolling, for as long as the room is being transcribed.

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { Button } from "@mui/material";
import styles from "../../page.module.css";
import type { TranscriptionPath } from "./types";

function formatElapsed(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

const PATH_LABELS: Record<TranscriptionPath, string> = {
  "web-speech": "Web Speech (live)",
  segmented: "Audio-segment fallback (~15s clips)",
  none: "Not transcribing",
};

interface LiveStatusBarProps {
  courseName: string;
  moduleName: string;
  elapsedSeconds: number;
  activePath: TranscriptionPath;
  pendingAnswerCount: number;
  ending: boolean;
  onStop: () => void;
  recentWarning: string | null;
}

export default function LiveStatusBar({
  courseName,
  moduleName,
  elapsedSeconds,
  activePath,
  pendingAnswerCount,
  ending,
  onStop,
  recentWarning,
}: LiveStatusBarProps) {
  return (
    <Box
      className={styles.adaptPanel}
      style={{
        border: "1px solid var(--danger-border)",
        background: "var(--danger-surface)",
      }}
    >
      <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", alignItems: "center", gap: "var(--space-4)", alignContent: "start" }}>
        <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-2)" }}>
          <Box component="span" aria-hidden className={styles.liveRecordingDot} />
          {/* Reported exception to the weight rule (700 only for h1/h2 and
              the tracked-uppercase label idiom): this is the persistent,
              unmistakable recording indicator (U3) - the file's own header
              comment records that the user explicitly required it stay
              obvious without scrolling, with no consent gate softening it.
              It is tracked-uppercase but is a live status alarm, not a panel
              title/table header/section label, so AM5's micro-label spec
              (2xs / text-secondary) does not fit either - shrinking and
              muting it to that idiom would directly undercut the one
              requirement this control exists to satisfy. Kept at weight 700
              rather than silently weakened. */}
          <Box component="span" style={{ fontWeight: 700, color: "var(--text-primary)", letterSpacing: "0.02em" }}>
            RECORDING &amp; TRANSCRIBING LIVE
          </Box>
        </Box>
        {/* Elapsed-time readout in tabular figures so the digits do not
            jitter; fontWeight 600 (not 700 - reserved for h1/h2 and the
            label idiom, and this is neither). */}
        <Box component="span"
          className={styles.ghMetaMono}
          style={{ fontSize: "var(--font-size-2xl)", fontWeight: 600, color: "var(--text-primary)", fontVariantNumeric: "tabular-nums" }}
        >
          {formatElapsed(elapsedSeconds)}
        </Box>
        <Box component="span" className={styles.ghMeta}>
          {courseName}
          {moduleName ? ` - ${moduleName}` : ""}
        </Box>
        <Box component="span" className={styles.ghMeta}>{PATH_LABELS[activePath]}</Box>
        {pendingAnswerCount > 0 && <Box component="span" className={styles.ghMeta}>Answering {pendingAnswerCount} question{pendingAnswerCount === 1 ? "" : "s"}…</Box>}
      </Box>

      {recentWarning && (
        <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0, color: "var(--warning-ink)" }}>
          {recentWarning}
        </Typography>
      )}

      <Box className={styles.ghActions}>
        <Button variant="contained" color="error" onClick={onStop} disabled={ending}>
          {ending ? "Ending session…" : "End class"}
        </Button>
      </Box>
    </Box>
  );
}
