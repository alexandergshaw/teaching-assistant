"use client";

import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { sandboxUrls, codespacesUrl, type BackendInfo } from "@/lib/frontend-detect";
import type { GithubRepo } from "@/lib/github";
import { formatRelative } from "../../utils/time";
import styles from "../../page.module.css";

export function RepoHeaderCard({
  selectedRepoInfo,
  frontend,
  backend,
  frontendChecked,
}: {
  selectedRepoInfo: GithubRepo | undefined;
  frontend: { framework: string; devCommand: string } | null;
  backend: BackendInfo | null;
  frontendChecked: boolean;
}) {
  if (!selectedRepoInfo) return null;
  return (
    <Box className={styles.ghRepoHead}>
      <Box className={styles.ghBadges}>
        <Link href={selectedRepoInfo.htmlUrl} target="_blank" rel="noreferrer" className={styles.ghRepoName}>
          {selectedRepoInfo.fullName}
        </Link>
        <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeNeutral}`}>
          {selectedRepoInfo.private ? "Private" : "Public"}
        </Box>
        {selectedRepoInfo.isTemplate && (
          <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeAccent}`}>Template</Box>
        )}
        {selectedRepoInfo.archived && (
          <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeWarning}`}>Archived</Box>
        )}
      </Box>
      {selectedRepoInfo.description && (
        <Typography component="p" variant="inherit" className={styles.ghMeta} style={{ margin: "var(--space-1) 0 0" }}>{selectedRepoInfo.description}</Typography>
      )}
      <Box className={styles.ghMetaRow} style={{ marginTop: "var(--space-1)" }}>
        <Box component="span" className={styles.ghMetaMono}>default: {selectedRepoInfo.defaultBranch}</Box>
        {selectedRepoInfo.updatedAt && <Box component="span">updated {formatRelative(selectedRepoInfo.updatedAt)}</Box>}
      </Box>
      {frontendChecked && frontend && (
        <Box style={{ marginTop: "var(--space-3)", display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", alignContent: "start" }}>
          <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeAccent}`}>{frontend.framework}</Box>
          <Button size="small" variant="outlined" component="a" href={sandboxUrls(selectedRepoInfo.fullName).stackblitz} target="_blank" rel="noreferrer">
            Spin up in StackBlitz
          </Button>
          <Button size="small" variant="outlined" component="a" href={sandboxUrls(selectedRepoInfo.fullName).codesandbox} target="_blank" rel="noreferrer">
            CodeSandbox
          </Button>
          <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0, marginLeft: "auto", fontSize: "var(--font-size-sm)" }}>
            Boots the app&apos;s dev server in your browser (WebContainers). Private repos ask you to sign in to the sandbox with GitHub once.
          </Typography>
        </Box>
      )}
      {frontendChecked && backend && (
        <Box style={{ marginTop: "var(--space-3)", display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", alignContent: "start" }}>
          <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeAccent}`}>{backend.framework}</Box>
          {backend.runtime === "node" ? (
            <>
              <Button size="small" variant="outlined" component="a" href={sandboxUrls(selectedRepoInfo.fullName).stackblitz} target="_blank" rel="noreferrer">
                Spin up in StackBlitz
              </Button>
              <Button size="small" variant="outlined" component="a" href={sandboxUrls(selectedRepoInfo.fullName).codesandbox} target="_blank" rel="noreferrer">
                CodeSandbox
              </Button>
              <Button size="small" variant="outlined" component="a" href={codespacesUrl(selectedRepoInfo.fullName)} target="_blank" rel="noreferrer">
                Codespaces
              </Button>
              <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0, marginLeft: "auto", fontSize: "var(--font-size-sm)" }}>
                Boots the API in your browser (WebContainers) or a cloud dev environment.
              </Typography>
            </>
          ) : (
            <>
              <Button size="small" variant="outlined" component="a" href={sandboxUrls(selectedRepoInfo.fullName).codesandbox} target="_blank" rel="noreferrer">
                CodeSandbox
              </Button>
              <Button size="small" variant="outlined" component="a" href={codespacesUrl(selectedRepoInfo.fullName)} target="_blank" rel="noreferrer">
                Codespaces
              </Button>
              <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0, marginLeft: "auto", fontSize: "var(--font-size-sm)" }}>
                Python APIs need a real VM: CodeSandbox Devboxes run free in the cloud; Codespaces uses your GitHub account. Start command: {backend.devCommand}
              </Typography>
            </>
          )}
        </Box>
      )}
    </Box>
  );
}
