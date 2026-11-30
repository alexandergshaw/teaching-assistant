"use client";

import Box from "@mui/material/Box";
import { Button, Checkbox } from "@mui/material";
import type { RecordingFile } from "@/lib/recording-files";
import { groupRecordingFiles } from "@/lib/recording-file-groups";
import { formatRelative } from "@/app/utils/time";
import styles from "../../page.module.css";
import filesStyles from "./files.module.css";
import { FileRow, type FileRowSharedProps } from "./FileRow";

// Extracted structurally out of FilesTab.tsx (which was at 999 of this
// repo's 1000-line ceiling) - a pure move of the row-rendering block
// (grouped / ungrouped / flat), not a behaviour change. See
// docs/DEV_LOOP.md's ceiling rule and buildModuleCardProps.ts /
// ModuleCard.tsx for the shared-props idiom this mirrors: FileRow.tsx's own
// header comment used to warn that `previewTriggerRef` was "ONE ref shared
// by THREE <FileRow> render sites, so a dropped prop at any of them -
// present or future - would compile clean and silently restore focus to
// whatever a PREVIOUS open captured." Collapsing the three duplicated prop
// lists into one `fileRowProps` object (built once in FilesTab.tsx, spread
// here at all three sites) makes that class of drift structurally
// impossible instead of type-system-enforced one prop at a time.
export interface FileListProps {
  /** The full (unfiltered) file list - only its length is read, to decide
   * the "No files yet" empty state vs. "No files match your search". */
  files: RecordingFile[];
  /** The filtered + sorted list actually rendered. */
  shown: RecordingFile[];
  groupBy: "flat" | "grouped";
  allShownSelected: boolean;
  onToggleSelectAll: () => void;
  onOpenWorkflow?: (workflowId: string) => void;
  /** Forwarded to the table wrapper's own ref callback - FilesTab.tsx uses
   * this as `filesTableFallbackRef`, a focus-restoration fallback for
   * FilePreviewModal (docs/modal-focus-restoration-acceptance-criteria.md).
   * A callback ref (not a RefObject) for the same reason FilterToolbar.tsx's
   * `containerRef` is: `RefObject<HTMLElement | null>` is not assignable to
   * a `<div>`'s `Ref<HTMLDivElement>`. */
  listRef: (el: HTMLElement | null) => void;
  /** Every prop `<FileRow>` needs EXCEPT `file` itself - identical at all
   * three render sites below. */
  fileRowProps: FileRowSharedProps;
}

export function FileList({
  files,
  shown,
  groupBy,
  allShownSelected,
  onToggleSelectAll,
  onOpenWorkflow,
  listRef,
  fileRowProps,
}: FileListProps) {
  if (files.length === 0) {
    return (
      <Box className={styles.emptyState}>
        No files yet. Record one on the Recording tab or upload files here.
      </Box>
    );
  }

  return (
    <Box
      ref={(el: HTMLDivElement | null) => listRef(el)}
      tabIndex={-1}
      className={styles.libTable}
    >
      <Box className={styles.libHead}>
        <Box style={{ display: "grid", alignItems: "center", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
          <Checkbox
            size="small"
            checked={allShownSelected}
            onChange={onToggleSelectAll}
            disabled={shown.length === 0}
            aria-label="Select all files"
          />
        </Box>
        <Box>Kind</Box>
        <Box>Type</Box>
        <Box>Name</Box>
        <Box>Length</Box>
        <Box>Size</Box>
        <Box>Added</Box>
        <Box>Actions</Box>
      </Box>

      {shown.length === 0 ? (
        <Box className={filesStyles.noMatchState}>
          No files match your search.
        </Box>
      ) : groupBy === "grouped" ? (
        <>
          {(() => {
            const grouped = groupRecordingFiles(shown);
            return (
              <>
                {grouped.groups.map((group) => (
                  <Box key={group.key}>
                    <Box className={filesStyles.groupHeader}>
                      <Box style={{ minWidth: 0 }}>
                        <Box className={filesStyles.groupHeaderName}>
                          {group.workflowName || "Workflow run"}
                        </Box>
                        <Box className={filesStyles.groupHeaderMeta}>
                          {group.files.length} file{group.files.length === 1 ? "" : "s"} {formatRelative(group.newest)}
                        </Box>
                      </Box>
                      {group.workflowId && onOpenWorkflow && (
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={() => onOpenWorkflow(group.workflowId!)}
                        >
                          Open workflow
                        </Button>
                      )}
                    </Box>
                    {group.files.map((file) => (
                      <FileRow key={file.id} file={file} {...fileRowProps} />
                    ))}
                  </Box>
                ))}
                {grouped.ungrouped.length > 0 && (
                  <Box>
                    <Box className={filesStyles.otherFilesHeader}>
                      Other files
                    </Box>
                    {grouped.ungrouped.map((file) => (
                      <FileRow key={file.id} file={file} {...fileRowProps} />
                    ))}
                  </Box>
                )}
              </>
            );
          })()}
        </>
      ) : (
        shown.map((file) => (
          <FileRow key={file.id} file={file} {...fileRowProps} />
        ))
      )}
    </Box>
  );
}
