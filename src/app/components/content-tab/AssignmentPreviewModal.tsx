"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import { useEffect, useState } from "react";
import type { RefObject } from "react";
import { getGradableAction } from "../../actions";
import type { CanvasModuleItem } from "@/lib/canvas-modules";
import styles from "../../page.module.css";
import { formatDueDate } from "./utils";
import Button from "@mui/material/Button";
import { ModalShell } from "../ui/ModalShell";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

// ── Assignment preview (read-only) ────────────────────────────────────────────

export function AssignmentPreviewModal({
  courseUrl,
  acronym,
  item,
  onClose,
  restoreFocusRef,
  fallbackFocusRefs,
}: {
  courseUrl: string;
  acronym?: string;
  item: CanvasModuleItem;
  onClose: () => void;
  /** Opener to restore focus to on close, captured by the caller at click
   * time - forwarded to ModalShell (see its own props for the full rules). */
  restoreFocusRef?: RefObject<HTMLElement | null>;
  /** Fallback candidates tried after restoreFocusRef - see ModalShell. */
  fallbackFocusRefs?: readonly RefObject<HTMLElement | null>[];
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ title: string; description: string } | null>(null);

  useEffect(() => {
    if (item.contentId == null) return;
    let cancelled = false;
    (async () => {
      const result = await getGradableAction(courseUrl, "Assignment", item.contentId as number, acronym);
      if (cancelled) return;
      if ("error" in result) setError(result.error);
      else setDetail(result.detail);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [courseUrl, item.contentId, acronym]);

  return (
    // width/maxWidth restore this modal's pre-ModalShell size (720px, capped
    // at 94vw) instead of the shell's 980px default - see git history on
    // this file for the inline style this replaces.
    <ModalShell
      label={`Preview of ${item.title}`}
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      fallbackFocusRefs={fallbackFocusRefs}
      contentStyle={{ width: "min(720px, 94vw)", maxWidth: "none" }}
    >
        <Box className={styles.previewHeader}>
          <Typography component="h3" variant="h6">{detail?.title || item.title}</Typography>
          <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
            {item.htmlUrl && (
              <Link className={styles.ccBtn} href={item.htmlUrl} target="_blank" rel="noreferrer">
                Open in Canvas
              </Link>
            )}
            <Button variant="outlined" size="small" className={styles.previewCloseButton} onClick={onClose}>
              Close
            </Button>
          </Box>
        </Box>

        <Box style={{ display: "grid", gap: "var(--space-3)", marginBottom: "var(--space-1)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
          {item.pointsPossible != null && <Box component="span" className={styles.ccDue}>{item.pointsPossible} pts</Box>}
          {item.dueAt && <Box component="span" className={styles.ccDue}>Due {formatDueDate(item.dueAt)}</Box>}
        </Box>

        <Box style={{ minHeight: 0, overflowY: "auto", minWidth: 0 }}>
          {loading ? (
            <Box className={styles.loadingState} role="status" aria-live="polite">
              <LoadingSpinner />
              <Box>
                <Typography component="p" variant="inherit" className={styles.loadingTitle}>Loading assignment preview…</Typography>
              </Box>
            </Box>
          ) : error ? (
            <Typography component="p" variant="inherit" className={styles.error}>{error}</Typography>
          ) : detail && detail.description.trim() ? (
            <Box
              style={{ lineHeight: 1.55, wordBreak: "break-word" }}
              // Instructor's own course content, fetched server-side for preview.
              dangerouslySetInnerHTML={{ __html: detail.description }}
            />
          ) : (
            <Typography component="p" variant="inherit" className={styles.fieldHint}>This assignment has no description.</Typography>
          )}
        </Box>
    </ModalShell>
  );
}
