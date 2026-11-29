"use client";

import { useMemo, type Ref } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { lectureCaptionBlob, lectureCaptionMode } from "./lecture-captions";
import { lectureSectionScrollMargin, useBlobUrl } from "./lectureControls";
import { lectureDownloads } from "./lecture-downloads";
import { LectureDownloadButton } from "./LectureDownloads";
import { partName, type LecturePart } from "./lectureProject";

export default function LectureRecordingPlayer({ part, index, player, disabled }: {
  part: LecturePart;
  index: number;
  player: Ref<HTMLVideoElement>;
  disabled: boolean;
}) {
  const sourceUrl = useBlobUrl(part.source);
  const captions = useMemo(() => {
    if (lectureCaptionMode(part) !== "custom" || part.captionMedia === "narrated"
      || (!part.captionMedia && part.captionedNarrated && !part.captionedOriginal)) return undefined;
    return lectureCaptionBlob(part);
  }, [part]);
  const captionUrl = useBlobUrl(captions);
  const original = lectureDownloads(part, index).find((entry) => entry.kind === "original");
  return (
    <Stack spacing={1} sx={{ minWidth: 0 }}>
      <Box component="video" ref={player} src={sourceUrl} controls playsInline preload="metadata"
        aria-label={`Source recording for ${partName(part, index)}`}
        sx={{ width: "100%", maxHeight: 280, bgcolor: "common.black", borderRadius: 1, scrollMarginTop: lectureSectionScrollMargin }}>
        {captionUrl && <track kind="captions" label="Captions" srcLang="en" src={captionUrl} />}
      </Box>
      <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap", gap: 1, alignItems: "center", justifyContent: "space-between" }}>
        <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>{part.source.name} · {part.duration.toFixed(1)} s</Typography>
        {original && <LectureDownloadButton file={original} label="Download original recording" disabled={disabled} />}
      </Stack>
    </Stack>
  );
}
