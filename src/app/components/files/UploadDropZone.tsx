"use client";

import Box from "@mui/material/Box";
import { useState } from "react";
import { LoadingSpinner } from "../ui/AppLoading";
import styles from "./files.module.css";

interface UploadDropZoneProps {
  uploads: Array<{ name: string; status: "uploading" | "done" | "error"; error?: string }>;
  onDrop: (files: FileList | null) => void;
  fileCount: number;
}

export function UploadDropZone({ uploads, onDrop, fileCount }: UploadDropZoneProps) {
  const [dragging, setDragging] = useState(false);

  return (
    <Box className={styles.uploadSection}>
      <Box
        className={styles.dropZone}
        data-dragging={dragging}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          onDrop(event.dataTransfer.files);
        }}
      >
        <Box component="span" className={styles.dropTitle}>Drop files here</Box>
        <Box component="span" className={styles.dropHint}>Add files to your library.</Box>
      </Box>

      {uploads.length > 0 && (
        <Box component="ul" className={styles.uploadList} aria-label="Uploads" aria-live="polite">
          {uploads.map((row, idx) => (
            <Box component="li" key={idx} className={styles.uploadRow} data-status={row.status}>
              <Box component="span">{row.name}</Box>
              <Box component="span" className={styles.uploadStatus}>
                {row.status === "uploading" && <LoadingSpinner />}
                {row.status === "uploading" ? "Uploading…" : row.status === "done" ? "Uploaded" : row.error || "Upload failed"}
              </Box>
            </Box>
          ))}
        </Box>
      )}

      <Box className={styles.fileCount} role="status">
        {fileCount.toLocaleString("en-US")} file{fileCount === 1 ? "" : "s"}
      </Box>
    </Box>
  );
}
