"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { useEffect, useState } from "react";
import type { RefObject } from "react";
import { createModuleAction } from "../../actions";
import type { CanvasModule } from "@/lib/canvas-modules";
import { planBulkModuleCreation, type BulkModulePlan } from "@/lib/bulk-module-plan";
import { submitOnEnter } from "../ui/submitOnEnter";
import styles from "../../page.module.css";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { ModalShell } from "../ui/ModalShell";

// ── Bulk-create modules ────────────────────────────────────────────────────
//
// Modeled directly on RenameModulesModal.tsx (self-contained modal, live
// per-row preview, counted apply button, standing "Writes ... to Canvas."
// hint) - the closest existing template for a modal that previews a batch
// Canvas write before committing it. All naming/padding/idempotency decisions
// live in planBulkModuleCreation (src/lib/bulk-module-plan.ts); this
// component only renders that plan and fires one createModuleAction call per
// "create" entry.

const COUNT_KEY = "ta-modules-bulkcreate-count";
const TEMPLATE_KEY = "ta-modules-bulkcreate-template";
const STARTAT_KEY = "ta-modules-bulkcreate-startat";
export const DEFAULT_BULK_MODULE_TEMPLATE = "Module {x}";

function readStored(key: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  return localStorage.getItem(key) ?? fallback;
}

export function BulkCreateModulesModal({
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
  // Text state (not number state) for the two numeric fields: an in-progress
  // edit like "" or "1." must render as typed rather than being coerced back
  // to a number on every keystroke. planBulkModuleCreation itself rejects a
  // non-integer via Number(...), so an invalid in-progress value simply shows
  // plan.error rather than silently snapping to something else.
  const [countText, setCountText] = useState(() => readStored(COUNT_KEY, "1"));
  const [template, setTemplate] = useState(() => readStored(TEMPLATE_KEY, DEFAULT_BULK_MODULE_TEMPLATE));
  const [startAtText, setStartAtText] = useState(() => readStored(STARTAT_KEY, "1"));
  const [applying, setApplying] = useState(false);

  // Persist every control across reload (standing project rule - see
  // useBulkModuleActions.ts:96-104's ta-modules-bulkadd-stype for the exact
  // same read-on-init / write-on-change idiom this mirrors).
  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(COUNT_KEY, countText);
  }, [countText]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(TEMPLATE_KEY, template);
  }, [template]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(STARTAT_KEY, startAtText);
  }, [startAtText]);

  const plan: BulkModulePlan = planBulkModuleCreation(modules, Number(countText), template, Number(startAtText));

  const handleApply = async () => {
    if (plan.error || plan.createCount === 0) return;
    setApplying(true);
    let created = 0;
    let failed = 0;
    for (const entry of plan.entries) {
      if (entry.action !== "create") continue;
      // Sequential, one write at a time - matching steps.lms-modules.ts:90's
      // own for-loop shape, and deliberately NOT Promise.all'd. Each iteration
      // is its OWN server action invocation, which is why this loop needs no
      // shared throttle budget: writeJson's retry (src/lib/canvas-throttle.ts)
      // is bounded per invocation, so the worst case is one call's backoff,
      // not this loop's length times it. Server-side loops that write N items
      // inside a SINGLE invocation (bulkUpdate, bulkDelete, setDueDates,
      // bulkAssociateRubric) do share one budget, for exactly that reason.
      // The planner is still what makes a re-click safe: it skips modules that
      // already exist, so retrying a partially-throttled run creates no
      // duplicates.
      const result = await createModuleAction(courseUrl, entry.name, entry.n, acronym);
      if ("error" in result) failed += 1;
      else created += 1;
    }
    setApplying(false);
    // A per-entry failure is tallied, never aborts the remaining entries (the
    // loop above has no early return), and is always reported through
    // onApplied - deliberately UNLIKE RenameModulesModal's handleApply, which
    // early-returns into a local error note on any failure and skips
    // onApplied (and therefore skips reload()) entirely. That's fine for a
    // rename: a failed rename leaves the module's name unchanged, so nothing
    // new exists to show. A failed CREATE is different - other entries in the
    // same run may have genuinely succeeded and now exist in Canvas, so the
    // parent's reload() (wired the same way as every sibling modal - see
    // ModulesView.tsx) must still run so those new modules become visible.
    const parts = [`Created ${created} module${created === 1 ? "" : "s"}`];
    if (plan.skipCount > 0) parts.push(`${plan.skipCount} already present`);
    if (failed > 0) parts.push(`${failed} failed`);
    onApplied(`${parts.join(", ")}.`);
  };

  return (
    // width/maxWidth restore this modal's pre-ModalShell size (640px, capped
    // at 95vw) instead of the shell's 980px default - see git history on
    // this file for the inline style this replaces.
    <ModalShell
      label="Create modules"
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      fallbackFocusRefs={fallbackFocusRefs}
      contentStyle={{ width: "min(640px, 95vw)", maxWidth: "none" }}
    >
        <Box className={styles.previewHeader}>
          <Typography component="h3" variant="h6">Create modules</Typography>
          <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
            Close
          </Button>
        </Box>

        <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginTop: 0 }}>
          Bulk-create blank modules from a name template. {"{x}"} expands to the module number,
          zero-padded to at least two digits (01, 02, … 10 … 100) so Canvas sorts them in order.
          A module already present under that exact name (ignoring case and whitespace) is
          skipped, so running this again is always safe.
        </Typography>

        <Box style={{ display: "grid", gap: "var(--space-3)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))", justifyContent: "start" }}>
          <Box className={styles.field} style={{ minWidth: 0 }}>
            <TextField
              id="bulk-create-count"
              label="How many"
              type="number"
              size="small"
              value={countText}
              onChange={(e) => setCountText(e.target.value)}
              onKeyDown={submitOnEnter(handleApply)}
              slotProps={{ htmlInput: { min: 1 } }}
              fullWidth
            />
          </Box>
          <Box className={styles.field} style={{ minWidth: 0 }}>
            <TextField
              id="bulk-create-template"
              label="Name template"
              type="text"
              size="small"
              placeholder={DEFAULT_BULK_MODULE_TEMPLATE}
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              onKeyDown={submitOnEnter(handleApply)}
              fullWidth
            />
          </Box>
          <Box className={styles.field} style={{ minWidth: 0 }}>
            <TextField
              id="bulk-create-startat"
              label="Start at"
              type="number"
              size="small"
              value={startAtText}
              onChange={(e) => setStartAtText(e.target.value)}
              onKeyDown={submitOnEnter(handleApply)}
              slotProps={{ htmlInput: { min: 1 } }}
              fullWidth
            />
          </Box>
        </Box>

        <Box className={styles.field}>
          <FormLabel>
            Preview
            {plan.entries.length > 0 ? ` (${plan.createCount} to create, ${plan.skipCount} already present)` : ""}
          </FormLabel>
          <Box
            style={{
              border: "1px solid var(--field-border)",
              borderRadius: "var(--radius-sm)",
              overflow: "hidden",
              maxHeight: "40vh",
              overflowY: "auto",
            }}
          >
            {plan.entries.map((entry, i) => (
              <Box
                key={entry.n}
                style={{
                  display: "grid",
                  justifyContent: "space-between",
                  gap: "var(--space-3)",
                  padding: "var(--space-2) var(--space-3)",
                  borderTop: i === 0 ? "none" : "1px solid var(--field-border)",
                  opacity: entry.action === "create" ? 1 : 0.5,
                  gridAutoFlow: "column",
                  gridAutoColumns: "minmax(0, max-content)",
                }}
              >
                <Box component="span" style={{ fontWeight: 600 }}>{entry.name}</Box>
                <Box component="span" className={styles.fieldHint} style={{ margin: 0, whiteSpace: "nowrap" }}>
                  {entry.action === "create" ? "will create" : "already present"}
                </Box>
              </Box>
            ))}
          </Box>
        </Box>

        <Box style={{ display: "grid", gap: "var(--space-3)", alignItems: "center", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
          <Button
            variant="contained"
            size="small"
            onClick={handleApply}
            loading={applying}
            loadingPosition="start"
            disabled={applying || !!plan.error || plan.createCount === 0}
          >
            {applying ? "Creating…" : `Create ${plan.createCount} module${plan.createCount === 1 ? "" : "s"}`}
          </Button>
          <Box component="span" className={styles.fieldHint} style={{ margin: 0 }}>
            Writes new modules to Canvas.
          </Box>
        </Box>

        {plan.error && <Typography component="p" variant="inherit" className={styles.error}>{plan.error}</Typography>}
    </ModalShell>
  );
}
