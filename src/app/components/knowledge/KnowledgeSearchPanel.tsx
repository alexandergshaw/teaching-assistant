"use client";

// Left-pane search box and hit panel of the Knowledge tab, extracted from
// KnowledgeTab.tsx (KNOWLEDGE-SWITCH-SPEED W1) as a pure render move to free
// room under the 1000-line ceiling. No behaviour lives here: the search
// string, the hits, the selection and the open handler are all owned by the
// parent and passed in.

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Checkbox from "@mui/material/Checkbox";
import type { PageSearchHit } from "@/lib/knowledge-base";
import styles from "../../page.module.css";
import kbStyles from "../KnowledgeTab.module.css";

interface KnowledgeSearchPanelProps {
  active: string;
  search: string;
  onSearchChange: (value: string) => void;
  searchHits: PageSearchHit[];
  /** True while page bodies are still loading: hits are title-only. */
  titleOnly: boolean;
  selectedIds: Set<string>;
  onToggle: (id: string) => void;
  onOpenHit: (id: string) => void;
}

export default function KnowledgeSearchPanel({
  active,
  search,
  onSearchChange,
  searchHits,
  titleOnly,
  selectedIds,
  onToggle,
  onOpenHit,
}: KnowledgeSearchPanelProps) {
  return (
    <>
      <TextField
        size="small"
        placeholder={`Search ${active} pages`}
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        fullWidth
      />

      {/* K2: wrapped in .kbOverlayAnchor (this file's own class - see its
          doc comment in KnowledgeTab.module.css) so mounting/unmounting
          this panel as the search box is typed into never pushes the
          tree below. */}
      <Box className={kbStyles.kbOverlayAnchor}>
        {search.trim() && (
          <Box className={`${styles.kbSearchPanel} ${kbStyles.kbOverlayCard}`}>
            {titleOnly && (
              <Typography component="p" variant="inherit" className={styles.fieldHint} role="status" aria-live="polite">
                Page contents are still loading - searching titles only.
              </Typography>
            )}
            {searchHits.length === 0 ? (
              <Typography component="p" variant="inherit" className={styles.kbTreeEmpty}>No pages match &ldquo;{search.trim()}&rdquo;.</Typography>
            ) : (
              searchHits.map((hit) => (
                <Box key={hit.page.id} className={kbStyles.kbSearchHitRow}>
                  {/* K6: search used to render a hit panel with no
                      checkboxes at all, so "select the pages matching
                      X" was not expressible without opening each hit
                      from the tree. Wired to the SAME selection
                      toggle() every tree-row checkbox uses. */}
                  <Checkbox
                    size="small"
                    checked={selectedIds.has(hit.page.id)}
                    onChange={() => onToggle(hit.page.id)}
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`Select ${hit.page.title.trim() || "Untitled page"}`}
                    sx={{ padding: "var(--space-1)", flexShrink: 0 }}
                  />
                  <Button
                    type="button"
                    className={`${styles.kbSearchHit} ${kbStyles.kbSearchHitButton}`}
                    onClick={() => onOpenHit(hit.page.id)}
                  >
                    <Box component="span" className={styles.kbSearchHitTitle}>{hit.page.title.trim() || "Untitled page"}</Box>
                    {!titleOnly && (
                      <Box component="span" className={styles.kbSearchHitSnippet}>{hit.snippet || "No content."}</Box>
                    )}
                  </Button>
                </Box>
              ))
            )}
          </Box>
        )}
      </Box>
    </>
  );
}
