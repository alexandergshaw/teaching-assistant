"use client";

import Box from "@mui/material/Box";
import FormLabel from "@mui/material/FormLabel";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Typeahead from "../ui/Typeahead";
import { submitOnEnter } from "../ui/submitOnEnter";
import styles from "../../page.module.css";

export function BranchesTab({
  branches,
  branch,
  defaultBranch,
  newBranch,
  setNewBranch,
  fromBranch,
  setFromBranch,
  branchBusy,
  branchMsg,
  forkOrg,
  setForkOrg,
  forkBusy,
  forkResult,
  forkMsg,
  handleCreateBranch,
  handleDeleteBranch,
  handleFork,
}: {
  branches: string[];
  branch: string;
  defaultBranch: string;
  newBranch: string;
  setNewBranch: (v: string) => void;
  fromBranch: string;
  setFromBranch: (v: string) => void;
  branchBusy: boolean;
  branchMsg: string | null;
  forkOrg: string;
  setForkOrg: (v: string) => void;
  forkBusy: boolean;
  forkResult: { fullName: string; htmlUrl: string } | null;
  forkMsg: string | null;
  handleCreateBranch: () => void;
  handleDeleteBranch: (b: string) => void;
  handleFork: () => void;
}) {
  return (
    <Box style={{ display: "grid", alignContent: "start", gridAutoFlow: "row", gap: "var(--space-4)", marginTop: "var(--space-3)" }}>
      <Box className={styles.ghPanel}>
        <FormLabel className={styles.panelTitle} style={{ display: "block", marginBottom: "var(--space-3)" }}>
          Fork this repository
        </FormLabel>
        <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "flex-start", alignContent: "start" }}>
          <TextField
            size="small"
            placeholder="Target org (optional, blank = your account)"
            value={forkOrg}
            onChange={(e) => setForkOrg(e.target.value)}
            onKeyDown={submitOnEnter(handleFork)}
            sx={{ maxWidth: 320 }}
          />
          <Button
            variant="contained"
            size="small"
            disabled={forkBusy}
            onClick={handleFork}
          >
            {forkBusy ? "Forking…" : "Fork"}
          </Button>
        </Box>
        {forkMsg && (
          <Typography component="p" variant="inherit" style={{ marginTop: "var(--space-2)", fontSize: "var(--font-size-md)", color: forkMsg.startsWith("Error:") ? "var(--danger)" : "var(--success)" }}>
            {forkMsg}
          </Typography>
        )}
        {forkResult && (
          <Typography component="p" variant="inherit" style={{ marginTop: "var(--space-2)", fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>
            Forked to{" "}
            <Link href={forkResult.htmlUrl} target="_blank" rel="noreferrer" style={{ color: "var(--accent-ink)" }}>
              {forkResult.fullName}
            </Link>
          </Typography>
        )}
      </Box>

      <Box className={styles.ghPanel}>
        <FormLabel className={styles.panelTitle} style={{ display: "block", marginBottom: "var(--space-3)" }}>
          Create a branch
        </FormLabel>
        <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "flex-start", alignContent: "start" }}>
          <TextField
            size="small"
            placeholder="new-branch-name"
            value={newBranch}
            onChange={(e) => setNewBranch(e.target.value)}
            onKeyDown={submitOnEnter(handleCreateBranch)}
          />
          <Box component="span" style={{ paddingTop: "var(--space-2)" }}>from</Box>
          <Box style={{ minWidth: 200 }}>
            <Typeahead
              options={branches.map((b) => ({ value: b, label: b }))}
              value={fromBranch || branch || defaultBranch}
              onChange={(v) => setFromBranch(v)}
              placeholder="from branch"
            />
          </Box>
          <Button
            variant="contained"
            size="small"
            disabled={branchBusy || !newBranch.trim()}
            onClick={handleCreateBranch}
          >
            Create
          </Button>
        </Box>
      </Box>

      <Box className={styles.ghPanel}>
        <FormLabel className={styles.panelTitle} style={{ display: "block", marginBottom: "var(--space-3)" }}>
          Branches
        </FormLabel>
        <Box>
          {branches.length === 0 ? (
            <Typography component="p" variant="inherit" className={styles.fieldHint}>No branches found.</Typography>
          ) : (
            branches.map((b) => (
              <Box key={b} className={styles.ghRow}>
                <Box className={styles.ghRowTop}>
                  <Box className={styles.ghRowTitle}>
                    <Box component="span" className={`${styles.ghRowName} ${styles.ghMetaMono}`} style={{ fontSize: "var(--font-size-md)" }}>{b}</Box>
                    {b === defaultBranch && (
                      <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeAccent}`} style={{ marginLeft: "var(--space-2)" }}>default</Box>
                    )}
                  </Box>
                  <Box className={styles.ghActions}>
                    <Button
                      variant="text"
                      size="small"
                      color="error"
                      disabled={branchBusy || b === defaultBranch}
                      onClick={() => handleDeleteBranch(b)}
                    >
                      Delete
                    </Button>
                  </Box>
                </Box>
              </Box>
            ))
          )}
        </Box>
        {branchMsg && (
          <Typography component="p" variant="inherit" style={{ marginTop: "var(--space-3)", fontSize: "var(--font-size-md)", color: branchMsg.startsWith("Error:") ? "var(--danger)" : "var(--success)" }}>
            {branchMsg}
          </Typography>
        )}
      </Box>
    </Box>
  );
}
