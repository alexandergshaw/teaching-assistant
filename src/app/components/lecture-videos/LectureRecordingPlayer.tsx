"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { ensureFiniteDuration } from "@/lib/caption-burn";
import { lectureCaptionBlob, lectureCaptionMode } from "./lecture-captions";
import { lectureSectionScrollMargin, useBlobUrl } from "./lectureControls";
import { lectureDownloads } from "./lecture-downloads";
import { LectureDownloadButton } from "./LectureDownloads";
import { partName, type LecturePart } from "./lectureProject";

const recordingVideoStyle = { width: "100%", maxHeight: 280, bgcolor: "common.black", borderRadius: 1, scrollMarginTop: lectureSectionScrollMargin };

export function attachLectureScreenPreview(video: Pick<HTMLVideoElement, "srcObject" | "muted" | "play">, stream: MediaStream) {
  video.muted = true;
  video.srcObject = stream;
  void video.play().catch(() => {});
  return () => {
    if (video.srcObject === stream) video.srcObject = null;
  };
}

export function LectureScreenPreview({ stream }: { stream: MediaStream }) {
  const player = useRef<HTMLVideoElement>(null);
  useLayoutEffect(() => {
    if (player.current) return attachLectureScreenPreview(player.current, stream);
  }, [stream]);
  return <Box component="video" ref={player} autoPlay muted playsInline aria-label="Live preview of your shared screen"
    sx={{ ...recordingVideoStyle, display: "block", aspectRatio: "16 / 9", objectFit: "contain" }} />;
}

export default function LectureRecordingPlayer({ part, index, player, disabled }: {
  part: LecturePart;
  index: number;
  player: RefObject<HTMLVideoElement | null>;
  disabled: boolean;
}) {
  const sourceUrl = useBlobUrl(part.source);
  const [readySource, setReadySource] = useState<string>();
  useEffect(() => {
    const video = player.current;
    if (!sourceUrl || !video) return;
    const controller = new AbortController();
    const finish = () => {
      if (!controller.signal.aborted) setReadySource(sourceUrl);
    };
    const readDuration = () => {
      // Let the probe rewind before exposing a play or seek control.
      void ensureFiniteDuration(video, controller.signal).then(finish, finish);
    };
    if (video.readyState >= 1) readDuration();
    else video.addEventListener("loadedmetadata", readDuration, { once: true });
    return () => {
      controller.abort();
      video.removeEventListener("loadedmetadata", readDuration);
    };
  }, [player, sourceUrl]);
  const ready = Boolean(sourceUrl && readySource === sourceUrl);
  const captions = useMemo(() => {
    if (lectureCaptionMode(part) !== "custom" || part.captionMedia === "narrated"
      || (!part.captionMedia && part.captionedNarrated && !part.captionedOriginal)) return undefined;
    return lectureCaptionBlob(part);
  }, [part]);
  const captionUrl = useBlobUrl(captions);
  const original = lectureDownloads(part, index).find((entry) => entry.kind === "original");
  return (
    <Stack spacing={1} sx={{ minWidth: 0 }}>
      <Box component="video" ref={player} src={sourceUrl} controls={ready} playsInline preload="metadata" aria-busy={!ready}
        aria-label={`Source recording for ${partName(part, index)}`}
        sx={recordingVideoStyle}>
        {captionUrl && <track kind="captions" label="Captions" srcLang="en" src={captionUrl} />}
      </Box>
      <Stack direction="row" sx={{ gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 10rem), 1fr))", gap: 1, alignItems: "center", justifyContent: "space-between" }}>
        <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>{part.source.name} · {part.duration.toFixed(1)} s</Typography>
        {original && <LectureDownloadButton file={original} label="Download original recording" disabled={disabled} />}
      </Stack>
    </Stack>
  );
}
