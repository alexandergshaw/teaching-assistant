"use client";

// The "Assignment folder to grade" picker, relocated from the stacked controls
// panel into the sticky working header (docs/repo-grades-module-picker-header-
// scope.md). It is a browser-safe leaf: it owns no state - every value and the
// change handler come in as props from index.tsx, bound to the same
// `currentSelectedFolder` / `handleFolderChange` the control always used, so
// persistence (ta-repo-grades-folder) is unchanged. The hints travel with the
// control: the empty-scan hint and the role="alert" drop notice, which now sit
// on the header's full-width trailing line (.headerFullRow) under the control
// row rather than stacked under the select, so the select stays on the band.
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { ALL_FOLDERS, describeFolderOption, type FolderOption } from "./repoGradesFolderSelection";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import { MenuItem, Select } from "@mui/material";
import pageStyles from "../../page.module.css";
import styles from "./repo-grades.module.css";

export interface RepoGradesFolderPickerProps {
  folderOptions: FolderOption[];
  folderCensus: { scannedRepos: number; unknownRepos: number };
  selectedFolder: string;
  onSelectedFolderChange: (value: string) => void;
  folderDropNotice: string | null;
}

export default function RepoGradesFolderPicker({
  folderOptions,
  folderCensus,
  selectedFolder,
  onSelectedFolderChange,
  folderDropNotice,
}: RepoGradesFolderPickerProps) {
  const selected = folderOptions.find(({ folder }) => folder === selectedFolder);
  const caption = selected ? describeFolderOption(selected, folderCensus).trimStart() : "All folders";

  return (
    <>
      <Box className={styles.headerField}>
        <FormControl fullWidth size="small" variant="standard">
          <InputLabel id="repo-grades-folder-label" htmlFor="repo-grades-folder" shrink>
            Assignment folder to grade
          </InputLabel>
          <Select
            id="repo-grades-folder"
            labelId="repo-grades-folder-label"
            value={selectedFolder}
            renderValue={() => caption}
            onChange={(e) => onSelectedFolderChange(e.target.value)}
            SelectDisplayProps={{ style: { whiteSpace: "normal", textOverflow: "clip", overflowWrap: "anywhere" } }}
            MenuProps={{ slotProps: { paper: { sx: { maxWidth: "calc(100vw - var(--space-6))" } } } }}
          >
            <MenuItem value={ALL_FOLDERS}>All folders</MenuItem>
            {folderOptions.map((option) => (
              <MenuItem key={option.folder} value={option.folder} sx={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>
                {describeFolderOption(option, folderCensus)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </Box>
      {(folderOptions.length === 0 || folderDropNotice) && (
        <Box className={styles.headerFullRow}>
          {folderOptions.length === 0 && (
            <Typography component="p" variant="inherit" className={pageStyles.fieldHint}>No assignment folders were found in this course&apos;s scanned repos.</Typography>
          )}
          {folderDropNotice && (
            <Typography component="p" variant="inherit" className={pageStyles.error} role="alert">
              {folderDropNotice}
            </Typography>
          )}
        </Box>
      )}
    </>
  );
}
