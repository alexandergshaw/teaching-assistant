"use client";

import Box from "@mui/material/Box";
import { Button, TextField, MenuItem } from "@mui/material";
import type { CanvasModule } from "@/lib/canvas-modules";
import CoursePicker from "../CoursePicker";
import styles from "../../page.module.css";
import { bulkDeleteConfirmLabel } from "./bulkDeleteLabel";

interface BulkSelectionBarProps {
  selectedCount: number;
  onClearSelection: () => void;
  bulkAdd: boolean;
  onToggleBulkAdd: (open: boolean) => void;
  bulkModuleId: number | "";
  onBulkModuleSelect: (mId: number | "") => void;
  modules: CanvasModule[];
  modulesStatus: "idle" | "loading" | "ready" | "error";
  courseUrl: string;
  courseName: string;
  activeInstitution: string | null;
  onSelectCourse: (url: string) => void;
  onAddToModule: () => void;
  adding: boolean;
  bulkAddStatus: string;
  confirmBulkDelete: boolean;
  onDelete: () => void;
}

export function BulkSelectionBar({
  selectedCount,
  onClearSelection,
  bulkAdd,
  onToggleBulkAdd,
  bulkModuleId,
  onBulkModuleSelect,
  modules,
  modulesStatus,
  courseUrl,
  courseName,
  activeInstitution,
  onSelectCourse,
  onAddToModule,
  adding,
  bulkAddStatus,
  confirmBulkDelete,
  onDelete,
}: BulkSelectionBarProps) {
  return (
    <Box className={styles.bulkBar}>
      <Box className={styles.bulkBarHead}>
        <Box component="span" className={styles.bulkCount}>
          {selectedCount} file{selectedCount === 1 ? "" : "s"} selected
        </Box>
        <Button
          variant="outlined"
          size="small"
          color="inherit"
          onClick={onClearSelection}
        >
          Clear
        </Button>
      </Box>
      {!bulkAdd && (
        <Box className={styles.bulkRow}>
          <Box component="span" className={styles.bulkLabel}>Files</Box>
          <Box component="span" className={styles.bulkField}>
            <Button
              variant="outlined"
              size="small"
              onClick={() => {
                onToggleBulkAdd(true);
                if (courseUrl && modulesStatus === "idle") {
                  void onSelectCourse(courseUrl);
                }
              }}
            >
              Add to module…
            </Button>
          </Box>
          <Button
            variant="outlined"
            size="small"
            color="error"
            onClick={onDelete}
          >
            {bulkDeleteConfirmLabel(confirmBulkDelete, selectedCount)}
          </Button>
        </Box>
      )}
      {bulkAdd && (
        <Box className={styles.bulkRow} style={{ alignItems: "flex-start", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", justifyItems: "start", alignContent: "start" }}>
          {!activeInstitution ? (
            <Box className={styles.fieldHint}>
              Pick an institution in the top bar first.
            </Box>
          ) : (
            <>
              <CoursePicker
                activeInstitution={activeInstitution}
                courseUrl={courseUrl}
                onSelect={onSelectCourse}
                courseName={courseName}
              />
              {courseUrl && (
                <>
                  <TextField
                    select
                    value={bulkModuleId}
                    onChange={(e) => onBulkModuleSelect(e.target.value === "" ? "" : Number(e.target.value))}
                    placeholder="Choose a module…"
                    size="small"
                    sx={{ minWidth: 220, marginTop: 1 }}
                    disabled={modulesStatus !== "ready"}
                    aria-label="Module to add the files to"
                  >
                    {modulesStatus === "ready" && modules.length === 0 ? (
                      <MenuItem value="">No modules found</MenuItem>
                    ) : (
                      [
                        <MenuItem key="none" value="">
                          Choose a module…
                        </MenuItem>,
                        ...modules.map((m) => (
                          <MenuItem key={m.id} value={m.id}>
                            {m.name}
                          </MenuItem>
                        )),
                      ]
                    )}
                  </TextField>
                  <Box style={{ marginTop: "var(--space-2)", display: "grid", gap: "var(--space-2)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
                    <Button
                      variant="contained"
                      size="small"
                      onClick={onAddToModule}
                      disabled={adding || bulkModuleId === ""}
                    >
                      {adding ? `${bulkAddStatus || "Adding…"}` : "Add"}
                    </Button>
                    <Button
                      variant="outlined"
                      size="small"
                      onClick={() => {
                        onToggleBulkAdd(false);
                        onBulkModuleSelect("");
                      }}
                      disabled={adding}
                    >
                      Cancel
                    </Button>
                  </Box>
                </>
              )}
            </>
          )}
        </Box>
      )}
    </Box>
  );
}
