"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useLegacyRecordingStorage } from "@/app/components/recording/legacy-recording-storage";
import React, { useRef, useState } from "react";
import { Button, TextField } from "@mui/material";
import styles from "@/app/page.module.css";
import controls from "../recording/RecordingControls.module.css";
import { clearVoiceId } from "@/lib/voice-id";
import type { UseVoiceCloningReturn } from "./useVoiceCloning";
import AppDisclosure from "@/app/components/ui/AppDisclosure";

interface VoiceCloneSectionProps {
  voiceCloning: UseVoiceCloningReturn;
  voiceReady: boolean;
}

export function VoiceCloneSection({
  voiceCloning,
  voiceReady,
}: VoiceCloneSectionProps) {
  const localStorage = useLegacyRecordingStorage();
  const {
    cloneVoiceId,
    cloneName,
    cloneBusy,
    cloneError,
    cloneNote,
    cloneFileRef,
    setCloneVoiceId,
    setCloneName,
    handleCreateClone,
  } = voiceCloning;

  // CC5: "Stop using it" is a destructive-ish overwrite (drops the active
  // clone), but it lives mid-sentence, and R5 forbids a MUI button there -
  // so it stays a .linkButton arm/confirm pair rather than adopting
  // ConfirmArmButtons (which renders MUI Buttons).
  const [stopArmed, setStopArmed] = useState(false);
  const stopButtonRef = useRef<HTMLButtonElement>(null);
  const stopConsequenceId = "voice-clone-stop-consequence";

  const cancelStop = () => {
    setStopArmed(false);
    stopButtonRef.current?.focus();
  };

  const confirmStop = () => {
    setCloneVoiceId("");
    clearVoiceId(localStorage);
    setStopArmed(false);
  };

  return (
    <AppDisclosure className={styles.adaptDisclosure} summary={<>My voice clone</>}>

      <Box className={`${styles.adaptDisclosureBody} ${controls.stack}`}>
        {cloneVoiceId ? (
          <Typography component="p" variant="inherit" className={styles.fieldHint}>
            Using your cloned voice (id <Box component="span" className={styles.ghMeta}>{cloneVoiceId}</Box>) for audio generation.{" "}
            {stopArmed ? (
              <>
                <Button
                  type="button"
                  className={styles.linkButton}
                  aria-describedby={stopConsequenceId}
                  onClick={confirmStop}
                >
                  Confirm stop using it
                </Button>{" "}
                <Button type="button" className={styles.linkButton} onClick={cancelStop}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button ref={stopButtonRef} type="button" className={styles.linkButton} onClick={() => setStopArmed(true)}>
                Stop using it
              </Button>
            )}
          </Typography>
        ) : (
          <Typography component="p" variant="inherit" className={styles.fieldHint}>
            Or upload existing audio files:
          </Typography>
        )}
        {stopArmed && (
          <Typography component="p" variant="inherit" id={stopConsequenceId} role="status" aria-live="polite" className={controls.consequence}>
            This stops using your cloned voice for new audio - you can pick it again later.
          </Typography>
        )}
        {/* Field and button are split into their own rows (CC3: a row holds
            fields OR buttons, never both; this isn't one of the three named
            fieldRowButton sites). */}
        <Box className={styles.adaptRow}>
          <TextField
            size="small"
            label="Voice name"
            value={cloneName}
            onChange={(e) => setCloneName(e.target.value)}
            className={controls.fieldGrow}
            disabled={cloneBusy || !voiceReady}
          />
        </Box>
        <Box className={styles.ghActions}>
          <Button
            variant="outlined"
            size="small"
            disabled={cloneBusy || !voiceReady || !cloneName.trim()}
            loading={cloneBusy}
            loadingPosition="start"
            onClick={() => cloneFileRef.current?.click()}
          >
            {cloneBusy ? "Creating…" : "Upload samples and create"}
          </Button>
          <input ref={cloneFileRef} type="file" accept="audio/*,video/webm,video/mp4" multiple style={{ display: "none" }} onChange={(e) => { void handleCreateClone(e.target.files); e.target.value = ""; }} />
        </Box>
        {!voiceReady && <Typography component="p" variant="inherit" className={styles.fieldHint}>Requires ELEVENLABS_API_KEY.</Typography>}
        {cloneError && (
          <Typography component="p" variant="inherit" className={`${controls.notice} ${controls.noticeDanger}`} role="alert">
            {cloneError}
          </Typography>
        )}
        {cloneNote && <Typography component="p" variant="inherit" className={styles.fieldHint}>{cloneNote}</Typography>}
      </Box>
    </AppDisclosure>
  );
}
