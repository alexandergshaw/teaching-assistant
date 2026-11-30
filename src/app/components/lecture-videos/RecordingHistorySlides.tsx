"use client";

import { useEffect, useState } from "react";
import { Alert, Box, Button, Typography } from "@mui/material";
import { LoadingStatus } from "../ui/AppLoading";
import type { ArchiveSlide, openArchiveSlides } from "./recording-history-slides";

type Archive = Awaited<ReturnType<typeof openArchiveSlides>>;

function SlideCanvas({ slide, width, height, urls }: { slide: ArchiveSlide; width: number; height: number; urls: Map<Blob, string> }) {
  const scale = 1000 / width;
  return <svg aria-label={slide.title} role="img" viewBox={`0 0 1000 ${height * scale}`}
    style={{ display: "block", width: "100%", background: slide.background }}>
    {slide.shapes.map((shape, index) => {
      const x = shape.x * scale, y = shape.y * scale, w = shape.w * scale, h = shape.h * scale;
      if (shape.image) return <image key={index} x={x} y={y} width={w} height={h} href={urls.get(shape.image)}><title>{shape.alt}</title></image>;
      return <g key={index}>
        {shape.geometry === "rightArrow"
          ? <polygon points={`${x},${y+h*.25} ${x+w*.65},${y+h*.25} ${x+w*.65},${y} ${x+w},${y+h*.5} ${x+w*.65},${y+h} ${x+w*.65},${y+h*.75} ${x},${y+h*.75}`} fill={shape.fill} stroke={shape.stroke} />
          : <rect x={x} y={y} width={w} height={h} rx={shape.geometry === "roundRect" ? 5 : 0} fill={shape.fill} stroke={shape.stroke} />}
        {shape.text.length > 0 && <foreignObject x={x} y={y} width={w} height={h}>
          <Box style={{ padding: "0.15em 0.3em", fontFamily: "Arial, sans-serif", fontSize: shape.font * scale,
            color: shape.color, textAlign: shape.align, lineHeight: 1.15, overflowWrap: "anywhere" }}>
            {shape.text.map((line, i) => <Box key={i}>{line}</Box>)}
          </Box>
        </foreignObject>}
      </g>;
    })}
  </svg>;
}

function Pages({ archive }: { archive: Archive }) {
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<{ index: number; slide: ArchiveSlide; urls: Map<Blob, string> }>();
  const [failure, setFailure] = useState<number>();
  useEffect(() => {
    let active = true;
    const urls = new Map<Blob, string>();
    archive.readSlide(index).then(slide => {
      if (!active) return;
      for (const shape of slide.shapes) if (shape.image) urls.set(shape.image, URL.createObjectURL(shape.image));
      setResult({ index, slide, urls });
    }).catch(() => { if (active) setFailure(index); });
    return () => { active = false; for (const url of urls.values()) URL.revokeObjectURL(url); };
  }, [archive, index]);
  const current = result?.index === index ? result : undefined;
  return <Box component="section" aria-label="PowerPoint slides" sx={{ display: "grid", gap: 1, minWidth: 0 }}>
    <Box component="nav" aria-label="Slide navigation" sx={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr) auto", alignItems: "center", gap: 1 }}>
      <Button disabled={index === 0} onClick={() => setIndex(i => i - 1)}>Previous slide</Button>
      <Typography role="status" variant="body2" sx={{ textAlign: "center" }}>Slide {index + 1} of {archive.count}</Typography>
      <Button disabled={index + 1 === archive.count} onClick={() => setIndex(i => i + 1)}>Next slide</Button>
    </Box>
    {current ? <>
      <SlideCanvas {...current} width={archive.width} height={archive.height} />
      {current.slide.omitted && <Typography variant="caption">Some PowerPoint objects require the downloaded file.</Typography>}
      <Box component="details"><Box component="summary">Slide text and image descriptions</Box>
        {current.slide.shapes.flatMap(shape => [...shape.text, ...(shape.alt ? [shape.alt] : [])]).map((line, i) =>
          <Typography variant="body2" key={i}>{line}</Typography>)}
      </Box>
    </> : failure === index ? <Alert severity="warning">This slide could not be displayed.</Alert> : <LoadingStatus>Reading slide…</LoadingStatus>}
  </Box>;
}

export default function RecordingHistorySlides({ blob }: { blob: Blob }) {
  const [loaded, setLoaded] = useState<{ blob: Blob; archive?: Archive }>();
  useEffect(() => {
    const controller = new AbortController();
    import("./recording-history-slides").then(module => module.openArchiveSlides(blob, controller.signal))
      .then(archive => { if (!controller.signal.aborted) setLoaded({ blob, archive }); })
      .catch(() => { if (!controller.signal.aborted) setLoaded({ blob }); });
    return () => controller.abort();
  }, [blob]);
  if (loaded?.blob !== blob) return <LoadingStatus>Opening PowerPoint…</LoadingStatus>;
  if (!loaded.archive) return <Alert severity="warning">This PowerPoint could not be previewed.</Alert>;
  return <Pages archive={loaded.archive} />;
}
