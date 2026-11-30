"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from "@mui/material";
import {
  isNarrationDirection, NARRATION_CUSTOM_GUIDANCE_LIMIT, narrationDirections, narrationPhrases, stripNarrationMarkup,
  type NarrationDelivery, type NarrationPhrase,
} from "@/lib/lecture-narration-delivery";
import { AudioPlayer } from "./lectureControls";
import { previewNarrationPhrase } from "./lectureWorkflow";
import type { LectureCue } from "./lectureProject";
import { LoadingStatus } from "@/app/components/ui/AppLoading";

export function LectureNarrationDeliverySetting({ delivery, disabled, onChange }: {
  delivery: NarrationDelivery;
  disabled: boolean;
  onChange: (value: NarrationDelivery) => void;
}) {
  return <Stack spacing={1}>
    <TextField select size="small" fullWidth label="Narration delivery" value={delivery.mode} disabled={disabled} onChange={(event) => {
      const mode = event.target.value;
      if (mode === "custom") onChange({ mode, guidance: delivery.guidance ?? "" });
      else if (mode === "natural" || mode === "neutral") onChange({ mode, guidance: delivery.guidance });
    }}>
      <MenuItem value="natural">Natural instructor</MenuItem>
      <MenuItem value="neutral">Neutral</MenuItem>
      <MenuItem value="custom">Custom</MenuItem>
    </TextField>
    {delivery.mode === "custom" && <TextField fullWidth multiline minRows={2} size="small" label="Custom delivery guidance for drafts"
      value={delivery.guidance} disabled={disabled} slotProps={{ htmlInput: { maxLength: NARRATION_CUSTOM_GUIDANCE_LIMIT } }}
      onChange={(event) => onChange({ mode: "custom", guidance: event.target.value })} />}
  </Stack>;
}

type PhrasePreview = { index: number; loading?: boolean; blob?: Blob; error?: string };

export function LectureNarrationPhrases({ cue, cueNumber, source, delivery, voiceId, voiceSelectionRequired, disabled, onChange }: {
  cue: LectureCue;
  cueNumber: number;
  source: File;
  delivery: NarrationDelivery;
  voiceId?: string;
  voiceSelectionRequired?: boolean;
  disabled: boolean;
  onChange: (phrases: NarrationPhrase[]) => void;
}) {
  const request = useRef<AbortController | null>(null);
  const [preview, setPreview] = useState<PhrasePreview>();
  const input = JSON.stringify([cue.id, cue.text, cue.phrases, delivery, voiceId, disabled, voiceSelectionRequired]);
  const [lastInput, setLastInput] = useState({ input, source });
  if (lastInput.input !== input || lastInput.source !== source) {
    setLastInput({ input, source });
    setPreview(undefined);
  }
  useLayoutEffect(() => () => request.current?.abort(), [input, source]);
  const phrases = narrationPhrases(cue.text, cue.phrases);
  if (!phrases.length) return null;

  function previewPhrase(phrase: NarrationPhrase, index: number) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPreview({ index, loading: true });
    void previewNarrationPhrase(phrase, voiceId, controller.signal, delivery).then(({ blob }) => {
      if (!controller.signal.aborted) setPreview({ index, blob });
    }, (error: unknown) => {
      if (!controller.signal.aborted) setPreview({ index, error: error instanceof Error ? error.message : "Could not preview this phrase." });
    });
  }

  return <Stack spacing={1.5}>
    <Typography component="h5" variant="subtitle2">Phrase delivery</Typography>
    {delivery.mode !== "neutral" && <Typography variant="caption">Directions apply before the selected phrase.</Typography>}
    {phrases.map((phrase, index) => <Stack key={index} spacing={0.5}>
      <TextField size="small" fullWidth multiline label={`Cue ${cueNumber}, phrase ${index + 1}`} value={phrase.text} disabled={disabled}
        onChange={(event) => onChange(phrases.map((item, i) => i === index ? { ...item, text: stripNarrationMarkup(event.target.value) } : item))} />
      <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), max-content))", alignItems: "center" }}>
        {delivery.mode !== "neutral" && <TextField select size="small" label={`Delivery for cue ${cueNumber}, phrase ${index + 1}`} value={phrase.direction ?? ""} disabled={disabled}
          onChange={(event) => {
            const direction = isNarrationDirection(event.target.value) ? event.target.value : undefined;
            onChange(phrases.map((item, i) => i === index ? { text: item.text, ...(direction && { direction }) } : item));
          }}>
          <MenuItem value="">As written</MenuItem>
          {Object.entries(narrationDirections).map(([value, { label }]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
        </TextField>}
        {preview?.index === index && preview.loading ? <Button size="small" onClick={() => { request.current?.abort(); setPreview(undefined); }}>Cancel preview</Button>
          : <Button size="small" disabled={disabled || voiceSelectionRequired || !phrase.text.trim()} onClick={() => previewPhrase(phrase, index)} aria-label={`Preview cue ${cueNumber}, phrase ${index + 1}`}>Preview phrase</Button>}
      </Box>
      {preview?.index === index && preview.loading && <LoadingStatus component="span" sx={{ typography: "caption" }}>Generating phrase preview…</LoadingStatus>}
      {preview?.index === index && preview.error && <Alert severity="warning">{preview.error}</Alert>}
      {preview?.index === index && preview.blob && <>
        <Typography role="status" variant="caption">Preview ready.</Typography>
        <AudioPlayer blob={preview.blob} label={`Audio preview for cue ${cueNumber}, phrase ${index + 1}`} />
      </>}
    </Stack>)}
  </Stack>;
}
