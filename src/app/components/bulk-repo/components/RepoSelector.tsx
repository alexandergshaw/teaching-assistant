"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { Checkbox, FormControlLabel, Button, TextField } from "@mui/material";
import styles from "../../../page.module.css";

interface RepoSelectorProps {
  filterText: string;
  onFilterChange: (text: string) => void;
  shown: string[];
  selectedRepos: Set<string>;
  allShownSelected: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onToggleRepo: (repo: string, checked: boolean) => void;
  onRemoveRepo: (repo: string) => void;
}

export function RepoSelector({
  filterText,
  onFilterChange,
  shown,
  selectedRepos,
  allShownSelected,
  onSelectAll,
  onClear,
  onToggleRepo,
  onRemoveRepo,
}: RepoSelectorProps) {
  return (
    <Box>
      <Typography component="h3" variant="h6" style={{ margin: "0 0 var(--space-3)" }}>Select repositories</Typography>
      <TextField
        size="small"
        fullWidth
        label="Filter repositories"
        placeholder="Type to filter…"
        value={filterText}
        onChange={(e) => onFilterChange(e.target.value)}
        sx={{ mb: "var(--space-3)" }}
      />

      <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-3)", marginBottom: "var(--space-2)", alignItems: "center" }}>
        <Button size="small" variant="text" onClick={onSelectAll} disabled={shown.length === 0}>
          {allShownSelected ? "Clear all shown" : "Select all shown"}
        </Button>
        {selectedRepos.size > 0 && (
          <Button size="small" variant="text" onClick={onClear}>
            Clear
          </Button>
        )}
      </Box>

      <Box
        style={{
          maxHeight: 240,
          overflowY: "auto",
          border: "1px solid var(--field-border)",
          borderRadius: "var(--radius-xs)",
          padding: "var(--space-2)",
        }}
      >
        {shown.length === 0 ? (
          <Typography component="p" variant="inherit" style={{ color: "var(--text-secondary)", fontSize: "var(--font-size-md)", margin: 0 }}>No repositories match.</Typography>
        ) : (
          shown.map((repo) => (
            <FormControlLabel
              key={repo}
              sx={{ display: "grid", gridAutoFlow: "column", alignContent: "start", marginBottom: "var(--space-1)" }}
              control={
                <Checkbox
                  size="small"
                  checked={selectedRepos.has(repo)}
                  onChange={(e) => onToggleRepo(repo, e.target.checked)}
                />
              }
              label={<Box component="span" style={{ fontSize: "var(--font-size-md)", fontFamily: "monospace" }}>{repo}</Box>}
            />
          ))
        )}
      </Box>

      {selectedRepos.size > 0 && (
        <Box style={{ marginTop: "var(--space-3)" }}>
          <FormLabel style={{ display: "block", fontSize: "var(--font-size-md)", fontWeight: 500, marginBottom: "var(--space-1)", color: "var(--text-primary)" }}>
            Selected repositories ({selectedRepos.size})
          </FormLabel>
          <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", alignContent: "start", gap: "var(--space-1)" }}>
            {[...selectedRepos].sort().map((repo) => {
              const displayName = repo.includes("/") ? repo.split("/")[1] : repo;
              return (
                <Box component="span"
                  key={repo}
                  className={`${styles.ghBadge} ${styles.ghBadgeNeutral}`}
                  style={{ display: "inline-grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-1)", paddingRight: "var(--space-1)" }}
                  title={repo}
                >
                  {displayName}
                  <Button
                    type="button"
                    aria-label={`Remove ${repo}`}
                    onClick={() => onRemoveRepo(repo)}
                    style={{
                      display: "inline-grid", gridAutoFlow: "column", alignContent: "start",
                      alignItems: "center",
                      justifyContent: "center",
                      width: 16,
                      height: 16,
                      padding: 0,
                      border: "none",
                      background: "none",
                      color: "inherit",
                      cursor: "pointer",
                      fontSize: "var(--font-size-lg)",
                      lineHeight: 1,
                    }}
                  >
                    x
                  </Button>
                </Box>
              );
            })}
          </Box>
        </Box>
      )}
      {selectedRepos.size === 0 && (
        <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginTop: "var(--space-2)" }}>
          No repositories selected.
        </Typography>
      )}
    </Box>
  );
}
