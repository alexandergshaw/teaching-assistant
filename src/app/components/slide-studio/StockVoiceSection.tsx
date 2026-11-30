"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import React from "react";
import { Button, TextField, MenuItem } from "@mui/material";
import styles from "@/app/page.module.css";
import controls from "../recording/RecordingControls.module.css";
import type { UseVoiceCloningReturn } from "./useVoiceCloning";
import AppDisclosure from "@/app/components/ui/AppDisclosure";

interface StockVoiceSectionProps {
  voiceCloning: UseVoiceCloningReturn;
  voiceReady: boolean;
}

export function StockVoiceSection({
  voiceCloning,
  voiceReady,
}: StockVoiceSectionProps) {
  const {
    stockVoices,
    stockLoading,
    stockSel,
    cloneBusy,
    cloneError,
    setStockSel,
    handleLoadStockVoices,
    handleUseStockVoice,
  } = voiceCloning;

  return (
    <AppDisclosure className={styles.adaptDisclosure} summary={<>Use a ready-made voice</>}>

      <Box className={`${styles.adaptDisclosureBody} ${controls.stack}`}>
        <Typography component="p" variant="inherit" className={styles.fieldHint}>
          No cloning on your plan? Pick a ready-made ElevenLabs voice - captions, video narration, and deck narration all work with it.
        </Typography>
        {/* CC1: reordered load -> pick -> use (Browse voices, then Voice, then
            Use this voice). Each is its own row: CC3 forbids mixing a field
            and a button in one row, and this isn't one of the three named
            fieldRowButton sites. */}
        {!stockVoices && (
          <Box className={styles.ghActions}>
            <Button
              variant="text"
              size="small"
              disabled={stockLoading || !voiceReady}
              loading={stockLoading}
              loadingPosition="start"
              onClick={() => void handleLoadStockVoices()}
            >
              Browse voices
            </Button>
          </Box>
        )}
        <Box className={styles.adaptRow}>
          <TextField
            select
            label="Voice"
            value={stockSel}
            onChange={(e) => setStockSel(e.target.value)}
            size="small"
            disabled={stockLoading || !voiceReady}
            className={controls.fieldMd}
          >
            {stockVoices && stockVoices.map((v) => (
              <MenuItem key={v.voiceId} value={v.voiceId}>
                {v.name}
                {v.category ? ` (${v.category})` : ""}
              </MenuItem>
            ))}
          </TextField>
        </Box>
        <Box className={styles.ghActions}>
          <Button
            variant="outlined"
            size="small"
            disabled={!stockSel || stockLoading || cloneBusy || !voiceReady}
            loading={cloneBusy}
            loadingPosition="start"
            onClick={() => void handleUseStockVoice()}
          >
            Use this voice
          </Button>
        </Box>
        {!stockVoices && voiceReady && (
          <Typography component="p" variant="inherit" className={styles.fieldHint}>Browse voices first - Use this voice stays off until a voice is loaded.</Typography>
        )}
        {!voiceReady && <Typography component="p" variant="inherit" className={styles.fieldHint}>Requires ELEVENLABS_API_KEY.</Typography>}
        {cloneError && (
          <Typography component="p" variant="inherit" className={`${controls.notice} ${controls.noticeDanger}`} role="alert">
            {cloneError}
          </Typography>
        )}
      </Box>
    </AppDisclosure>
  );
}
