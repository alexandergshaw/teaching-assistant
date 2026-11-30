"use client";

// Misc files column cell: arbitrary per-course supporting files, stored in
// Supabase Storage (not Google Drive - explicitly ruled out). Modelled on
// MaterialsCell's per-file list (FilesCell.tsx): a compact count summary in
// the table plus a "Manage" Popover hosting an upload control and the
// per-file Download/Remove list. Unlike materials (zip-only) or LMS exports
// (.imscc/.zip), misc files accept any file type - no `accept` filter -
// since the column is a catch-all for supporting files (this is also where
// Group D's sample Castletop for its CSV generator will live).
import Box from "@mui/material/Box";
import { useRef, useState, type ReactNode } from "react";
import Button from "@mui/material/Button";
import Popover from "@mui/material/Popover";
import { appendCourseMiscFileAction, removeCourseMiscFileAction } from "@/app/actions";
import type { Course } from "@/lib/supabase/courses";
import { useSupabase } from "@/context/SupabaseProvider";
import { storageExtFromFileName } from "@/lib/courses-tab-helpers";
import { uploadCourseFile, getCourseZipUrl, removeCourseZip } from "@/lib/course-files";
import styles from "../../page.module.css";
import tableStyles from "./CoursesTable.module.css";
import { TableCell as MuiTableCell } from "@mui/material";

export interface MiscFilesCellProps {
  course: Course;
  onCourseUpdated: (course: Course) => void;
  setError: (message: string | null) => void;
  /** F3: the column's hamburger menu, rendered top-right of the display
   * (non-editing) cell only. Undefined renders nothing - purely additive. */
  menu?: ReactNode;
}

export function MiscFilesCell({ course, onCourseUpdated, setError, menu }: MiscFilesCellProps) {
  const { supabase, user } = useSupabase();
  const uploadRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [removingPath, setRemovingPath] = useState<string | null>(null);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  const handleUpload = async (file: File) => {
    if (file.size > 50 * 1024 * 1024) {
      setError("File is too large (max 50 MB).");
      return;
    }
    if (!user) {
      setError("You must be logged in.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const ext = storageExtFromFileName(file.name);
      const { path } = await uploadCourseFile(supabase, user.id, course.id, file, ext, file.type || "application/octet-stream");
      const r = await appendCourseMiscFileAction(course.id, { name: file.name, path, size: file.size });
      if ("error" in r) {
        setError(r.error);
        await removeCourseZip(supabase, path);
        return;
      }
      if (r.replacedPath) {
        await removeCourseZip(supabase, r.replacedPath);
      }
      const filtered = course.miscFiles.filter((f) => f.name !== file.name);
      onCourseUpdated({
        ...course,
        miscFiles: [...filtered, { name: file.name, path, size: file.size, addedAt: new Date().toISOString() }],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload the file.");
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveFile = async (path: string) => {
    if (!user) {
      setError("You must be logged in.");
      return;
    }
    setRemovingPath(path);
    setError(null);
    try {
      await removeCourseZip(supabase, path);
      const r = await removeCourseMiscFileAction(course.id, path);
      if (!("error" in r)) {
        onCourseUpdated({ ...course, miscFiles: course.miscFiles.filter((f) => f.path !== path) });
      } else {
        setError(r.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the file.");
    } finally {
      setRemovingPath(null);
    }
  };

  const handleDownloadFile = async (path: string, name: string) => {
    try {
      const url = await getCourseZipUrl(supabase, path);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download the file.");
    }
  };

  const count = course.miscFiles.length;
  const summary = count > 0 ? `${count} file${count !== 1 ? "s" : ""}` : "None";

  return (
    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" style={{ minWidth: 190 }}>
      <Box className={`${tableStyles.stackXs} ${tableStyles.alignStart}`}>
        <Box component="span" className={count > 0 ? styles.courseResourceValue : styles.courseResourceEmpty}>{summary}</Box>
        <Button type="button" className={styles.linkButton} onClick={(e) => setAnchorEl(e.currentTarget)}>
          Manage
        </Button>
      </Box>
      <Popover
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
      >
        <Box className={tableStyles.popoverBody}>
          <Box className={styles.courseResourceHead}>
            <Box component="span" className={styles.courseResourceLabel}>Misc files</Box>
          </Box>

          <Box className={styles.courseResourceActions}>
            <Button variant="outlined" size="small" loading={uploading} loadingPosition="start" disabled={uploading} onClick={() => uploadRef.current?.click()}>
              {uploading ? "Uploading…" : "Upload a file"}
            </Button>
          </Box>
          <input
            ref={uploadRef}
            type="file"
            className={tableStyles.hiddenInput}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUpload(f);
              e.target.value = "";
            }}
          />

          {course.miscFiles.length === 0 ? (
            <Box component="span" className={`${styles.courseResourceEmpty} ${tableStyles.mt2}`} style={{ display: "block" }}>
              No files yet.
            </Box>
          ) : (
            <Box className={tableStyles.mt4}>
              {course.miscFiles.map((f) => (
                <Box key={f.path} className={tableStyles.fileListRow}>
                  <Box className={tableStyles.fileRowHead}>
                    <Box component="span" className={tableStyles.fileRowName}>
                      {f.name} - {(f.size / 1048576).toFixed(1)} MB
                    </Box>
                    <Box component="span" className={tableStyles.fileRowMeta}>
                      {new Date(f.addedAt).toLocaleDateString()}
                    </Box>
                  </Box>
                  <Box className={tableStyles.fileRowActions}>
                    <Button
                      type="button"
                      className={styles.linkButton}
                      onClick={() => void handleDownloadFile(f.path, f.name)}
                    >
                      Download
                    </Button>
                    <Button
                      type="button"
                      className={`${styles.linkButton} ${tableStyles.dangerLink}`}
                      disabled={removingPath === f.path}
                      onClick={() => void handleRemoveFile(f.path)}
                    >
                      {removingPath === f.path ? "Removing…" : "Remove"}
                    </Button>
                  </Box>
                </Box>
              ))}
            </Box>
          )}
        </Box>
      </Popover>
      {menu && <Box component="span" className={tableStyles.cellMenu}>{menu}</Box>}
    </MuiTableCell>
  );
}
