"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, Checkbox, FormControlLabel, Stack, Typography } from "@mui/material";
import { createLectureScreenCapture, type ScreenCaptureState } from "./lecture-screen-capture";
import { LectureDownloadButton } from "./LectureDownloads";
import type { LectureDownload } from "./lecture-downloads";
import { requestLectureFileDownload } from "./lecture-output-downloads";

type Props = {
  active: boolean;
  disabled?: boolean;
  onCapturingChange?: (capturing: boolean) => void;
  onPreviewChange: (stream: MediaStream | null) => void;
  onCaptured: (file: File, hasSystemAudio: boolean) => void;
  shareSystemAudio?: boolean;
  audioPreferenceReady?: boolean;
  onShareSystemAudioChange?: (checked: boolean) => void;
};

export default function LectureScreenCapture({ active, disabled, onCapturingChange, onPreviewChange, onCaptured, shareSystemAudio = false, audioPreferenceReady = true, onShareSystemAudioChange }: Props) {
  const [state, setState] = useState<ScreenCaptureState>({ phase: "idle" });
  const [lastRecording, setLastRecording] = useState<LectureDownload>();
  const [downloadError, setDownloadError] = useState(false);
  const callbacks = useRef({ onCapturingChange, onPreviewChange, onCaptured });
  const capture = useRef<ReturnType<typeof createLectureScreenCapture> | null>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const lastPhase = useRef(state.phase);
  useLayoutEffect(() => { callbacks.current = { onCapturingChange, onPreviewChange, onCaptured }; }, [onCapturingChange, onPreviewChange, onCaptured]);
  useLayoutEffect(() => () => capture.current?.cancel(), []);
  useLayoutEffect(() => {
    if (!active) capture.current?.leaveView();
  }, [active]);
  useLayoutEffect(() => {
    if (active && state.phase !== lastPhase.current) {
      const target = state.phase === "recording" ? stopButton
        : state.phase === "idle" ? startButton : cancelButton;
      target.current?.focus();
    }
    lastPhase.current = state.phase;
  }, [active, state.phase]);

  function startCapture() {
    capture.current ??= createLectureScreenCapture({
      onState: (next) => {
        setState(next);
        callbacks.current.onPreviewChange("stream" in next ? next.stream : null);
      },
      onCapturingChange: (capturing) => callbacks.current.onCapturingChange?.(capturing),
      onCaptured: (file, hasSystemAudio) => {
        const original: LectureDownload = { id: "latest-capture", kind: "original", label: "Original recording", fileName: file.name, blob: file };
        setLastRecording(original);
        try {
          requestLectureFileDownload(original);
          setDownloadError(false);
        } catch {
          setDownloadError(true);
        }
        callbacks.current.onCaptured(file, hasSystemAudio);
      },
    });
    void capture.current.start(shareSystemAudio);
  }

  const capturing = state.phase !== "idle";
  return (
    <Stack spacing={1}>
      <Stack direction="row" spacing={1} sx={{ gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 10rem), 1fr))", alignItems: "center" }}>
        {capturing ? (
          <>
            <Button ref={stopButton} variant="contained" disabled={state.phase !== "recording"} onClick={() => capture.current?.stop()}>
              Stop &amp; download
            </Button>
            <Button ref={cancelButton} onClick={() => capture.current?.cancel()}>Cancel recording</Button>
          </>
        ) : (
          <>
            <Button ref={startButton} variant="contained" disabled={!active || disabled} onClick={startCapture}>
              Record screen
            </Button>
            <FormControlLabel
              label="Include shared screen audio"
              control={<Checkbox checked={shareSystemAudio} disabled={!active || disabled || !audioPreferenceReady}
                onChange={(_, checked) => onShareSystemAudioChange?.(checked)} />}
            />
          </>
        )}
      </Stack>
      {capturing && <Typography variant="body2" role="status">
        {state.phase === "opening" ? "Choose a screen, window, or tab to share."
          : state.phase === "starting" ? "Starting the recorder. Stop & download will be available when video is ready."
          : state.phase === "recording" ? "Recording your shared screen." : "Finishing the recording."}
      </Typography>}
      {state.notice && <Alert severity="info">{state.notice}</Alert>}
      {state.error && <Alert severity="warning">{state.error}</Alert>}
      {!capturing && lastRecording && <Stack spacing={0.5} sx={{ justifyItems: "start" }}>
        <Typography variant="body2" role="status">{downloadError ? "Download the recording using the link below." : "Original video download requested."}</Typography>
        <LectureDownloadButton file={lastRecording} label="Download last screen recording" disabled={false} />
      </Stack>}
    </Stack>
  );
}
