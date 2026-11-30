"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import React from "react";
import { Button, TextField } from "@mui/material";
import type { DirHandle, BackupVideo } from "@/lib/backup-dir";
import type { RecordingFile } from "@/lib/recording-files";
import type { Take } from "../RecordingTab";
import styles from "../../page.module.css";
import controls from "../recording/RecordingControls.module.css";
import { fmtTime } from "./utils/formatting";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

interface VideoSourceProps {
  fileName: string;
  setFileName: (name: string) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  importError: string | null;
  takes: Take[];
  backupDir: DirHandle | null;
  onImportTake: (take: Take) => Promise<void>;
  folderVideos: BackupVideo[] | null;
  folderBusy: boolean;
  onBrowseFolder: () => Promise<void>;
  onImportFolderVideo: (name: string) => Promise<void>;
  libraryBusy: boolean;
  libraryVideos: RecordingFile[] | null;
  onLoadLibrary: () => Promise<void>;
  onImportLibraryVideo: (file: RecordingFile) => Promise<void>;
  importingKey: string | null;
  /** docs/recording-controls-ux-acceptance-criteria.md CC6 gap: SpeedPanel's
   *  "Choose video" gates on its own render busy state (speed.busy) so a new
   *  source cannot be picked out from under an in-flight job; this sibling
   *  picker had no equivalent gate at all. The caller passes whatever it
   *  considers "busy" for the surface this picker feeds (here: caption
   *  generation or a burn-in export in progress). Reported, not fixed:
   *  SpeedPanel.tsx:73-199 duplicating this component's three lists is a
   *  documented follow-up (section 7), not this group's job to unify. */
  busy?: boolean;
}

export function VideoSource({
  fileName,
  setFileName,
  fileInputRef,
  onFileChange,
  importError,
  takes,
  backupDir,
  onImportTake,
  folderVideos,
  folderBusy,
  onBrowseFolder,
  onImportFolderVideo,
  libraryBusy,
  libraryVideos,
  onLoadLibrary,
  onImportLibraryVideo,
  importingKey,
  busy = false,
}: VideoSourceProps) {
  return (
    <Box component="fieldset" className={controls.section}>
      <Box component="legend" className={controls.sectionLegend}>Video</Box>
      <Box className={styles.adaptRow}>
        <Button
          variant="outlined"
          size="small"
          className={controls.fieldRowButton}
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
        >
          Choose video
        </Button>
        <input ref={fileInputRef} type="file" accept="video/*" style={{ display: "none" }} onChange={onFileChange} />
        {fileName && (
          <TextField
            size="small"
            label="Video name"
            className={controls.fieldLg}
            value={fileName}
            onChange={(e) => setFileName(e.target.value)}
          />
        )}
      </Box>

      {importError && (
        <Typography component="p" variant="inherit" role="alert" className={`${controls.notice} ${controls.noticeDanger}`}>
          {importError}
        </Typography>
      )}

      {(takes.length > 0 || backupDir || libraryVideos !== undefined) && (
        <Box className={controls.stack}>
          <Typography component="p" variant="inherit" className={styles.fieldHint}>
            Or import a saved video
          </Typography>

          {libraryVideos !== undefined && (
            <Box className={controls.stack}>
              <Typography component="p" variant="inherit" className={controls.subLabel}>
                From the Files tab
              </Typography>
              {libraryBusy && !libraryVideos && (
                <Typography component="p" variant="inherit" role="status" aria-live="polite" className={controls.loadingLine}>
                  <LoadingSpinner /> Loading your library…
                </Typography>
              )}
              {libraryVideos && libraryVideos.length === 0 && (
                <Typography component="p" variant="inherit" className={styles.fieldHint}>
                  No saved videos yet - record one on the Recording tab or upload on the Files tab.
                </Typography>
              )}
              <Button
                variant="text"
                size="small"
                loading={libraryBusy}
                loadingPosition="start"
                onClick={() => void onLoadLibrary()}
              >
                {libraryBusy ? "Loading…" : "Refresh"}
              </Button>
              {libraryVideos && libraryVideos.map((v) => (
                <Box key={v.id} className={controls.listRow}>
                  <Box component="span" className={`${styles.ghMeta} ${controls.growMeta}`}>
                    {v.name} - {v.kind === "recording" ? "Recording" : v.kind === "narrated" ? "Narrated" : "Captioned"}
                    {v.durationSec && ` - ${fmtTime(v.durationSec)}`}
                    {" "}
                    - {(v.sizeBytes / 1048576).toFixed(1)} MB
                  </Box>
                  <Button
                    variant="outlined"
                    size="small"
                    disabled={importingKey !== null}
                    loading={importingKey === "lib:" + v.id}
                    loadingPosition="start"
                    onClick={() => void onImportLibraryVideo(v)}
                  >
                    {importingKey === "lib:" + v.id ? "Importing…" : "Import"}
                  </Button>
                </Box>
              ))}
            </Box>
          )}

          {takes.length > 0 && (
            <Box className={controls.stack}>
              <Typography component="p" variant="inherit" className={controls.subLabel}>
                From current session
              </Typography>
              {takes.map((take) => (
                <Box key={take.id} className={controls.listRow}>
                  <Box component="span" className={`${styles.ghMeta} ${controls.growMeta}`}>
                    {take.name} - {fmtTime(take.durationSec)} - {(take.sizeBytes / 1048576).toFixed(1)} MB
                  </Box>
                  <Button
                    variant="outlined"
                    size="small"
                    disabled={importingKey !== null}
                    loading={importingKey === "take:" + take.id}
                    loadingPosition="start"
                    onClick={() => void onImportTake(take)}
                  >
                    {importingKey === "take:" + take.id ? "Importing…" : "Import"}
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
                loading={folderBusy}
                loadingPosition="start"
                onClick={() => void onBrowseFolder()}
              >
                {folderBusy ? "Reading folder…" : folderVideos ? "Refresh" : "Browse"}
              </Button>
              {folderVideos && folderVideos.length === 0 && <Typography component="p" variant="inherit" className={styles.fieldHint}>No videos found.</Typography>}
              {folderVideos && folderVideos.map((v) => (
                <Box key={v.name} className={controls.listRow}>
                  <Box component="span" className={`${styles.ghMeta} ${controls.growMeta}`} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {v.name} - {(v.sizeBytes / 1048576).toFixed(1)} MB - {new Date(v.lastModified).toLocaleString()}
                  </Box>
                  <Button
                    variant="outlined"
                    size="small"
                    disabled={importingKey !== null}
                    loading={importingKey === "file:" + v.name}
                    loadingPosition="start"
                    onClick={() => void onImportFolderVideo(v.name)}
                  >
                    {importingKey === "file:" + v.name ? "Importing…" : "Import"}
                  </Button>
                </Box>
              ))}
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
}
