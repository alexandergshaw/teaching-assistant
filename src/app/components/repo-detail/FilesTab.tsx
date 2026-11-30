"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import dynamic from "next/dynamic";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import CircularProgress from "@mui/material/CircularProgress";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Autocomplete from "@mui/material/Autocomplete";
import PublishToCanvasPage from "../PublishToCanvasPage";
import CopilotChatPanel from "../CopilotChatPanel";
import { submitOnEnter } from "../ui/submitOnEnter";
import type { RepoTreeEntry } from "@/lib/github";
import type { useFilesTab } from "./useFilesTab";
import styles from "../../page.module.css";

// Monaco (the VS Code editor) is client-only; load it lazily with SSR disabled.
const MonacoFileEditor = dynamic(() => import("../MonacoFileEditor"), {
  ssr: false,
  loading: () => (
    <Box role="status" aria-live="polite" style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-2)", padding: "var(--space-4)", fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>
      <Box component="span"
        style={{
          width: 16,
          height: 16,
          borderRadius: "var(--radius-round)",
          border: "2px solid color-mix(in srgb, var(--accent) 20%, transparent 80%)",
          borderTopColor: "var(--accent-ink)",
          animation: "ta-spin 0.8s linear infinite",
        }}
      />
      Loading editor…
    </Box>
  ),
});

type FilesTabState = ReturnType<typeof useFilesTab>;

export function FilesTab({ branch, files }: { branch: string; files: FilesTabState }) {
  const {
    treeState,
    filter,
    setFilter,
    collapsedDirs,
    treeWidth,
    startTreeResize,
    selectedPath,
    setSelectedPath,
    fileContent,
    editContent,
    setEditContent,
    fileState,
    commitMessage,
    setCommitMessage,
    committing,
    commitMsg,
    showNewFile,
    setShowNewFile,
    newFilePath,
    setNewFilePath,
    newFileDest,
    setNewFileDest,
    newFileContent,
    setNewFileContent,
    newFileMsg,
    setNewFileMsg,
    creatingFile,
    newFileError,
    setNewFileError,
    showNewFolder,
    setShowNewFolder,
    newFolderPath,
    setNewFolderPath,
    newFolderDest,
    setNewFolderDest,
    newFolderMsg,
    setNewFolderMsg,
    creatingFolder,
    newFolderError,
    setNewFolderError,
    bulkFolders,
    setBulkFolders,
    folderStart,
    setFolderStart,
    folderCount,
    setFolderCount,
    newFolderResult,
    setNewFolderResult,
    selectedPaths,
    bulkBusy,
    bulkMsg,
    showMove,
    setShowMove,
    moveDest,
    setMoveDest,
    handleCommit,
    handleCreateFile,
    handleCreateFolder,
    toggleSelected,
    toggleCollapsedDir,
    collapseAllDirs,
    expandAllDirs,
    handleBulkDelete,
    handleBulkMove,
    clearSelection,
    folderOptions,
    collapseActive,
    entryList,
    allEntriesSelected,
    someEntriesSelected,
    toggleSelectAll,
  } = files;

  return (
    <>
      {showNewFile && (
        <Box className={`${styles.ghPanel} ${styles.ghPanelStack}`} style={{ marginTop: "var(--space-2)" }}>
          <Autocomplete
            freeSolo
            options={folderOptions}
            inputValue={newFileDest}
            onInputChange={(_, v) => setNewFileDest(v)}
            renderInput={(params) => <TextField {...params} label="Destination folder (optional)" size="small" placeholder="empty = repo root" />}
            sx={{ "& .MuiInputBase-input": { fontFamily: "monospace", fontSize: "var(--font-size-sm)" } }}
          />
          <TextField
            size="small"
            fullWidth
            placeholder="File name or path, e.g. new.ts (relative to destination)"
            value={newFilePath}
            onChange={(e) => setNewFilePath(e.target.value)}
            disabled={creatingFile}
            sx={{ "& input": { fontFamily: "monospace", fontSize: "var(--font-size-sm)" } }}
          />
          <TextField
            multiline
            minRows={6}
            fullWidth
            placeholder="File contents (optional)"
            value={newFileContent}
            onChange={(e) => setNewFileContent(e.target.value)}
            disabled={creatingFile}
            sx={{ "& textarea": { fontFamily: "monospace", fontSize: "var(--font-size-sm)" } }}
          />
          <TextField
            size="small"
            fullWidth
            placeholder="Commit message (optional)"
            value={newFileMsg}
            onChange={(e) => setNewFileMsg(e.target.value)}
            onKeyDown={submitOnEnter(handleCreateFile)}
            disabled={creatingFile}
          />
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)" }}>
            <Button variant="contained" size="small" disabled={creatingFile || !newFilePath.trim()} onClick={handleCreateFile}>
              {creatingFile ? "Creating…" : `Create file on ${branch}`}
            </Button>
            <Button variant="text" size="small" onClick={() => setShowNewFile(false)}>
              Cancel
            </Button>
          </Box>
          {newFileError && <Typography component="p" variant="inherit" className={styles.error}>{newFileError}</Typography>}
        </Box>
      )}

      {showNewFolder && (
        <Box className={`${styles.ghPanel} ${styles.ghPanelStack}`} style={{ marginTop: "var(--space-2)" }}>
          <FormControlLabel
            control={<Checkbox size="small" checked={bulkFolders} onChange={(e) => { setBulkFolders(e.target.checked); setNewFolderError(null); setNewFolderResult(null); }} />}
            label="Create multiple folders"
          />
          <Autocomplete
            freeSolo
            options={folderOptions}
            inputValue={newFolderDest}
            onInputChange={(_, v) => setNewFolderDest(v)}
            renderInput={(params) => <TextField {...params} label="Destination folder (optional)" size="small" placeholder="empty = repo root" />}
            sx={{ "& .MuiInputBase-input": { fontFamily: "monospace", fontSize: "var(--font-size-sm)" } }}
          />
          <TextField
            size="small"
            fullWidth
            placeholder={bulkFolders ? "Name pattern, e.g. Module {n}" : "Folder path, e.g. docs/guides"}
            value={newFolderPath}
            onChange={(e) => setNewFolderPath(e.target.value)}
            onKeyDown={submitOnEnter(handleCreateFolder)}
            disabled={creatingFolder}
            sx={{ "& input": { fontFamily: "monospace", fontSize: "var(--font-size-sm)" } }}
          />
          {bulkFolders && (
            <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignContent: "start" }}>
              <TextField
                size="small"
                type="number"
                label="Start"
                value={folderStart}
                onChange={(e) => setFolderStart(e.target.value)}
                disabled={creatingFolder}
                sx={{ width: 120 }}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                size="small"
                type="number"
                label="Count"
                value={folderCount}
                onChange={(e) => setFolderCount(e.target.value)}
                disabled={creatingFolder}
                sx={{ width: 120 }}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            </Box>
          )}
          <TextField
            size="small"
            fullWidth
            placeholder="Commit message (optional)"
            value={newFolderMsg}
            onChange={(e) => setNewFolderMsg(e.target.value)}
            onKeyDown={submitOnEnter(handleCreateFolder)}
            disabled={creatingFolder}
          />
          <Typography component="p" variant="inherit" className={styles.fieldHint}>
            {bulkFolders
              ? "Use {n} in the pattern for the number (otherwise it is appended). Each folder gets a .gitkeep since Git does not track empty folders."
              : "Git does not track empty folders, so a .gitkeep file is added inside the new folder."}
          </Typography>
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)" }}>
            <Button variant="contained" size="small" disabled={creatingFolder || !newFolderPath.trim()} onClick={handleCreateFolder}>
              {creatingFolder ? "Creating…" : bulkFolders ? `Create folders on ${branch}` : `Create folder on ${branch}`}
            </Button>
            <Button variant="text" size="small" onClick={() => setShowNewFolder(false)}>
              Cancel
            </Button>
          </Box>
          {newFolderError && <Typography component="p" variant="inherit" className={styles.error}>{newFolderError}</Typography>}
          {newFolderResult && <Typography component="p" variant="inherit" className={styles.fieldHint}>{newFolderResult}</Typography>}
        </Box>
      )}

      {selectedPaths.size > 0 && (
        <Box className={`${styles.ghPanel} ${styles.ghPanelStack}`} style={{ marginTop: "var(--space-2)" }}>
          <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", alignContent: "start" }}>
            <Box component="span" style={{ fontSize: "var(--font-size-md)", fontWeight: 500 }}>{selectedPaths.size} selected</Box>
            <Button variant="outlined" size="small" color="error" disabled={bulkBusy} onClick={handleBulkDelete}>
              {bulkBusy ? "Working…" : "Delete"}
            </Button>
            <Button variant="outlined" size="small" disabled={bulkBusy} onClick={() => setShowMove((v) => !v)}>
              {showMove ? "Cancel move" : "Move to…"}
            </Button>
            <Button variant="text" size="small" onClick={clearSelection}>
              Clear
            </Button>
          </Box>
          {showMove && (
            <Box style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 16rem), 1fr))", gap: "var(--space-2)", alignItems: "center" }}>
              <Autocomplete
                freeSolo
                options={folderOptions}
                inputValue={moveDest}
                onInputChange={(_, v) => setMoveDest(v)}
                renderInput={(params) => <TextField {...params} label="Destination folder" size="small" placeholder="e.g. src/components (empty = repo root)" />}
                sx={{ minWidth: 0, "& .MuiInputBase-input": { fontFamily: "monospace", fontSize: "var(--font-size-sm)" } }}
              />
              <Button variant="contained" size="small" disabled={bulkBusy} onClick={handleBulkMove}>
                {bulkBusy ? "Moving…" : `Move ${selectedPaths.size} to ${moveDest.trim() ? moveDest.trim() : "root"}`}
              </Button>
            </Box>
          )}
          {bulkMsg && (
            <Typography component="p" variant="inherit" className={bulkMsg.kind === "error" ? styles.error : styles.fieldHint} style={{ margin: 0 }}>
              {bulkMsg.text}
            </Typography>
          )}
        </Box>
      )}

      <Box className={styles.ghSplit}>
        <Box className={`${styles.ghPanel} ${styles.ghSplitTree}`} style={{ width: treeWidth }}>
          <Box className={styles.ghPanelHead} style={{ marginBottom: "var(--space-2)" }}>
            <FormLabel className={styles.panelTitle}>Files</FormLabel>
            <Box className={styles.ghPanelHeadRight}>
              <Button
                variant="text"
                size="small"
                onClick={() => { setShowNewFile((v) => !v); setShowNewFolder(false); setNewFileError(null); if (!showNewFile) { setNewFileDest(""); } }}
              >
                {showNewFile ? "Cancel" : "New file"}
              </Button>
              <Button
                variant="text"
                size="small"
                onClick={() => { setShowNewFolder((v) => !v); setShowNewFile(false); setNewFolderError(null); setNewFolderResult(null); if (!showNewFolder) { setNewFolderDest(""); } }}
              >
                {showNewFolder ? "Cancel" : "New folder"}
              </Button>
            </Box>
          </Box>
          <TextField
            size="small"
            fullWidth
            placeholder="Filter files"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            disabled={treeState === "loading"}
          />
          {treeState === "ready" && entryList.length > 0 && (
            <>
              <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)", marginTop: "var(--space-2)" }}>
                <Button
                  variant="text"
                  size="small"
                  disabled={!collapseActive}
                  onClick={collapseAllDirs}
                  title={collapseActive ? "" : "Clear the search to fold folders"}
                >
                  Collapse all
                </Button>
                <Button
                  variant="text"
                  size="small"
                  disabled={!collapseActive || collapsedDirs.size === 0}
                  onClick={expandAllDirs}
                  title={collapseActive ? "" : "Clear the search to fold folders"}
                >
                  Expand all
                </Button>
              </Box>
              <FormControlLabel
                sx={{ marginTop: "var(--space-1)", marginLeft: "calc(var(--space-1) * -1)" }}
                control={
                  <Checkbox
                    size="small"
                    checked={allEntriesSelected}
                    indeterminate={someEntriesSelected && !allEntriesSelected}
                    onChange={toggleSelectAll}
                    sx={{ padding: "var(--space-1)" }}
                  />
                }
                label={
                  <Box component="span" className={styles.ghMeta}>
                    {allEntriesSelected ? "Deselect all" : "Select all"}
                    {filter.trim() ? " (filtered)" : ""} · {entryList.length}
                  </Box>
                }
              />
            </>
          )}
          <Box className={styles.ghTreeList}>
            {treeState === "loading" && (
              <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", justifyContent: "center", gap: "var(--space-2)", padding: "var(--space-4)" }} role="status" aria-live="polite">
                <CircularProgress size={24} />
                <Box component="span" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>Loading files…</Box>
              </Box>
            )}
            {treeState === "error" && <Typography component="p" variant="inherit" className={styles.error}>Failed to load files</Typography>}
            {treeState === "ready" &&
              entryList.map((entry: RepoTreeEntry) => {
                const depth = entry.path.split("/").length - 1;
                const name = entry.path.split("/").pop() || entry.path;
                const indent = depth * 14 + 8;
                const isCollapsed = collapsedDirs.has(entry.path);
                return (
                  <Box
                    key={entry.path}
                    style={{
                      display: "grid", gridAutoFlow: "column", alignContent: "start",
                      alignItems: "center",
                      gap: "var(--space-1)",
                      backgroundColor: selectedPath === entry.path ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "transparent",
                    }}
                  >
                    <Checkbox
                      size="small"
                      checked={selectedPaths.has(entry.path)}
                      onChange={() => toggleSelected(entry.path)}
                      sx={{ padding: "var(--space-1)" }}
                    />
                    {entry.type === "blob" ? (
                      <>
                        <Box style={{ width: 24, display: "grid", gridAutoFlow: "column", alignContent: "start", justifyContent: "center" }} />
                        <Button
                          variant="text"
                          onClick={() => setSelectedPath(entry.path)}
                          title={entry.path}
                          sx={{
                            justifyContent: "flex-start",
                            textTransform: "none",
                            flex: 1,
                            minWidth: 0,
                            fontFamily: "monospace",
                            fontSize: "var(--font-size-sm)",
                            pl: `${indent}px`,
                          }}
                        >
                          <Box component="span" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", width: "100%", textAlign: "left" }}>
                            {name}
                          </Box>
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleCollapsedDir(entry.path);
                          }}
                          aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${name}`}
                          style={{
                            width: 24,
                            height: 24,
                            padding: 0,
                            border: "none",
                            background: "transparent",
                            cursor: "pointer",
                            display: "grid", gridAutoFlow: "column", alignContent: "start",
                            alignItems: "center",
                            justifyContent: "center",
                            color: "var(--text-secondary)",
                            fontSize: "var(--font-size-xs)",
                            lineHeight: "1em",
                          }}
                        >
                          {isCollapsed ? "▸" : "▾"}
                        </Button>
                        <Button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleCollapsedDir(entry.path);
                          }}
                          title={entry.path}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            fontFamily: "monospace",
                            fontSize: "var(--font-size-sm)",
                            fontWeight: 600,
                            color: "var(--text-secondary)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            padding: "var(--space-1) var(--space-2)",
                            paddingLeft: `${indent}px`,
                            border: "none",
                            background: "transparent",
                            cursor: "pointer",
                            textAlign: "left",
                          }}
                        >
                          {name}/
                        </Button>
                      </>
                    )}
                  </Box>
                );
              })}
          </Box>
        </Box>

        <Box
          className={styles.ghSplitDivider}
          role="separator"
          aria-orientation="vertical"
          title="Drag to resize the file list"
          onPointerDown={startTreeResize}
        />

        <Box style={{ minWidth: 0, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 350px), 1fr))", gap: "var(--space-3)", alignItems: "start" }}>
          <Box className={styles.ghPanel} style={{ minWidth: 0 }}>
          {!selectedPath ? (
            <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>Select a file to view and edit it.</Typography>
          ) : (
            <>
              <Typography component="p" variant="inherit" className={`${styles.ghMeta} ${styles.ghMetaMono}`} style={{ marginTop: 0, marginBottom: "var(--space-2)" }}>
                {selectedPath}
              </Typography>
              {fileState === "loading" ? (
                <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", justifyContent: "center", gap: "var(--space-2)", padding: "var(--space-4)" }} role="status" aria-live="polite">
                  <CircularProgress size={24} />
                  <Box component="span" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>Loading file…</Box>
                </Box>
              ) : (
                <>
                  <MonacoFileEditor
                    path={selectedPath}
                    value={editContent}
                    onChange={setEditContent}
                    height="60vh"
                  />
                  <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "flex-end", marginTop: "var(--space-3)", alignContent: "start" }}>
                    <TextField
                      size="small"
                      fullWidth
                      placeholder="Commit message"
                      value={commitMessage}
                      onChange={(e) => setCommitMessage(e.target.value)}
                      onKeyDown={submitOnEnter(handleCommit)}
                      disabled={committing}
                      sx={{ flex: "1 1 200px" }}
                    />
                    <Button
                      variant="contained"
                      size="small"
                      disabled={committing || !commitMessage.trim() || editContent === fileContent}
                      onClick={handleCommit}
                    >
                      {committing ? "Committing…" : `Commit to ${branch}`}
                    </Button>
                  </Box>
                  {commitMsg && (
                    <Typography component="p" variant="inherit" style={{ marginTop: "var(--space-2)", fontSize: "var(--font-size-md)", color: commitMsg.startsWith("Committed") ? "var(--success)" : "var(--danger)" }}>
                      {commitMsg}
                    </Typography>
                  )}
                  <Box style={{ marginTop: "var(--space-3)" }}>
                    <PublishToCanvasPage filePath={selectedPath} content={editContent} />
                  </Box>
                </>
              )}
            </>
          )}
          </Box>
          {selectedPath && (
            <Box style={{ minWidth: 0 }}>
              <CopilotChatPanel filePath={selectedPath} fileContent={editContent} />
            </Box>
          )}
        </Box>
      </Box>
    </>
  );
}
