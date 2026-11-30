"use client";

// Materials and LMS Exports column cells - ported verbatim from the
// row-expansion cards (formerly RowDetailFiles.tsx): zip uploads stored via
// Supabase storage, with download/replace/remove. Each cell shows a compact
// summary in the table and hosts the full (unchanged) card body in a small
// MUI Popover anchored to the cell's "Manage" affordance, matching the
// Columns-menu dropdown idiom.
import Box from "@mui/material/Box";
import { useRef, useState, type ReactNode } from "react";
import Button from "@mui/material/Button";
import Popover from "@mui/material/Popover";
import {
  setCourseMaterialsAction,
  removeCourseMaterialFileAction,
  appendCourseExportFileAction,
  removeCourseExportFileAction,
} from "@/app/actions";
import type { Course, CourseMaterialFile } from "@/lib/supabase/courses";
import { hasOnlyGeneratedExports } from "@/lib/courses-table-helpers";
import { useSupabase } from "@/context/SupabaseProvider";
import {
  uploadCourseZip,
  uploadCourseZipChunked,
  getCourseZipUrl,
  downloadCourseZipBlob,
  removeCourseZip,
  removeCourseZipObjects,
  courseZipObjectPaths,
} from "@/lib/course-files";
import styles from "../../page.module.css";
import tableStyles from "./CoursesTable.module.css";
import { TableCell as MuiTableCell } from "@mui/material";

export interface MaterialsCellProps {
  course: Course;
  onCourseUpdated: (course: Course) => void;
  setError: (message: string | null) => void;
  /** F3: the column's hamburger menu, rendered top-right of the display
   * (non-editing) cell only. Undefined renders nothing - purely additive. */
  menu?: ReactNode;
}

export function MaterialsCell({ course, onCourseUpdated, setError, menu }: MaterialsCellProps) {
  const { supabase, user } = useSupabase();
  const materialsUploadRef = useRef<HTMLInputElement>(null);
  const [uploadingMaterials, setUploadingMaterials] = useState(false);
  const [materialsRemoveConfirm, setMaterialsRemoveConfirm] = useState(false);
  const [removingMaterialFile, setRemovingMaterialFile] = useState<string | null>(null);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  const handleMaterialsUpload = async (file: File) => {
    if (file.size > 50 * 1024 * 1024) {
      setError("Zip is too large (max 50 MB).");
      return;
    }
    if (!user) {
      setError("You must be logged in.");
      return;
    }
    setUploadingMaterials(true);
    setError(null);
    try {
      const { path } = await uploadCourseZip(supabase, user.id, course.id, file, course.materialsZipPath ?? null);
      const r = await setCourseMaterialsAction(course.id, { materialsZipName: file.name, materialsZipPath: path, materialsZipSize: file.size });
      if ("error" in r) {
        setError(r.error);
        await removeCourseZip(supabase, path);
        return;
      }
      onCourseUpdated({ ...course, materialsZipName: file.name, materialsZipPath: path, materialsZipSize: file.size });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload the materials.");
    } finally {
      setUploadingMaterials(false);
    }
  };

  const handleRemoveMaterialFile = async (path: string) => {
    if (!user) {
      setError("You must be logged in.");
      return;
    }
    setRemovingMaterialFile(path);
    setError(null);
    try {
      await removeCourseZip(supabase, path);
      const r = await removeCourseMaterialFileAction(course.id, path);
      if (!("error" in r)) {
        onCourseUpdated({ ...course, materialsFiles: course.materialsFiles.filter((f) => f.path !== path) });
      } else {
        setError(r.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the file from the course materials.");
    } finally {
      setRemovingMaterialFile(null);
    }
  };

  const removeMaterials = async () => {
    if (!course.materialsZipPath) return;
    await removeCourseZip(supabase, course.materialsZipPath);
    const r = await setCourseMaterialsAction(course.id, { materialsZipName: null, materialsZipPath: null, materialsZipSize: null });
    if (!("error" in r)) {
      onCourseUpdated({ ...course, materialsZipName: null, materialsZipPath: null, materialsZipSize: null });
      setMaterialsRemoveConfirm(false);
    } else {
      setError(r.error);
    }
  };

  const downloadMaterials = async () => {
    try {
      const url = await getCourseZipUrl(supabase, course.materialsZipPath ?? "");
      const a = document.createElement("a");
      a.href = url;
      a.download = course.materialsZipName || "materials.zip";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download the materials.");
    }
  };

  const summary = course.materialsZipPath
    ? `${course.materialsZipName} - ${((course.materialsZipSize || 0) / 1048576).toFixed(1)} MB`
    : "Not set";

  return (
    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" style={{ minWidth: 190 }}>
      <Box className={`${tableStyles.stackXs} ${tableStyles.alignStart}`}>
        <Box component="span" className={course.materialsZipPath ? styles.courseResourceValue : styles.courseResourceEmpty}>{summary}</Box>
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
            <Box component="span" className={styles.courseResourceLabel}>Materials</Box>
          </Box>
          {!course.materialsZipPath ? (
            <>
              <Box component="span" className={styles.courseResourceEmpty}>Not set</Box>
              <Box className={styles.courseResourceActions}>
                <Button variant="outlined" size="small" loading={uploadingMaterials} loadingPosition="start" disabled={uploadingMaterials} onClick={() => materialsUploadRef.current?.click()}>
                  {uploadingMaterials ? "Uploading…" : "Upload zip"}
                </Button>
              </Box>
            </>
          ) : (
            <>
              <Box component="span" className={styles.courseResourceValue}>{course.materialsZipName} - {((course.materialsZipSize || 0) / 1048576).toFixed(1)} MB</Box>
              <Box className={styles.courseResourceActions}>
                <Button type="button" className={styles.linkButton} onClick={() => void downloadMaterials()}>
                  Download
                </Button>
                <Button type="button" className={styles.linkButton} loading={uploadingMaterials} loadingPosition="start" disabled={uploadingMaterials} onClick={() => materialsUploadRef.current?.click()}>
                  {uploadingMaterials ? "Uploading…" : "Replace"}
                </Button>
                <Button type="button" className={`${styles.linkButton} ${tableStyles.dangerLink}`} onClick={() => setMaterialsRemoveConfirm((v) => !v)}>
                  {materialsRemoveConfirm ? "Confirm" : "Remove"}
                </Button>
              </Box>
              {materialsRemoveConfirm && (
                <Box className={tableStyles.confirmRow}>
                  <Button variant="outlined" size="small" color="error" onClick={() => void removeMaterials()}>
                    Delete materials
                  </Button>
                  <Button variant="text" size="small" onClick={() => setMaterialsRemoveConfirm(false)}>
                    Cancel
                  </Button>
                </Box>
              )}
            </>
          )}
          <input
            ref={materialsUploadRef}
            type="file"
            accept=".zip,application/zip"
            className={tableStyles.hiddenInput}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleMaterialsUpload(f);
              e.target.value = "";
            }}
          />
          {course.materialsFiles.length > 0 && (
            <Box className={tableStyles.mt4}>
              {course.materialsFiles.map((f) => (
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
                      onClick={async () => {
                        try {
                          const url = await getCourseZipUrl(supabase, f.path);
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = f.name;
                          document.body.appendChild(a);
                          a.click();
                          document.body.removeChild(a);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : "Could not download the file.");
                        }
                      }}
                    >
                      Download
                    </Button>
                    <Button
                      type="button"
                      className={`${styles.linkButton} ${tableStyles.dangerLink}`}
                      disabled={removingMaterialFile === f.path}
                      onClick={() => void handleRemoveMaterialFile(f.path)}
                    >
                      {removingMaterialFile === f.path ? "Removing…" : "Remove"}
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

export interface LmsExportsCellProps {
  course: Course;
  onCourseUpdated: (course: Course) => void;
  setError: (message: string | null) => void;
  canLms: boolean;
  exportBusy: boolean;
  onExportFromLms: (course: Course) => void;
  /** F3: the column's hamburger menu, rendered top-right of the display
   * (non-editing) cell only. Undefined renders nothing - purely additive. */
  menu?: ReactNode;
}

export function LmsExportsCell({ course, onCourseUpdated, setError, canLms, exportBusy, onExportFromLms, menu }: LmsExportsCellProps) {
  const { supabase, user } = useSupabase();
  const [uploadingExport, setUploadingExport] = useState(false);
  const [exportRemoveConfirm, setExportRemoveConfirm] = useState<string | null>(null);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  const handleExportUpload = async (file: File) => {
    if (file.size > 100 * 1024 * 1024) {
      setError("Export is too large (max 100 MB).");
      return;
    }
    if (!user) {
      setError("You must be logged in.");
      return;
    }
    setUploadingExport(true);
    setError(null);
    try {
      const { path, parts } = await uploadCourseZipChunked(supabase, user.id, course.id, file);
      const r = await appendCourseExportFileAction(course.id, { name: file.name, path, size: file.size, ...(parts ? { parts } : {}) });
      if ("error" in r) {
        setError(r.error);
        await removeCourseZipObjects(supabase, parts ?? [path]);
        return;
      }
      const filtered = course.exportFiles.filter((f) => f.name !== file.name);
      onCourseUpdated({
        ...course,
        exportFiles: [...filtered, { name: file.name, path, size: file.size, addedAt: new Date().toISOString(), ...(parts ? { parts } : {}) }],
      });
      await removeCourseZipObjects(supabase, r.replacedPaths);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not upload the export.";
      if (/exceeded the maximum allowed size|payload too large|entity too large/i.test(message)) {
        setError("This export exceeds the storage upload limit. Raise \"Upload file size limit\" in Supabase Storage settings (currently the project default is 50 MB), then retry.");
      } else {
        setError(message);
      }
    } finally {
      setUploadingExport(false);
    }
  };

  const handleRemoveExportFile = async (file: CourseMaterialFile) => {
    if (!user) {
      setError("You must be logged in.");
      return;
    }
    try {
      await removeCourseZipObjects(supabase, courseZipObjectPaths(file));
      const r = await removeCourseExportFileAction(course.id, file.path);
      if (!("error" in r)) {
        onCourseUpdated({ ...course, exportFiles: course.exportFiles.filter((f) => f.path !== file.path) });
        setExportRemoveConfirm(null);
      } else {
        setError(r.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the export file.");
    }
  };

  const handleDownloadExportFile = async (file: CourseMaterialFile) => {
    try {
      if (file.parts && file.parts.length > 0) {
        const blob = await downloadCourseZipBlob(supabase, file);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return;
      }
      const url = await getCourseZipUrl(supabase, file.path);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download the file.");
    }
  };

  const openUploadPicker = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".imscc,.zip,application/zip";
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) void handleExportUpload(f);
    };
    input.click();
  };

  const summary = course.exportFiles.length > 0 ? `${course.exportFiles.length} file${course.exportFiles.length !== 1 ? "s" : ""}` : "Not set";
  // F3: hasOnlyGeneratedExports (courses-table-helpers.ts) already existed
  // to explain this exact gap (REGRESSION entry 196 AC3) but had zero
  // callers outside its own test - a course holding nothing but
  // app-generated cartridges read identically to one holding a real
  // instructor export, in the at-rest cell AND in canImport/
  // lmsRenderSourcesFor's own eligibility logic. Surfaced here, at rest, not
  // only two clicks deep in the popover - this is purely informational and
  // does not change canImport/latestSourceExportFile's own rule (never read
  // a generated file back in as course input).
  const onlyGenerated = hasOnlyGeneratedExports(course);

  return (
    <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" style={{ minWidth: 190 }}>
      <Box className={`${tableStyles.stackXs} ${tableStyles.alignStart}`}>
        <Box component="span" className={course.exportFiles.length > 0 ? styles.courseResourceValue : styles.courseResourceEmpty}>{summary}</Box>
        {onlyGenerated && (
          <Box component="span" className={tableStyles.metaCompact}>App-generated only - no instructor-provided export</Box>
        )}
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
            <Box component="span" className={styles.courseResourceLabel}>LMS Exports</Box>
            {course.exportFiles.length > 0 && (
              <Box component="span" className={tableStyles.exportCountMeta}>{course.exportFiles.length} file(s)</Box>
            )}
          </Box>
          {course.exportFiles.length === 0 ? (
            <>
              <Box component="span" className={styles.courseResourceEmpty}>No exports yet - Course Refresh saves its cartridge here, or upload an LMS export.</Box>
              <Box className={styles.courseResourceActions}>
                <Button variant="outlined" size="small" loading={uploadingExport} loadingPosition="start" disabled={uploadingExport} onClick={openUploadPicker}>
                  {uploadingExport ? "Uploading…" : "Upload export"}
                </Button>
                {canLms && (
                  <Button type="button" className={styles.linkButton} disabled={exportBusy} onClick={() => onExportFromLms(course)}>
                    {exportBusy ? "Exporting… (takes a minute)" : "Pull export from LMS"}
                  </Button>
                )}
              </Box>
            </>
          ) : (
            <>
              <Box className={tableStyles.mt2}>
                {course.exportFiles.map((f) => (
                  <Box key={f.path} className={tableStyles.fileListRow}>
                    <Box className={tableStyles.fileRowHead}>
                      <Box component="span" className={tableStyles.fileRowName}>
                        {f.name} - {(f.size / 1048576).toFixed(1)} MB
                      </Box>
                      <Box component="span" className={tableStyles.fileRowMeta}>
                        {new Date(f.addedAt).toLocaleDateString()}
                      </Box>
                    </Box>
                    {f.generated && (
                      <Box className={`${tableStyles.mt1} ${tableStyles.metaCompact}`}>
                        Generated by Course Build
                      </Box>
                    )}
                    <Box className={tableStyles.fileRowActions}>
                      <Button type="button" className={styles.linkButton} onClick={() => void handleDownloadExportFile(f)}>
                        Download
                      </Button>
                      <Button
                        type="button"
                        className={`${styles.linkButton} ${tableStyles.dangerLink}`}
                        onClick={() => setExportRemoveConfirm(exportRemoveConfirm === f.path ? null : f.path)}
                      >
                        {exportRemoveConfirm === f.path ? "Confirm" : "Remove"}
                      </Button>
                    </Box>
                    {exportRemoveConfirm === f.path && (
                      <Box className={tableStyles.confirmRow}>
                        <Button variant="outlined" size="small" color="error" onClick={() => void handleRemoveExportFile(f)}>
                          Delete export
                        </Button>
                        <Button variant="text" size="small" onClick={() => setExportRemoveConfirm(null)}>
                          Cancel
                        </Button>
                      </Box>
                    )}
                  </Box>
                ))}
              </Box>
              <Box className={`${styles.courseResourceActions} ${tableStyles.mt3}`}>
                <Button variant="outlined" size="small" loading={uploadingExport} loadingPosition="start" disabled={uploadingExport} onClick={openUploadPicker}>
                  {uploadingExport ? "Uploading…" : "Upload export"}
                </Button>
                {canLms && (
                  <Button type="button" className={styles.linkButton} disabled={exportBusy} onClick={() => onExportFromLms(course)}>
                    {exportBusy ? "Exporting… (takes a minute)" : "Pull export from LMS"}
                  </Button>
                )}
              </Box>
            </>
          )}
        </Box>
      </Popover>
      {menu && <Box component="span" className={tableStyles.cellMenu}>{menu}</Box>}
    </MuiTableCell>
  );
}
