"use client";

import Box from "@mui/material/Box";
import FormLabel from "@mui/material/FormLabel";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import type { ChangeEvent, RefObject } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import styles from "../../page.module.css";
import { AppInput } from "@/app/components/ui/AppFormField";

interface ProjectModeProps {
  projectFileRef: RefObject<HTMLInputElement | null>;
  projectFileName: string | null;
  projectFileContent: string | null;
  projectPrompt: string | null;
  isGeneratingProjectPrompt: boolean;
  projectError: string | null;
  repoName: string;
  onRepoNameChange: (value: string) => void;
  repoPrivate: boolean;
  onRepoPrivateChange: (value: boolean) => void;
  repoOrg: string;
  onRepoOrgChange: (value: string) => void;
  repoTemplate: boolean;
  onRepoTemplateChange: (value: boolean) => void;
  repoOrgs: string[];
  creatingRepo: boolean;
  createdRepo: { fullName: string; htmlUrl: string } | null;
  createRepoError: string | null;
  onProjectFileChange: (e: ChangeEvent<HTMLInputElement>) => void;
  onGenerateProjectPrompt: () => Promise<void>;
  onLoadRepoOrgs: () => Promise<void>;
  onCreateRepo: () => Promise<void>;
}

export default function ProjectMode({
  projectFileRef,
  projectFileName,
  projectPrompt,
  isGeneratingProjectPrompt,
  projectError,
  repoName,
  onRepoNameChange,
  repoPrivate,
  onRepoPrivateChange,
  repoOrg,
  onRepoOrgChange,
  repoTemplate,
  onRepoTemplateChange,
  repoOrgs,
  creatingRepo,
  createdRepo,
  createRepoError,
  onProjectFileChange,
  onGenerateProjectPrompt,
  onLoadRepoOrgs,
  onCreateRepo,
}: ProjectModeProps) {
  return (
    <>
      <Box className={styles.field}>
        <FormLabel htmlFor="projectFile">Upload Schedule File</FormLabel>
        <Box className={styles.fileField}>
          <AppInput
            id="projectFile"
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            ref={projectFileRef}
            onChange={onProjectFileChange}
          />
          <Typography component="p" variant="inherit">Upload a CSV or text file containing your course schedule (topics and assignments).</Typography>
          {projectFileName && <Typography component="p" variant="inherit">Selected: {projectFileName}</Typography>}
        </Box>
      </Box>
      {projectError && <Typography component="p" variant="inherit" className={styles.error}>{projectError}</Typography>}
      <Button
        variant="contained"
        size="small"
        onClick={onGenerateProjectPrompt}
        loading={isGeneratingProjectPrompt}
        loadingPosition="start"
        disabled={isGeneratingProjectPrompt || !projectFileName}
      >
        {isGeneratingProjectPrompt ? "Generating prompt…" : "Generate Copilot Prompt"}
      </Button>
      {projectPrompt && (
        <Box className={styles.field}>
          <FormLabel>GitHub Copilot Prompt</FormLabel>
          <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)", marginBottom: "var(--space-2)" }}>
            Copy the prompt below and paste it into GitHub Copilot (Agent mode) to scaffold a project covering all schedule topics.
          </Typography>
          <TextField
            value={projectPrompt}
            multiline
            minRows={20}
            size="small"
            fullWidth
            slotProps={{ htmlInput: { readOnly: true } }}
            sx={{ fontFamily: "monospace", fontSize: "var(--font-size-md)" }}
          />
          <Button
            variant="contained"
            size="small"
            style={{ marginTop: "var(--space-2)" }}
            onClick={() => void navigator.clipboard.writeText(projectPrompt)}
          >
            Copy to Clipboard
          </Button>

          <Box style={{ marginTop: "var(--space-4)", paddingTop: "var(--space-4)", borderTop: "1px solid var(--border-soft)" }}>
            <FormLabel>Or create a GitHub repo with this prompt</FormLabel>
            <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)", margin: "var(--space-1) 0 var(--space-2)" }}>
              Creates the repo and commits the prompt to <Box component="code">.github/copilot-instructions.md</Box>, ready to open in Copilot Agent mode.
            </Typography>

            <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", alignContent: "start", marginBottom: "var(--space-2)" }}>
              <Box component="span" style={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>Owner</Box>
              <TextField
                select
                size="small"
                value={repoOrg}
                onChange={(e) => onRepoOrgChange(e.target.value)}
                disabled={creatingRepo}
                sx={{ flex: "1 1 200px" }}
              >
                <MenuItem value="">Your personal account</MenuItem>
                {repoOrgs.map((o) => (
                  <MenuItem key={o} value={o}>
                    {o} (organization)
                  </MenuItem>
                ))}
              </TextField>
              <Link href="https://github.com/account/organizations/new" target="_blank" rel="noreferrer" style={{ fontSize: "var(--font-size-sm)" }}>
                Create org on GitHub
              </Link>
              <Button
                size="small"
                variant="outlined"
                onClick={() => void onLoadRepoOrgs()}
                disabled={creatingRepo}
              >
                Refresh
              </Button>
            </Box>

            <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", alignContent: "start" }}>
              <TextField
                type="text"
                size="small"
                value={repoName}
                placeholder={projectFileName ? projectFileName.replace(/\.[^.]+$/, "") : "course-project"}
                onChange={(e) => onRepoNameChange(e.target.value)}
                disabled={creatingRepo}
                sx={{ flex: "1 1 220px" }}
              />
              <FormControlLabel
                control={<Checkbox size="small" checked={repoPrivate} onChange={(e) => onRepoPrivateChange(e.target.checked)} disabled={creatingRepo} />}
                label="Private"
                sx={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}
              />
              <FormControlLabel
                control={<Checkbox size="small" checked={repoTemplate} onChange={(e) => onRepoTemplateChange(e.target.checked)} disabled={creatingRepo} />}
                label="Template"
                title="Mark as a template so the Version Control Integration tab can generate one repo per student from it"
                sx={{ fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}
              />
              <Button variant="contained" size="small" onClick={onCreateRepo} loading={creatingRepo} loadingPosition="start" disabled={creatingRepo}>
                {creatingRepo ? "Creating repo…" : "Create GitHub repo"}
              </Button>
            </Box>
            {createRepoError && <Typography component="p" variant="inherit" className={styles.error}>{createRepoError}</Typography>}
            {createdRepo && (
              <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-md)", marginTop: "var(--space-2)" }}>
                Created{" "}
                <Link href={createdRepo.htmlUrl} target="_blank" rel="noreferrer" style={{ fontWeight: 600 }}>
                  {createdRepo.fullName}
                </Link>
                {repoTemplate ? " — use it in Version Control Integration to generate student repos." : "."}
              </Typography>
            )}
          </Box>
        </Box>
      )}
    </>
  );
}
