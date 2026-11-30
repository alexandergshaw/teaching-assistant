"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import styles from "@/app/page.module.css";
import controls from "../recording/RecordingControls.module.css";
import SegmentedToggle from "../ui/SegmentedToggle";
import { useDeckMode } from "./useDeckMode";
import { useVideoMode } from "./useVideoMode";
import { useVoiceCloning } from "./useVoiceCloning";
import { DeckModeSection } from "./DeckModeSection";
import { VideoModeSection } from "./VideoModeSection";
import { VoiceRecordingSection } from "./VoiceRecordingSection";
import { VoiceCloneSection } from "./VoiceCloneSection";
import { StockVoiceSection } from "./StockVoiceSection";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

export default function SlideStudio() {
  const deckMode = useDeckMode();
  const videoMode = useVideoMode(deckMode.voiceReady);
  const voiceCloning = useVoiceCloning();

  const { mode, setMode, busy } = deckMode;

  return (
    <Box className={styles.adaptPanel}>
      <Box className={styles.adaptPanelHeader}>
        <Typography component="h2" variant="h5" className={styles.adaptPanelTitle}>Narrate a PowerPoint</Typography>
        <Typography component="p" variant="inherit" className={styles.adaptPanelSubtitle}>
          Upload a deck, let AI draft what you would say on each slide, then generate audio - or audio and video - of the walkthrough.
        </Typography>
        <SegmentedToggle
          label="Narration mode"
          options={[
            { value: "deck", label: "Narrate a deck" },
            { value: "video", label: "Narrate a video" },
          ]}
          value={mode}
          onChange={setMode}
        />
      </Box>

      {busy === "extracting" && (
        <Typography component="p" variant="inherit" role="status" aria-live="polite" className={controls.loadingLine}>
          <LoadingSpinner />
          Reading deck…
        </Typography>
      )}

      {mode === "deck" && (
        <DeckModeSection {...deckMode} />
      )}

      {mode === "video" && (
        <VideoModeSection {...videoMode} voiceReady={deckMode.voiceReady} />
      )}

      <VoiceRecordingSection voiceCloning={voiceCloning} voiceReady={deckMode.voiceReady} />

      <VoiceCloneSection voiceCloning={voiceCloning} voiceReady={deckMode.voiceReady} />

      <StockVoiceSection voiceCloning={voiceCloning} voiceReady={deckMode.voiceReady} />
    </Box>
  );
}
