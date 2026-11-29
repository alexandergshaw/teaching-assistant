"use client";

import { useMemo, useRef, useState } from "react";
import { Box, Button, Checkbox, FormControlLabel, Paper, Stack, Typography } from "@mui/material";
import { useBlobUrl } from "./lectureControls";
import { lectureDownloads, requestLectureDownloads, selectedLectureDownloads, setLectureDownloadSelection, type LectureDownload } from "./lecture-downloads";
import { partName, type LecturePart } from "./lectureProject";

type DownloadRowProps = {
  file: LectureDownload;
  partLabel: string;
  disabled: boolean;
  checked: boolean;
  select: (checked: boolean) => void;
  register: (id: string, anchor: HTMLAnchorElement | null) => void;
};

export function LectureDownloadButton({ file, label, disabled, register }: {
  file: LectureDownload;
  label: string;
  disabled: boolean;
  register?: DownloadRowProps["register"];
}) {
  const url = useBlobUrl(file.blob);
  return <Button component="a" href={url} download={file.fileName} disabled={disabled || !url}
    ref={register && ((node: HTMLAnchorElement | null) => register(file.id, url ? node : null))}
    aria-label={label} size="small">{register ? "Download" : label}</Button>;
}

function DownloadRow({ file, partLabel, disabled, checked, select, register }: DownloadRowProps) {
  return <Stack direction="row" spacing={1} sx={{ alignItems: "center", justifyContent: "space-between" }}>
    <FormControlLabel label={<>
      <Typography component="span" variant="body2" sx={{ display: "block" }}>{file.label}</Typography>
      <Typography component="span" variant="caption" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>{file.fileName}</Typography>
    </>} control={<Checkbox checked={checked} onChange={(_, next) => select(next)} disabled={disabled} />} />
    <LectureDownloadButton file={file} disabled={disabled} register={register} label={`Download ${file.label} for ${partLabel}`} />
  </Stack>;
}

export default function LectureDownloads({ parts, disabled, announcement }: { parts: LecturePart[]; disabled: boolean; announcement?: LectureDownload }) {
  const groups = useMemo(() => parts.map((part, index) => ({ id: part.id, label: `Part ${index + 1}: ${partName(part, index)}`, files: lectureDownloads(part, index) })), [parts]);
  const downloadGroups = announcement ? [...groups, { id: "announcement", label: "Project announcement", files: [announcement] }] : groups;
  const files = downloadGroups.flatMap((group) => group.files);
  const [expanded, setExpanded] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const [status, setStatus] = useState("");
  const anchors = useRef(new Map<string, HTMLAnchorElement>());
  const selected = selectedLectureDownloads(files, chosen);

  function register(id: string, anchor: HTMLAnchorElement | null) {
    if (anchor) anchors.current.set(id, anchor);
    else anchors.current.delete(id);
  }

  function select(items: LectureDownload[], checked: boolean) {
    setChosen((previous) => setLectureDownloadSelection(previous, items.map((item) => item.id), checked));
    setStatus("");
  }

  function download(items: LectureDownload[]) {
    const requested = requestLectureDownloads(items, anchors.current);
    if (!requested) setStatus("The selected files are still loading. Try again in a moment.");
    else if (requested < items.length) setStatus(`Requested ${requested} of ${items.length} files. Try the remaining files individually.`);
    else setStatus(`Requested ${requested} separate ${requested === 1 ? "download" : "downloads"}.`);
  }

  if (!files.length) return null;
  return <Box component="section" aria-label="Downloads" id="lecture-downloads" sx={{ display: "grid", gap: 1 }}>
    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 12rem), max-content))", gap: 1 }}>
      <Button variant="outlined" disabled={disabled} onClick={() => download(files)}>Download all ready files</Button>
      <Button aria-expanded={expanded} aria-controls="lecture-download-options" onClick={() => setExpanded(!expanded)}>
        {expanded ? "Hide file list" : "Choose individual files"}
      </Button>
    </Box>
    {status && <Typography role="status" variant="body2">{status}</Typography>}
    <Box id="lecture-download-options" hidden={!expanded}>
      <Stack spacing={1}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
        <FormControlLabel label="Select all ready files" control={<Checkbox disabled={disabled}
          checked={selected.length === files.length} indeterminate={selected.length > 0 && selected.length < files.length}
          onChange={(_, checked) => select(files, checked)} />} />
        <Button variant="contained" disabled={disabled || !selected.length} onClick={() => download(selected)}>
          Download selected{selected.length ? ` (${selected.length})` : ""}
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary">Selected files download separately. If your browser blocks multiple downloads, allow them or use the individual Download buttons.</Typography>
      <Typography variant="body2" color="text.secondary">A VTT file is a separate, toggleable caption track. Burned-in captions are always visible in the video.</Typography>
      {downloadGroups.filter((group) => group.files.length).map((group) => {
        const count = selectedLectureDownloads(group.files, chosen).length;
        return <Paper key={group.id} component="fieldset" variant="outlined" sx={{ p: 1.5, minWidth: 0 }}>
          <Typography component="legend" variant="subtitle2" sx={{ px: 0.75 }}>{group.label}</Typography>
          {downloadGroups.length > 1 && <FormControlLabel label={`Select all files for ${group.label}`} control={<Checkbox
            disabled={disabled} checked={count === group.files.length} indeterminate={count > 0 && count < group.files.length}
            onChange={(_, checked) => select(group.files, checked)} />} />}
          {group.files.map((file) => <DownloadRow key={file.id} file={file} partLabel={group.label} disabled={disabled}
            checked={chosen.has(file.id)} select={(checked) => select([file], checked)} register={register} />)}
        </Paper>;
      })}
      </Stack>
    </Box>
  </Box>;
}
