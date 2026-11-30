"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { useEffect, useState } from "react";
import type { RefObject } from "react";
import { getPageAction, revisePageWithAiAction, createPageAction, updatePageAction, deletePageAction } from "../../actions";
import type { LlmProvider } from "@/lib/llm";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import styles from "../../page.module.css";
import { previewDoc } from "./utils";
import { HtmlEditor } from "./HtmlEditor";
import { ModalShell } from "../ui/ModalShell";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

// ── Page editor modal ─────────────────────────────────────────────────────────

export function PageEditorModal({
  courseUrl,
  acronym,
  provider,
  pageUrl,
  onClose,
  onSaved,
  restoreFocusRef,
  fallbackFocusRefs,
}: {
  courseUrl: string;
  acronym?: string;
  provider: LlmProvider;
  /** Existing page slug to edit, or null to create a new page. */
  pageUrl: string | null;
  onClose: () => void;
  onSaved: () => void;
  /** Opener to restore focus to on close, captured by the caller at click
   * time - forwarded to ModalShell (see its own props for the full rules). */
  restoreFocusRef?: RefObject<HTMLElement | null>;
  /** Fallback candidates tried after restoreFocusRef - see ModalShell. */
  fallbackFocusRefs?: readonly RefObject<HTMLElement | null>[];
}) {
  const isNew = pageUrl === null;
  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [published, setPublished] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [aiInstr, setAiInstr] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [bodyBeforeAi, setBodyBeforeAi] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Load the existing page's HTML body (await-first so no synchronous setState).
  useEffect(() => {
    if (pageUrl === null) return;
    let cancelled = false;
    (async () => {
      const result = await getPageAction(courseUrl, pageUrl, acronym);
      if (cancelled) return;
      if ("error" in result) {
        setLoadError(result.error);
        setLoading(false);
        return;
      }
      setTitle(result.page.title);
      setBody(result.page.body);
      setPublished(result.page.published);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [pageUrl, courseUrl, acronym]);

  const handleRevise = async () => {
    if (!aiInstr.trim()) return;
    setAiBusy(true);
    setNote(null);
    const result = await revisePageWithAiAction(body, aiInstr.trim(), provider);
    setAiBusy(false);
    if ("error" in result) {
      setNote({ kind: "error", text: result.error });
      return;
    }
    setBodyBeforeAi(body);
    setBody(result.html);
    setNote({ kind: "success", text: "Applied the AI revision. Review the preview, then Save." });
  };

  const handleSave = async () => {
    if (!title.trim()) {
      setNote({ kind: "error", text: "Give the page a title first." });
      return;
    }
    setSaving(true);
    setNote(null);
    const result = isNew
      ? await createPageAction(courseUrl, { title: title.trim(), body, published }, acronym)
      : await updatePageAction(courseUrl, pageUrl, { title: title.trim(), body, published }, acronym);
    setSaving(false);
    if ("error" in result) {
      setNote({ kind: "error", text: result.error });
      return;
    }
    // Re-scan this page's accessibility so its badge updates immediately.
    if (pageUrl) window.dispatchEvent(new CustomEvent("ta-content-saved", { detail: { type: "page", id: pageUrl } }));
    onSaved();
    onClose();
  };

  const handleDelete = async () => {
    if (pageUrl === null) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    setNote(null);
    const result = await deletePageAction(courseUrl, pageUrl, acronym);
    setDeleting(false);
    if ("error" in result) {
      setNote({ kind: "error", text: result.error });
      return;
    }
    onSaved();
    onClose();
  };

  const busy = saving || deleting || aiBusy;
  const modalTitle = isNew ? "New page" : "Edit page";

  return (
    // width/maxWidth restore this modal's pre-ModalShell size (1100px,
    // capped at 95vw) instead of the shell's 980px default - see git
    // history on this file for the inline style this replaces.
    <ModalShell
      label={modalTitle}
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      fallbackFocusRefs={fallbackFocusRefs}
      contentStyle={{ width: "min(1100px, 95vw)", maxWidth: "none" }}
    >
        <Box className={styles.previewHeader}>
          <Typography component="h3" variant="h6">{modalTitle}</Typography>
          <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
            Close
          </Button>
        </Box>

        {loading ? (
          <Box className={styles.loadingState} role="status" aria-live="polite">
            <LoadingSpinner />
            <Box>
              <Typography component="p" variant="inherit" className={styles.loadingTitle}>Loading page…</Typography>
            </Box>
          </Box>
        ) : loadError ? (
          <Typography component="p" variant="inherit" className={styles.error}>{loadError}</Typography>
        ) : (
          <>
            <Box className={styles.field}>
              <TextField
                id="content-page-title"
                type="text"
                size="small"
                fullWidth
                placeholder="Page title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                label="Title"
              />
            </Box>

            <Box className={styles.field}>
              <TextField
                id="content-page-ai"
                type="text"
                size="small"
                fullWidth
                placeholder="e.g. fix typos, add a section on submission steps, update the due date to Friday"
                value={aiInstr}
                onChange={(e) => setAiInstr(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !(aiBusy || !aiInstr.trim())) {
                    e.preventDefault();
                    void handleRevise();
                  }
                }}
                label="Revise with AI (optional)"
              />
              <Box style={{ display: "grid", gap: "var(--space-2)", marginTop: "var(--space-2)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                <Button
                  type="button"
                  variant="outlined"
                  size="small"
                  onClick={handleRevise}
                  disabled={aiBusy || !aiInstr.trim()}
                >
                  {aiBusy ? "Revising…" : "Revise with AI"}
                </Button>
                {bodyBeforeAi !== null && (
                  <Button
                    type="button"
                    variant="outlined"
                    size="small"
                    onClick={() => {
                      setBody(bodyBeforeAi);
                      setBodyBeforeAi(null);
                      setNote(null);
                    }}
                  >
                    Undo AI change
                  </Button>
                )}
              </Box>
              <Typography component="p" variant="inherit" className={styles.fieldHint}>
                The revision only edits the draft below — nothing is saved to Canvas until you click Save.
              </Typography>
            </Box>

            <Box style={{ display: "grid", gap: "var(--space-4)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))", justifyContent: "start" }}>
              <Box className={styles.field} style={{ minWidth: 280 }}>
                <FormLabel>Page body</FormLabel>
                <HtmlEditor value={body} onChange={setBody} minHeight={260} ariaLabel="Page body" />
              </Box>
              <Box className={styles.field} style={{ minWidth: 280 }}>
                <FormLabel>Live preview</FormLabel>
                <iframe
                  title="Page preview"
                  sandbox=""
                  srcDoc={previewDoc(body)}
                  style={{
                    width: "100%",
                    minHeight: 360,
                    border: "1px solid var(--field-border)",
                    borderRadius: "var(--radius-sm)",
                    background: "var(--field-background)",
                  }}
                />
              </Box>
            </Box>

            <Box
              style={{
                display: "grid",
                gap: "var(--space-3)",
                alignItems: "center",
                marginTop: "var(--space-3)",
                paddingTop: "var(--space-3)",
                borderTop: "1px solid var(--field-border)",
                gridAutoFlow: "row",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))",
                justifyContent: "start",
              }}
            >
              <FormControlLabel
                control={<Checkbox checked={published} onChange={(e) => setPublished(e.target.checked)} size="small" />}
                label="Published (visible to students)"
              />
              <Button
                type="button"
                variant="contained"
                size="small"
                onClick={handleSave}
                disabled={busy || !title.trim()}
              >
                {saving ? "Saving…" : isNew ? "Create page" : "Save to Canvas"}
              </Button>
              {!isNew && (
                <Button
                  type="button"
                  variant="outlined"
                  size="small"
                  onClick={handleDelete}
                  disabled={busy}
                  sx={{ color: "var(--danger)", borderColor: "var(--danger-border)" }}
                >
                  {deleting ? "Deleting…" : confirmDelete ? "Confirm delete" : "Delete page"}
                </Button>
              )}
            </Box>

            {note && (
              <Typography component="p" variant="inherit" className={note.kind === "error" ? styles.error : styles.fieldHint} style={{ marginTop: "var(--space-2)" }}>
                {note.text}
              </Typography>
            )}
          </>
        )}
    </ModalShell>
  );
}
