"use client";

import Box from "@mui/material/Box";
import { Button, Checkbox, TablePagination } from "@mui/material";
import { useMemo, useState } from "react";
import type { RecordingFile } from "@/lib/recording-files";
import { groupRecordingFiles } from "@/lib/recording-file-groups";
import { formatRelative } from "@/app/utils/time";
import styles from "../../page.module.css";
import filesStyles from "./files.module.css";
import { FileRow, type FileRowSharedProps } from "./FileRow";

const FILES_PER_PAGE = 25;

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
  const [requestedPage, setPage] = useState(0);
  const page = Math.min(requestedPage, Math.max(0, Math.ceil(shown.length / FILES_PER_PAGE) - 1));
  const orderedFiles = useMemo(() => {
    if (groupBy === "flat") return shown;
    const { groups, ungrouped } = groupRecordingFiles(shown);
    return groups.flatMap((group) => group.files).concat(ungrouped);
  }, [shown, groupBy]);
  const pageFiles = orderedFiles.slice(page * FILES_PER_PAGE, (page + 1) * FILES_PER_PAGE);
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
      className={`${styles.libTable} ${filesStyles.fileList}`}
    >
      {shown.length > FILES_PER_PAGE && (
        <TablePagination
          component="div"
          count={shown.length}
          rowsPerPage={FILES_PER_PAGE}
          rowsPerPageOptions={[]}
          page={page}
          onPageChange={(_, nextPage) => setPage(nextPage)}
        />
      )}
      <Box className={styles.libHead}>
        <Box component="label" style={{ display: "grid", alignItems: "center", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
          <Checkbox
            size="small"
            checked={allShownSelected}
            onChange={onToggleSelectAll}
            disabled={shown.length === 0}
            slotProps={{ input: { "aria-label": "Select all matching files" } }}
          />
          <Box component="span" className={filesStyles.allFilesLabel}>Select all matching files</Box>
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
            const grouped = groupRecordingFiles(pageFiles);
            return (
              <>
                {grouped.groups.map((group) => (
                  <Box key={group.key}>
                    <Box component="header" className={filesStyles.groupHeader}>
                      <Box component="h3" className={filesStyles.groupHeaderName}>
                        {group.workflowName || "Workflow run"}
                      </Box>
                      <Box className={filesStyles.groupHeaderMeta}>
                        <Box component="span">{group.files.length} file{group.files.length === 1 ? "" : "s"} on this page</Box>
                        <Box component="time" dateTime={group.newest}>{formatRelative(group.newest)}</Box>
                      </Box>
                      {group.workflowId && onOpenWorkflow && (
                        <Button
                          className={filesStyles.groupAction}
                          size="small"
                          variant="text"
                          aria-label={`Open workflow: ${group.workflowName || "Workflow run"}`}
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
                    <Box component="h3" className={filesStyles.otherFilesHeader}>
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
        pageFiles.map((file) => (
          <FileRow key={file.id} file={file} {...fileRowProps} />
        ))
      )}
    </Box>
  );
}
