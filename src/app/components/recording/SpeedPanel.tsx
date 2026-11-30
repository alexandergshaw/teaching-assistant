"use client";

// The "Change speed" inner view of the Recording tab: watch a picked video
// back, choose a speed multiplier, see the honest wall-clock cost, and save
// the re-encoded copy to the Files tab. See
// docs/video-speed-adjust-acceptance-criteria.md.
//
// Source picking reuses useVideoImport() exactly as CaptionStudio.tsx does -
// session take / backup folder / library file - via a sibling markup
// implementation of VideoSource's three lists (VideoSource itself is
// Caption-Studio-shaped and not reusable as a component here). All of the
// speed-specific state (rate, render/save state machine, progress, errors)
// lives in useVideoSpeed.ts.
//
// docs/recording-controls-ux-acceptance-criteria.md (group S): the rate
// chips are a SegmentedToggle (CC4), "Save at N x" is the screen's only
// contained button (CC1, static - not a variantFor site), busy labels pair
// with MUI's `loading` prop (CC6), and the "1. Video source" subtitle -
// though not literally named alongside "2. Playback speed" in the group's
// file list - is converted to the same fieldset/legend shape as its sibling
// VideoSource.tsx: left as a bare `.field` wrapper it would keep violating
// CC3's "no MUI control is ever placed inside a .field container" (the
// TextField's InputLabel would still be reachable by `.field label`).

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useCallback, useEffect, useRef } from "react";
import { Button, TextField } from "@mui/material";
import type { DirHandle } from "@/lib/backup-dir";
import { SPEED_RATES, formatSpeedLabel } from "@/lib/video-speed";
import { useVideoImport } from "../caption-studio/hooks/useVideoImport";
import { useVideoSpeed, KEEP_OPEN_WARNING, PITCH_FALLBACK_MESSAGE } from "./useVideoSpeed";
import { fmt, type Take } from "./types";
import { getDisplayKind } from "../files/helpers";
import SegmentedToggle from "../ui/SegmentedToggle";
import { visuallyHidden } from "../ui/visuallyHidden";
import styles from "../../page.module.css";
import controls from "./RecordingControls.module.css";

// There is deliberately no `active` prop. An earlier draft of the AC had this
// view move focus to its heading when switched to, "matching the other inner
// views" - a premise that was simply false: none of Record, Caption a video,
// Narrate a deck or Avatar moves focus on switch. Switching here is a TAB
// activation, so stealing focus would take it off the tab strip and single
// this one view out for surprising behaviour. The take-scoped panes that DO
// move focus (WalkthroughPanel, TakeAnnouncementPanel) open from a button in a
// row rather than from a tab, so focus has to go somewhere. AC16 item 5 is
// marked WITHDRAWN for this reason; do not reinstate the prop.
interface SpeedPanelProps {
  takes: Take[];
  backupDir: DirHandle | null;
}

export default function SpeedPanel({ takes, backupDir }: SpeedPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLVideoElement>(null);

  const videoImport = useVideoImport();
  const speed = useVideoSpeed({ videoUrl: videoImport.videoUrl, fileName: videoImport.fileName });

  // AC10/AC1c: the preview is a live canary for the pitch-preservation risks
  // in the Mechanism section - the user hears the chosen rate before
  // committing five to eighty minutes. Never call createMediaElementSource
  // on this element (trap 7): it must keep playing through the speakers.
  const applyPreviewRate = useCallback(() => {
    const el = previewRef.current;
    if (!el) return;
    el.playbackRate = speed.rate;
    const withPitch = el as HTMLVideoElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean };
    if ("preservesPitch" in withPitch) withPitch.preservesPitch = true;
    if ("webkitPreservesPitch" in withPitch) withPitch.webkitPreservesPitch = true;
  }, [speed.rate]);

  useEffect(() => {
    applyPreviewRate();
  }, [applyPreviewRate, videoImport.videoUrl]);

  const hasSource = videoImport.videoUrl !== null;

  return (
    <Box className={styles.adaptPanel}>
      <Box className={styles.adaptPanelHeader}>
        <Typography component="h2" variant="h5" className={styles.adaptPanelTitle}>
          Change a video&apos;s speed
        </Typography>
      </Box>

      <Box component="fieldset" className={controls.section}>
        <Box component="legend" className={controls.sectionLegend}>Video</Box>
        <Box className={styles.adaptRow}>
          <Button
            variant="outlined"
            size="small"
            className={controls.fieldRowButton}
            disabled={speed.busy}
            onClick={() => fileInputRef.current?.click()}
          >
            Choose video
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            style={{ display: "none" }}
            onChange={videoImport.handleFileChange}
          />
          {videoImport.fileName && (
            <TextField
              size="small"
              label="Video name"
              className={controls.fieldLg}
              value={videoImport.fileName}
              disabled={speed.busy}
              onChange={(e) => videoImport.setFileName(e.target.value)}
            />
          )}
        </Box>

        {videoImport.importError && (
          <Typography component="p" variant="inherit" role="alert" className={`${controls.notice} ${controls.noticeDanger}`}>
            {videoImport.importError}
          </Typography>
        )}

        <Box className={controls.stack}>
          <Typography component="p" variant="inherit" className={styles.fieldHint}>
            Or import a saved video
          </Typography>

          <Box className={controls.stack}>
            <Typography component="p" variant="inherit" className={controls.subLabel}>
              From the Files tab
            </Typography>
            {videoImport.libraryBusy && !videoImport.libraryVideos && (
              <Typography component="p" variant="inherit" role="status" aria-live="polite" className={controls.loadingLine}>
                <Box component="span" className={styles.spinner} aria-hidden="true" /> Loading your library…
              </Typography>
            )}
            {videoImport.libraryVideos && videoImport.libraryVideos.length === 0 && (
              <Typography component="p" variant="inherit" className={styles.fieldHint}>
                No saved videos yet - record one on the Recording tab or upload on the Files tab.
              </Typography>
            )}
            <Button
              variant="text"
              size="small"
              loading={videoImport.libraryBusy}
              loadingPosition="start"
              onClick={() => void videoImport.loadLibrary()}
            >
              {videoImport.libraryBusy ? "Loading…" : "Refresh"}
            </Button>
            {videoImport.libraryVideos && videoImport.libraryVideos.map((v) => (
              <Box key={v.id} className={controls.listRow}>
                <Box component="span" className={`${styles.ghMeta} ${controls.growMeta}`}>
                  {v.name} - {getDisplayKind(v).label}
                  {v.durationSec !== null && ` - ${fmt(Math.round(v.durationSec))}`}
                  {" "}
                  - {(v.sizeBytes / 1048576).toFixed(1)} MB
                </Box>
                <Button
                  variant="outlined"
                  size="small"
                  disabled={speed.busy || videoImport.importingKey !== null}
                  loading={videoImport.importingKey === "lib:" + v.id}
                  loadingPosition="start"
                  onClick={() => void videoImport.handleImportLibraryVideo(v)}
                >
                  {videoImport.importingKey === "lib:" + v.id ? "Importing…" : "Import"}
                </Button>
              </Box>
            ))}
          </Box>

          {takes.length > 0 && (
            <Box className={controls.stack}>
              <Typography component="p" variant="inherit" className={controls.subLabel}>
                From current session
              </Typography>
              {takes.map((take) => (
                <Box key={take.id} className={controls.listRow}>
                  <Box component="span" className={`${styles.ghMeta} ${controls.growMeta}`}>
                    {take.name} - {(take.sizeBytes / 1048576).toFixed(1)} MB
                  </Box>
                  <Button
                    variant="outlined"
                    size="small"
                    disabled={speed.busy || videoImport.importingKey !== null}
                    loading={videoImport.importingKey === "take:" + take.id}
                    loadingPosition="start"
                    onClick={() => void videoImport.handleImportTake(take)}
                  >
                    {videoImport.importingKey === "take:" + take.id ? "Importing…" : "Import"}
                  </Button>
                </Box>
              ))}
            </Box>
          )}

          {backupDir && (
            <Box className={controls.stack}>
              <Typography component="p" variant="inherit" className={controls.subLabel}>
                From backup folder ({backupDir.name})
              </Typography>
              <Button
                variant="text"
                size="small"
                loading={videoImport.folderBusy}
                loadingPosition="start"
                onClick={() => void videoImport.handleBrowseFolder(backupDir)}
              >
                {videoImport.folderBusy ? "Reading folder…" : videoImport.folderVideos ? "Refresh" : "Browse"}
              </Button>
              {videoImport.folderVideos && videoImport.folderVideos.length === 0 && (
                <Typography component="p" variant="inherit" className={styles.fieldHint}>No videos found.</Typography>
              )}
              {videoImport.folderVideos && videoImport.folderVideos.map((v) => (
                <Box key={v.name} className={controls.listRow}>
                  <Box component="span" className={`${styles.ghMeta} ${controls.growMeta}`} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {v.name} - {(v.sizeBytes / 1048576).toFixed(1)} MB
                  </Box>
                  <Button
                    variant="outlined"
                    size="small"
                    disabled={speed.busy || videoImport.importingKey !== null}
                    loading={videoImport.importingKey === "file:" + v.name}
                    loadingPosition="start"
                    onClick={() => void videoImport.handleImportFolderVideo(backupDir, v.name)}
                  >
                    {videoImport.importingKey === "file:" + v.name ? "Importing…" : "Import"}
                  </Button>
                </Box>
              ))}
            </Box>
          )}
        </Box>
      </Box>

      {/* AC9 item 2: the "watch it back" half of the request - playbackRate
          set on this same element previews the chosen speed live. Border and
          padding come from .ghPanel (the app's own bordered-card idiom)
          rather than a bespoke inline object; the navy background and the
          corner clipping are functional, not layout, so they stay inline. */}
      <Box className={styles.ghPanel} style={{ overflow: "hidden", background: "var(--navy)" }}>
        <video
          ref={previewRef}
          controls
          src={videoImport.videoUrl ?? undefined}
          onLoadedMetadata={applyPreviewRate}
          className={hasSource ? controls.playerVideo : `${controls.playerVideo} ${controls.previewVideoHidden}`}
        />
        {!hasSource && (
          <Typography component="p" variant="inherit" className={styles.fieldHint}>
            Pick a video above to watch it back here.
          </Typography>
        )}
      </Box>

      <Box component="fieldset" className={controls.section}>
        <Box component="legend" className={controls.sectionLegend}>Playback speed</Box>
        <SegmentedToggle
          label="Playback speed"
          options={SPEED_RATES.map((r) => ({ value: r, label: formatSpeedLabel(r) }))}
          value={speed.rate}
          onChange={speed.setRate}
          disabled={speed.busy}
        />
        <Typography component="p" variant="inherit" className={styles.fieldHint}>{speed.costLine}</Typography>
        {hasSource && <Typography component="p" variant="inherit" className={styles.fieldHint}>{KEEP_OPEN_WARNING}</Typography>}
      </Box>

      {/* CC6: the run row stays mounted while busy instead of being replaced
          by a progress block - a button is never removed while busy. Save
          takes loading={speed.busy} with its label swapped to the
          progressive verb; Cancel sits beside it, and is only rendered once
          the job is actually cancellable (during "rendering"). The progress
          bar and status lines render below the row, and keep the visible
          percentage/countdown out of the aria-live region below (AC12/AC16
          item 3) so a screen reader is not flooded with per-tick updates. */}
      <Box className={`${styles.ghActions} ${controls.runRow}`}>
        <Button
          variant="contained"
          size="small"
          disabled={speed.blockedReason !== null}
          loading={speed.busy}
          loadingPosition="start"
          onClick={speed.start}
        >
          {speed.busy ? "Re-encoding…" : `Save at ${formatSpeedLabel(speed.rate)}`}
        </Button>
        {speed.busy && speed.stage === "rendering" && (
          <Button variant="outlined" size="small" onClick={speed.cancel}>
            Cancel
          </Button>
        )}
      </Box>
      {speed.busy && (
        <Box className={styles.field}>
          <Box
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={speed.progress?.pct ?? 0}
            aria-valuetext={speed.progressAriaValueText ?? undefined}
            aria-label="Re-encoding progress"
            style={{
              height: 8,
              background: "color-mix(in srgb, var(--field-border) 40%, transparent)",
              borderRadius: "var(--radius-pill)",
              overflow: "hidden",
            }}
          >
            <Box
              style={{
                width: `${speed.progress?.pct ?? 0}%`,
                height: "100%",
                background: "var(--success)",
                borderRadius: "var(--radius-pill)",
                transition: "width 0.05s ease",
              }}
            />
          </Box>
          <Typography component="p" variant="inherit" className={styles.fieldHint} aria-hidden="true">
            {speed.progressLine ?? `Re-encoding at ${formatSpeedLabel(speed.rate)}…`}
          </Typography>
          {/* CC6: a permanently-disabled status Button used as a label is not
              a button - it becomes a plain status line beside the progress
              bar. */}
          {speed.stage !== "rendering" && (
            <Typography component="p" variant="inherit" className={styles.fieldHint}>
              {speed.stage === "reading" ? "Reading the video…" : "Saving…"}
            </Typography>
          )}
        </Box>
      )}
      {!speed.busy && speed.blockedReason && <Typography component="p" variant="inherit" className={styles.fieldHint}>{speed.blockedReason}</Typography>}

      {/* AMENDED AC12: stage transitions plus roughly every 25 percent
          (see crossedAnnounceThreshold in useVideoSpeed.ts) - not stage
          transitions only. A twenty-minute job with no interim announcement
          is indistinguishable from a hang for a screen-reader user. The raw
          per-tick percentage and countdown still never land here - those
          stay in the aria-hidden line and the progressbar's aria-valuetext
          above. */}
      <Box component="span" role="status" aria-live="polite" style={visuallyHidden}>
        {speed.statusMessage}
      </Box>

      {speed.cancelledText && <Typography component="p" variant="inherit" className={styles.fieldHint}>{speed.cancelledText}</Typography>}

      {speed.errorText && (
        <Box>
          <Typography component="p" variant="inherit" role="alert" className={`${controls.notice} ${controls.noticeDanger}`}>{speed.errorText}</Typography>
          {speed.canRetrySave && (
            <Button variant="outlined" size="small" onClick={speed.retrySave}>
              Retry save
            </Button>
          )}
        </Box>
      )}

      {!speed.busy && speed.pitchWarning && <Typography component="p" variant="inherit" className={styles.fieldHint}>{PITCH_FALLBACK_MESSAGE}</Typography>}

      {speed.successText && (
        <Typography component="p" variant="inherit" className={controls.subLabel}>
          {speed.successText}
        </Typography>
      )}
    </Box>
  );
}
