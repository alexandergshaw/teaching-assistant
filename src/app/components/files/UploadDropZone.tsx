"use client";

import Box from "@mui/material/Box";
import styles from "../../page.module.css";

interface UploadDropZoneProps {
  uploads: Array<{ name: string; status: "uploading" | "done" | "error"; error?: string }>;
  onDrop: (files: FileList | null) => void;
  fileCount: number;
}

export function UploadDropZone({ uploads, onDrop, fileCount }: UploadDropZoneProps) {
  return (
    <>
      <Box onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onDrop(e.dataTransfer.files); }} className={styles.ccDrop}>
        <Box component="span" className={styles.ccHint}>Drop files here to add them to your library.</Box>
      </Box>

      {uploads.length > 0 && (
        <Box style={{ display: "grid", gap: "var(--space-1)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
          {uploads.map((row, idx) => (
            <Box component="span" key={idx} className={styles.ccHint} style={{ color: row.status === "error" ? "var(--danger)" : undefined }}>
              {row.name}: {row.status === "uploading" ? "uploading…" : row.status === "done" ? "uploaded" : `failed (${row.error})`}
            </Box>
          ))}
        </Box>
      )}

      <Box style={{ display: "grid", alignItems: "center", gap: "var(--space-2)", marginBottom: "var(--space-3)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
        <Box component="span" className={styles.fieldHint} style={{ margin: 0, whiteSpace: "nowrap" }}>
          {fileCount} file{fileCount === 1 ? "" : "s"}
        </Box>
      </Box>
    </>
  );
}
