"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { useState } from "react";
import type { RefObject } from "react";
import { updateModuleAction } from "../../actions";
import type { CanvasModule } from "@/lib/canvas-modules";
import { submitOnEnter } from "../ui/submitOnEnter";
import styles from "../../page.module.css";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { ModalShell } from "../ui/ModalShell";

// ── Rename modules (find / replace) ───────────────────────────────────────────

export function RenameModulesModal({
  courseUrl,
  acronym,
  modules,
  onClose,
  onApplied,
  restoreFocusRef,
  fallbackFocusRefs,
}: {
  courseUrl: string;
  acronym?: string;
  modules: CanvasModule[];
  onClose: () => void;
  onApplied: (message: string) => void;
  /** Opener to restore focus to on close, captured by the caller at click
   * time - forwarded to ModalShell (see its own props for the full rules). */
  restoreFocusRef?: RefObject<HTMLElement | null>;
  /** Fallback candidates tried after restoreFocusRef - see ModalShell. */
  fallbackFocusRefs?: readonly RefObject<HTMLElement | null>[];
}) {
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [applying, setApplying] = useState(false);
  const [note, setNote] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  const computeName = (name: string) => (find ? name.split(find).join(replace) : name);
  const changed = modules.filter((m) => computeName(m.name) !== m.name);

  const handleApply = async () => {
    if (!find) {
      setNote({ kind: "error", text: "Enter the text to find." });
      return;
    }
    if (changed.length === 0) {
      setNote({ kind: "error", text: "No module names contain that text." });
      return;
    }
    setApplying(true);
    setNote(null);
    let updated = 0;
    let failed = 0;
    for (const m of changed) {
      const result = await updateModuleAction(courseUrl, m.id, { name: computeName(m.name) }, acronym);
      if ("error" in result) failed += 1;
      else updated += 1;
    }
    setApplying(false);
    if (failed) {
      setNote({ kind: "error", text: `Renamed ${updated}, ${failed} failed.` });
      return;
    }
    onApplied(`Renamed ${updated} module${updated === 1 ? "" : "s"}.`);
  };

  return (
    // width/maxWidth restore this modal's pre-ModalShell size (640px, capped
    // at 95vw) instead of the shell's 980px default - see git history on
    // this file for the inline style this replaces.
    <ModalShell
      label="Rename modules"
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      fallbackFocusRefs={fallbackFocusRefs}
      contentStyle={{ width: "min(640px, 95vw)", maxWidth: "none" }}
    >
        <Box className={styles.previewHeader}>
          <Typography component="h3" variant="h6">Rename modules</Typography>
          <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
            Close
          </Button>
        </Box>

        <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginTop: 0 }}>
          Find and replace text in every module name. For example: find Module, replace with Week, and
          Module 1 becomes Week 1.
        </Typography>

        <Box style={{ display: "grid", gap: "var(--space-3)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))", justifyContent: "start" }}>
          <Box className={styles.field} style={{ minWidth: 0 }}>
            <TextField
              id="rename-find"
              label="Find"
              type="text"
              size="small"
              placeholder="Module"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              onKeyDown={submitOnEnter(handleApply)}
              fullWidth
            />
          </Box>
          <Box className={styles.field} style={{ minWidth: 0 }}>
            <TextField
              id="rename-replace"
              label="Replace with"
              type="text"
              size="small"
              placeholder="Week"
              value={replace}
              onChange={(e) => setReplace(e.target.value)}
              onKeyDown={submitOnEnter(handleApply)}
              fullWidth
            />
          </Box>
        </Box>

        <Box className={styles.field}>
          <FormLabel>Preview {find ? `(${changed.length} will change)` : ""}</FormLabel>
          <Box
            style={{
              border: "1px solid var(--field-border)",
              borderRadius: "var(--radius-sm)",
              overflow: "hidden",
              maxHeight: "40vh",
              overflowY: "auto",
            }}
          >
            {modules.map((m, i) => {
              const next = computeName(m.name);
              const willChange = next !== m.name;
              return (
                <Box
                  key={m.id}
                  style={{
                    display: "grid",
                    justifyContent: "space-between",
                    gap: "var(--space-3)",
                    padding: "var(--space-2) var(--space-3)",
                    borderTop: i === 0 ? "none" : "1px solid var(--field-border)",
                    opacity: willChange ? 1 : 0.5,
                    gridAutoFlow: "column",
                    gridAutoColumns: "minmax(0, max-content)",
                  }}
                >
                  <Box component="span" style={{ fontWeight: 600 }}>{m.name}</Box>
                  <Box component="span" className={styles.fieldHint} style={{ margin: 0, whiteSpace: "nowrap" }}>
                    {willChange ? `to ${next}` : "unchanged"}
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Box>

        <Box style={{ display: "grid", gap: "var(--space-3)", alignItems: "center", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
          <Button
            variant="contained"
            size="small"
            onClick={handleApply}
            disabled={applying || !find || changed.length === 0}
          >
            {applying ? "Renaming…" : `Rename ${changed.length} module${changed.length === 1 ? "" : "s"}`}
          </Button>
          <Box component="span" className={styles.fieldHint} style={{ margin: 0 }}>
            Writes module names to Canvas.
          </Box>
        </Box>

        {note && <Typography component="p" variant="inherit" className={note.kind === "error" ? styles.error : styles.fieldHint}>{note.text}</Typography>}
    </ModalShell>
  );
}
