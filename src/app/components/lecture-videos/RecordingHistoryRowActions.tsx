"use client";

import { useId, useState } from "react";
import { Box, Button, IconButton, Menu, MenuItem, Tooltip } from "@mui/material";
import RecordingHistoryIcon from "./RecordingHistoryIcon";
import { HISTORY_OUTPUTS } from "./recording-history-presentation";
import type { RecordingHistoryKind } from "./recording-history-store";

type Props = {
  context: string;
  ready: boolean;
  busy: boolean;
  onGenerate: (kinds: RecordingHistoryKind[]) => void;
  onPreview: () => void;
  onEdit: (mode: "rename" | "generate", trigger: HTMLElement) => void;
};

export default function RecordingHistoryRowActions({ context, ready, busy, onGenerate, onPreview, onEdit }: Props) {
  const menuId = useId();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const open = Boolean(anchor);
  const edit = (mode: "rename" | "generate") => {
    setAnchor(null);
    if (anchor) onEdit(mode, anchor);
  };

  return <Box sx={{ containerType: "inline-size" }}>
    <Box role="group" aria-label={`Generate files for ${context}`} sx={{
      display: "grid", alignItems: "center", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 0.5,
      "@container (min-width: 450px)": { gridTemplateColumns: "auto minmax(0, 1fr) auto" },
    }}>
      <Button type="button" variant="contained" disableElevation size="small" disabled={!ready || busy}
        aria-label={`Generate PowerPoint and announcement for ${context}`}
        onClick={() => onGenerate(["slides", "announcement"])}
        sx={{ justifySelf: "start", minHeight: 36, textTransform: "none", gridColumn: "1", whiteSpace: "nowrap" }}>
        PPT + announcement
      </Button>
      <Box sx={{ display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", gridColumn: "1", gridRow: 2,
        "@container (min-width: 450px)": { gridColumn: "2", gridRow: 1 } }}>
        {HISTORY_OUTPUTS.map(output => {
          const label = `Generate ${output.description} for ${context}`;
          return <Tooltip key={output.kind} title={label}>
            <Box component="span"><Button size="small" disabled={!ready || busy} aria-label={label} onClick={() => onGenerate([output.kind])}
              sx={{ display: "grid", gridTemplateRows: "20px auto", justifyItems: "center", minWidth: 32, minHeight: 40,
                px: 0.5, py: 0.25, textTransform: "none", lineHeight: 1.15, fontSize: "0.7rem", "& svg": { fontSize: 19 } }}>
              <RecordingHistoryIcon kind={output.kind} />{output.label}
            </Button></Box>
          </Tooltip>;
        })}
      </Box>
      <IconButton aria-label={`More actions for ${context}`} aria-haspopup="menu"
        aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={event => setAnchor(event.currentTarget)}
        sx={{ justifySelf: "end", gridColumn: "-2", gridRow: 1, minHeight: 36, minWidth: 36 }}>
        <Box component="span" aria-hidden="true">⋯</Box>
      </IconButton>
    </Box>
    {open && <Menu id={menuId} open anchorEl={anchor} onClose={() => setAnchor(null)}>
      <MenuItem disabled={!ready || busy} onClick={() => edit("generate")}>Generate multiple</MenuItem>
      <MenuItem disabled={!ready} onClick={() => { setAnchor(null); onPreview(); }}>Preview</MenuItem>
      <MenuItem disabled={!ready} onClick={() => edit("rename")}>Rename</MenuItem>
    </Menu>}
  </Box>;
}
