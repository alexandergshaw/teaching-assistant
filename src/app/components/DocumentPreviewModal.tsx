"use client";

// The shared preview/edit window for every generated document - syllabus,
// rubric, schedule, handout, test, activity, and anything else a workflow
// produces. Callers hand it text and (optionally) a save handler; it provides
// a read view, a direct edit view, and a box for asking the model to rewrite
// the document with typed instructions.
//
// It is deliberately text-only. Every generator in the app builds a plain,
// markdown-ish string that buildDocxFromPlainText later renders, so text is
// the one representation they all share - and the one the model can revise.

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useState, type RefObject } from "react";
import { Button, TextField } from "@mui/material";
import { reviseDocumentAction } from "@/app/actions";
import { getStoredProvider } from "@/lib/llm-provider";
import styles from "../page.module.css";
import { ModalShell } from "./ui/ModalShell";
import { LoadingStatus } from "@/app/components/ui/AppLoading";

export interface DocumentPreviewModalProps {
  /** File or document name, shown in the header. */
  name: string;
  /** A short description of what this document is, shown under the name. */
  meta?: string;
  /** The document's current text. */
  text: string;
  /**
   * Persist edited text. Omit for a read-only document (the editor and the
   * revision box are still available, but changes are session-only and the
   * modal says so).
   */
  onSave?: (text: string) => Promise<void>;
  /** Offer a download of the current text as a .txt file. */
  downloadFileName?: string;
  onClose: () => void;
  /** The opener to return focus to on close, forwarded to ModalShell. */
  restoreFocusRef?: RefObject<HTMLElement | null>;
  /** Ordered fallbacks tried after `restoreFocusRef`. */
  fallbackFocusRefs?: readonly RefObject<HTMLElement | null>[];
}

export default function DocumentPreviewModal({
  name,
  meta,
  text,
  onSave,
  downloadFileName,
  onClose,
  restoreFocusRef,
  fallbackFocusRefs,
}: DocumentPreviewModalProps) {
  const [draft, setDraft] = useState(text);
  const [editing, setEditing] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState<"revise" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const dirty = draft !== text;

  const handleRevise = async () => {
    setBusy("revise");
    setError(null);
    setNote(null);
    const result = await reviseDocumentAction(draft, instructions, getStoredProvider());
    setBusy(null);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setDraft(result.text);
    setInstructions("");
    // Land the user on the edited text so the rewrite is reviewable before it
    // is saved - a revision is never persisted on its own.
    setEditing(true);
    setNote("Revised. Review it, then save.");
  };

  const handleSave = async () => {
    if (!onSave) return;
    setBusy("save");
    setError(null);
    setNote(null);
    try {
      await onSave(draft);
      setNote("Saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the document.");
    } finally {
      setBusy(null);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([draft], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = downloadFileName || `${name || "document"}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <ModalShell
      label={`Preview of ${name}`}
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      fallbackFocusRefs={fallbackFocusRefs}
    >
        <Box className={styles.previewHeader}>
          <Box>
            <Typography component="h3" variant="h6">{name}</Typography>
            <Typography component="p" variant="inherit" className={styles.previewMeta}>
              {meta || "Document"}
              {dirty ? " - unsaved changes" : ""}
            </Typography>
          </Box>
          <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
            Close
          </Button>
        </Box>

        <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", padding: "0 var(--space-4)", alignContent: "start" }}>
          <Button size="small" variant="text" onClick={() => setEditing((v) => !v)} sx={{ textTransform: "none" }}>
            {editing ? "Preview" : "Edit"}
          </Button>
          {onSave && (
            <Button
              size="small"
              variant="contained"
              disabled={!dirty || busy !== null}
              onClick={handleSave}
              sx={{ textTransform: "none" }}
            >
              {busy === "save" ? "Saving…" : "Save"}
            </Button>
          )}
          <Button size="small" variant="text" onClick={handleDownload} sx={{ textTransform: "none" }}>
            Download
          </Button>
          {dirty && (
            <Button
              size="small"
              variant="text"
              disabled={busy !== null}
              onClick={() => {
                setDraft(text);
                setNote(null);
                setError(null);
              }}
              sx={{ textTransform: "none" }}
            >
              Revert
            </Button>
          )}
        </Box>

        <Box className={styles.previewContent} style={{ overflow: "auto" }}>
          {editing ? (
            <TextField
              multiline
              fullWidth
              minRows={18}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              slotProps={{ input: { style: { fontFamily: "var(--font-mono, monospace)", fontSize: "var(--font-size-md)" } } }}
            />
          ) : draft.trim() === "" ? (
            <Typography component="p" variant="inherit" className={styles.previewMeta}>This document has no text to preview.</Typography>
          ) : (
            <Box component="pre" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", margin: 0, fontSize: "var(--font-size-md)" }}>
              {draft}
            </Box>
          )}
        </Box>

        <Box style={{ padding: "var(--space-3) var(--space-4)", borderTop: "1px solid var(--border-soft)" }}>
          <TextField
            size="small"
            fullWidth
            multiline
            minRows={2}
            label="Ask for changes"
            placeholder="e.g. shorten the overview, add a late-work policy, make the tone more formal"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            disabled={busy !== null}
          />
          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "center", gap: "var(--space-3)", marginTop: "var(--space-2)" }}>
            <Button
              size="small"
              variant="contained"
              disabled={busy !== null || instructions.trim() === ""}
              onClick={handleRevise}
              sx={{ textTransform: "none" }}
            >
              Regenerate with these instructions
            </Button>
            {busy === "revise" && <LoadingStatus component="span">Regenerating document…</LoadingStatus>}
            {!onSave && (
              <Box component="span" className={styles.previewMeta}>
                This document cannot be saved from here - download the result instead.
              </Box>
            )}
          </Box>
          {error && (
            <Typography component="p" variant="inherit" className={styles.previewMeta} style={{ color: "var(--danger)", marginTop: "var(--space-2)" }}>
              {error}
            </Typography>
          )}
          {note && !error && (
            <Typography component="p" variant="inherit" className={styles.previewMeta} style={{ marginTop: "var(--space-2)" }}>
              {note}
            </Typography>
          )}
        </Box>
    </ModalShell>
  );
}
