"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { useState } from "react";
import type { RefObject } from "react";
import { setModuleDueDatesAction } from "../../actions";
import type { CanvasModule, CanvasModuleItem, DueDateUpdate } from "@/lib/canvas-modules";
import styles from "../../page.module.css";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import { ModalShell } from "../ui/ModalShell";

// ── Due-date scheduler ───────────────────────────────────────────────────────

const SCHEDULABLE_TYPES = new Set(["Assignment", "Quiz", "Discussion"]);

/** Items in a module that can carry a due date (gradable, with a content id). */
function schedulableItems(m: CanvasModule): CanvasModuleItem[] {
  return m.items.filter((it) => SCHEDULABLE_TYPES.has(it.type) && typeof it.contentId === "number");
}

export function SchedulerModal({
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
  const eligible = modules.filter((m) => schedulableItems(m).length > 0);
  const [anchorId, setAnchorId] = useState<number>(eligible[0]?.id ?? modules[0]?.id ?? 0);
  const [firstDue, setFirstDue] = useState("");
  const [intervalValue, setIntervalValue] = useState(1);
  const [unit, setUnit] = useState<"weeks" | "days">("weeks");
  const [applying, setApplying] = useState(false);
  const [note, setNote] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  const anchorIndex = modules.findIndex((m) => m.id === anchorId);
  const intervalDays =
    (unit === "weeks" ? 7 : 1) * (Number.isFinite(intervalValue) ? Math.max(0, intervalValue) : 0);

  // The k-th scheduled module's date = the first due date shifted by k intervals.
  // setDate keeps the wall-clock time across daylight-saving boundaries.
  const computeByRank = (k: number): Date | null => {
    if (!firstDue) return null;
    const base = new Date(firstDue);
    if (Number.isNaN(base.getTime())) return null;
    const d = new Date(base);
    d.setDate(d.getDate() + k * intervalDays);
    return d;
  };

  // Step only across modules that actually have gradable items, so the interval
  // is the gap between consecutive due dates (empty modules don't consume a slot).
  const rows: Array<{ m: CanvasModule; i: number; count: number; willChange: boolean; date: Date | null }> = [];
  let rank = 0;
  modules.forEach((m, i) => {
    const items = schedulableItems(m);
    const willChange = i >= anchorIndex && items.length > 0;
    let date: Date | null = null;
    if (willChange) {
      date = computeByRank(rank);
      rank += 1;
    }
    rows.push({ m, i, count: items.length, willChange, date });
  });

  const totalItems = rows.reduce((sum, r) => (r.willChange && r.date ? sum + r.count : sum), 0);

  const handleApply = async () => {
    if (anchorIndex < 0) return;
    if (!firstDue || Number.isNaN(new Date(firstDue).getTime())) {
      setNote({ kind: "error", text: "Pick a valid first due date and time." });
      return;
    }
    if (intervalDays <= 0) {
      setNote({ kind: "error", text: "Enter a positive interval." });
      return;
    }
    const updates: DueDateUpdate[] = [];
    for (const r of rows) {
      if (!r.willChange || !r.date) continue;
      const iso = r.date.toISOString();
      for (const it of schedulableItems(r.m)) {
        updates.push({ type: it.type, contentId: it.contentId as number, dueAt: iso });
      }
    }
    if (updates.length === 0) {
      setNote({ kind: "error", text: "No assignments to schedule from this module onward." });
      return;
    }
    setApplying(true);
    setNote(null);
    const result = await setModuleDueDatesAction(courseUrl, updates, acronym);
    setApplying(false);
    if ("error" in result) {
      setNote({ kind: "error", text: result.error });
      return;
    }
    if (result.failures.length > 0) {
      setNote({
        kind: "error",
        text: `Set ${result.updated} due date${result.updated === 1 ? "" : "s"}, ${result.failures.length} failed.`,
      });
      return;
    }
    onApplied(`Set due dates for ${result.updated} item${result.updated === 1 ? "" : "s"}.`);
  };

  return (
    // width/maxWidth restore this modal's pre-ModalShell size (720px, capped
    // at 95vw) instead of the shell's 980px default - see git history on
    // this file for the inline style this replaces.
    <ModalShell
      label="Schedule due dates"
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      fallbackFocusRefs={fallbackFocusRefs}
      contentStyle={{ width: "min(720px, 95vw)", maxWidth: "none" }}
    >
        <Box className={styles.previewHeader}>
          <Typography component="h3" variant="h6">Schedule due dates</Typography>
          <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
            Close
          </Button>
        </Box>

        <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ marginTop: 0 }}>
          Pick a starting module and its due date, then a spacing. Every assignment, quiz, and graded
          discussion in that module and the modules after it gets a due date, stepped by the interval.
        </Typography>

        <Box style={{ display: "grid", gap: "var(--space-3)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", justifyContent: "start" }}>
          <Box className={styles.field} style={{ minWidth: 0 }}>
            <TextField
              id="sched-anchor"
              label="Start from module"
              select
              size="small"
              value={anchorId}
              onChange={(e) => setAnchorId(Number(e.target.value))}
              sx={{ minWidth: 160, width: "100%" }}
            >
              {modules.map((m) => (
                <MenuItem key={m.id} value={m.id}>
                  {m.name}
                </MenuItem>
              ))}
            </TextField>
          </Box>
          <Box className={styles.field} style={{ minWidth: 0 }}>
            <TextField
              id="sched-first"
              label="First due date"
              type="datetime-local"
              size="small"
              value={firstDue}
              onChange={(e) => setFirstDue(e.target.value)}
              fullWidth
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Box>
          <Box className={styles.field} style={{ minWidth: 0 }}>
            <FormLabel htmlFor="sched-interval" style={{ display: "block", marginBottom: "var(--space-2)" }}>Spacing</FormLabel>
            <Box style={{ display: "grid", gap: "var(--space-2)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
              <TextField
                id="sched-interval"
                type="number"
                size="small"
                value={intervalValue}
                onChange={(e) => setIntervalValue(Number(e.target.value))}
                slotProps={{ htmlInput: { min: 1 } }}
                sx={{ width: 80 }}
              />
              <TextField
                select
                size="small"
                value={unit}
                onChange={(e) => setUnit(e.target.value as "weeks" | "days")}
                aria-label="Interval unit"
                sx={{ minWidth: 110 }}
              >
                <MenuItem value="weeks">weeks</MenuItem>
                <MenuItem value="days">days</MenuItem>
              </TextField>
            </Box>
          </Box>
        </Box>

        <Box className={styles.field}>
          <FormLabel>Preview</FormLabel>
          <Box style={{ border: "1px solid var(--field-border)", borderRadius: "var(--radius-sm)", overflow: "hidden" }}>
            {rows.map((r) => (
              <Box
                key={r.m.id}
                style={{
                  display: "grid",
                  justifyContent: "space-between",
                  gap: "var(--space-3)",
                  padding: "var(--space-2) var(--space-3)",
                  borderTop: r.i === 0 ? "none" : "1px solid var(--field-border)",
                  opacity: r.willChange ? 1 : 0.5,
                  gridAutoFlow: "column",
                  gridAutoColumns: "minmax(0, max-content)",
                }}
              >
                <Box component="span" style={{ fontWeight: 600 }}>
                  {r.m.name}
                  <Box component="span" className={styles.fieldHint} style={{ fontWeight: 400, marginLeft: "var(--space-2)" }}>
                    {r.count === 0 ? "no assignments" : `${r.count} item${r.count === 1 ? "" : "s"}`}
                  </Box>
                </Box>
                <Box component="span" className={styles.fieldHint} style={{ margin: 0, whiteSpace: "nowrap" }}>
                  {!r.willChange
                    ? r.i < anchorIndex
                      ? "unchanged"
                      : "—"
                    : r.date
                      ? r.date.toLocaleString(undefined, {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })
                      : "set a date"}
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
            disabled={applying || totalItems === 0}
          >
            {applying ? "Applying…" : `Apply to ${totalItems} item${totalItems === 1 ? "" : "s"}`}
          </Button>
          <Box component="span" className={styles.fieldHint} style={{ margin: 0 }}>
            Writes due dates to Canvas.
          </Box>
        </Box>

        {note && <Typography component="p" variant="inherit" className={note.kind === "error" ? styles.error : styles.fieldHint}>{note.text}</Typography>}
    </ModalShell>
  );
}
