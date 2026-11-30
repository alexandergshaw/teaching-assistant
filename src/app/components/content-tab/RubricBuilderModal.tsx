"use client";

import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { useEffect, useState } from "react";
import type { RefObject } from "react";
import {
  bulkAssociateRubricAction,
  createRubricAction,
  getRubricAction,
  updateRubricAction,
} from "../../actions";
import type { RubricCriterionInput } from "@/lib/canvas-modules";
import { Box, Button, IconButton, TextField } from "@mui/material";
import styles from "../../page.module.css";
import type { EditCriterion, EditRating } from "./types";
import { defaultCriterion, nextRubricKey } from "./utils";
import { ModalShell } from "../ui/ModalShell";
import { LoadingStatus } from "@/app/components/ui/AppLoading";

export function RubricBuilderModal({
  courseUrl,
  acronym,
  assignments,
  rubricId,
  onClose,
  onCreated,
  restoreFocusRef,
  fallbackFocusRefs,
}: {
  courseUrl: string;
  acronym?: string;
  assignments: Array<{ id: string; title: string; points: number | null }>;
  rubricId?: number;
  onClose: () => void;
  onCreated: (title: string, associated: number) => void;
  /** Opener to restore focus to on close, captured by the caller at click
   * time - forwarded to ModalShell (see its own props for the full rules). */
  restoreFocusRef?: RefObject<HTMLElement | null>;
  /** Fallback candidates tried after restoreFocusRef - see ModalShell. */
  fallbackFocusRefs?: readonly RefObject<HTMLElement | null>[];
}) {
  const editing = rubricId != null;
  const [title, setTitle] = useState("");
  // Percentage mode (default for new rubrics): criteria sum to 100% and are
  // scaled to each assignment's point total on apply. Editing loads raw points.
  const [mode, setMode] = useState<"percent" | "points">(editing ? "points" : "percent");
  const [criteria, setCriteria] = useState<EditCriterion[]>(() => (editing ? [] : [defaultCriterion(mode)]));
  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const unit = mode === "percent" ? "%" : "pts";

  useEffect(() => {
    if (!editing || rubricId == null) return;
    let cancelled = false;
    (async () => {
      const result = await getRubricAction(courseUrl, rubricId, acronym);
      if (cancelled) return;
      if ("error" in result) {
        setNote({ kind: "error", text: result.error });
        setLoading(false);
        return;
      }
      setTitle(result.rubric.title);
      setCriteria(
        result.rubric.criteria.map((c) => ({
          key: nextRubricKey(),
          description: c.description,
          points: c.points,
          ratings: c.ratings.map((r) => ({
            key: nextRubricKey(),
            description: r.description,
            longDescription: r.longDescription ?? "",
            points: r.points,
          })),
        }))
      );
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [editing, rubricId, courseUrl, acronym]);

  const patchCrit = (key: string, p: Partial<EditCriterion>) =>
    setCriteria((cs) => cs.map((c) => (c.key === key ? { ...c, ...p } : c)));
  const patchRating = (ck: string, rk: string, p: Partial<EditRating>) =>
    setCriteria((cs) => cs.map((c) => (c.key !== ck ? c : { ...c, ratings: c.ratings.map((r) => (r.key === rk ? { ...r, ...p } : r)) })));
  const addCriterion = () => setCriteria((cs) => [...cs, defaultCriterion(mode)]);
  const removeCriterion = (key: string) => setCriteria((cs) => (cs.length > 1 ? cs.filter((c) => c.key !== key) : cs));
  const addRating = (ck: string) =>
    setCriteria((cs) => cs.map((c) => (c.key === ck ? { ...c, ratings: [...c.ratings, { key: nextRubricKey(), description: "", longDescription: "", points: 0 }] } : c)));
  const removeRating = (ck: string, rk: string) =>
    setCriteria((cs) => cs.map((c) => (c.key !== ck ? c : { ...c, ratings: c.ratings.length > 1 ? c.ratings.filter((r) => r.key !== rk) : c.ratings })));

  // Rescale a criterion's rating tiers so its top tier equals `newPts` (others
  // scale proportionally; if all tiers are 0, the first tier takes the value).
  const scaleTiers = (c: EditCriterion, newPts: number): EditCriterion => {
    const oldMax = c.ratings.reduce((m, r) => Math.max(m, Number.isFinite(r.points) ? r.points : 0), 0);
    const ratings =
      oldMax > 0
        ? c.ratings.map((r) => ({ ...r, points: Math.round(((Number.isFinite(r.points) ? r.points : 0) * newPts) / oldMax) }))
        : c.ratings.map((r, i) => ({ ...r, points: i === 0 ? newPts : 0 }));
    return { ...c, points: newPts, ratings };
  };

  // Percentage mode: after a criterion's % is edited, scale its tiers to that %
  // and rebalance the other criteria proportionally so the rubric stays at 100%.
  const rebalanceCriterion = (key: string) =>
    setCriteria((cs) => {
      const target = cs.find((c) => c.key === key);
      if (!target) return cs;
      const clamped = Math.max(0, Math.min(100, Number.isFinite(target.points) ? target.points : 0));
      const others = cs.filter((c) => c.key !== key);
      const othersSum = others.reduce((s, c) => s + (Number.isFinite(c.points) ? c.points : 0), 0);
      const remaining = 100 - clamped;
      return cs.map((c) => {
        if (c.key === key) return scaleTiers(c, clamped);
        if (others.length === 0) return c;
        const share =
          othersSum > 0
            ? Math.round(((Number.isFinite(c.points) ? c.points : 0) * remaining) / othersSum)
            : Math.round(remaining / others.length);
        return scaleTiers(c, Math.max(0, share));
      });
    });

  const total = criteria.reduce((s, c) => s + (Number.isFinite(c.points) ? c.points : 0), 0);

  // Build criteria with the given numbers as points (rounded). `scale` converts a
  // percentage value to points for a specific assignment.
  const buildCriteria = (scale: (v: number) => number): RubricCriterionInput[] =>
    criteria.map((c) => ({
      description: c.description.trim() || "Criterion",
      points: scale(Number.isFinite(c.points) ? c.points : 0),
      ratings: c.ratings.map((r) => ({
        description: r.description.trim() || `${r.points}${unit}`,
        longDescription: r.longDescription.trim() || undefined,
        points: scale(Number.isFinite(r.points) ? r.points : 0),
      })),
    }));

  const handleCreate = async () => {
    if (!title.trim()) {
      setNote({ kind: "error", text: "Give the rubric a title." });
      return;
    }
    setSaving(true);
    setNote(null);

    // Editing: update the rubric's criteria/tiers in place (points as entered).
    if (editing && rubricId != null) {
      const result = await updateRubricAction(courseUrl, rubricId, { title: title.trim(), criteria: buildCriteria((v) => v) }, acronym);
      setSaving(false);
      if ("error" in result) {
        setNote({ kind: "error", text: result.error });
        return;
      }
      onCreated(title.trim(), 0);
      return;
    }

    // Percentage mode with assignments: a per-assignment rubric scaled to that
    // assignment's point total, so different totals each get a correct rubric.
    if (mode === "percent" && assignments.length > 0) {
      let associated = 0;
      const failed: string[] = [];
      for (const a of assignments) {
        const total = a.points != null && a.points > 0 ? a.points : 100;
        const scaled = buildCriteria((pct) => Math.round((pct / 100) * total));
        const result = await createRubricAction(
          courseUrl,
          { title: title.trim(), criteria: scaled, associateAssignmentId: Number(a.id), useForGrading: true },
          acronym
        );
        if ("error" in result) failed.push(a.title);
        else associated += 1;
      }
      setSaving(false);
      if (associated === 0) {
        setNote({ kind: "error", text: `Could not create the rubric${failed.length ? `: ${failed[0]}` : "."}` });
        return;
      }
      onCreated(title.trim(), associated);
      return;
    }

    // Point mode, or percentage mode with no assignments: one rubric using the
    // entered numbers as points (percentages become an out-of-100 rubric).
    const result = await createRubricAction(courseUrl, { title: title.trim(), criteria: buildCriteria((v) => v) }, acronym);
    if ("error" in result) {
      setSaving(false);
      setNote({ kind: "error", text: result.error });
      return;
    }
    let associated = 0;
    if (assignments.length > 0) {
      const assoc = await bulkAssociateRubricAction(courseUrl, result.rubric.id, assignments.map((a) => a.id), acronym);
      if ("error" in assoc) {
        setSaving(false);
        setNote({ kind: "error", text: `Rubric created, but could not associate it: ${assoc.error}` });
        return;
      }
      associated = assoc.updated;
    }
    setSaving(false);
    onCreated(result.rubric.title, associated);
  };

  return (
    // width/maxWidth restore this modal's pre-ModalShell size (760px, capped
    // at 95vw) instead of the shell's 980px default - see git history on
    // this file for the inline style this replaces.
    <ModalShell
      label={editing ? "Edit rubric" : "New rubric"}
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      fallbackFocusRefs={fallbackFocusRefs}
      contentStyle={{ width: "min(760px, 95vw)", maxWidth: "none" }}
    >
        <Box className={styles.previewHeader}>
          <Typography component="h3" variant="h6">{editing ? "Edit rubric" : "New rubric"}</Typography>
          <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
            Close
          </Button>
        </Box>

        <Box style={{ display: "grid", gap: "var(--space-3)", maxHeight: "68vh", overflowY: "auto", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
          <Box className={styles.field}>
            <FormLabel htmlFor="rubric-title">Title</FormLabel>
            <TextField id="rubric-title" type="text" size="small" fullWidth value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Essay rubric" />
          </Box>

          {loading && <LoadingStatus component="p" className={styles.fieldHint} style={{ margin: 0 }}>Loading rubric…</LoadingStatus>}

          {!editing && (
            <>
              <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                <Box component="span" className={styles.bulkLabel} style={{ minWidth: 0 }}>Mode</Box>
                <Button variant={mode === "percent" ? "contained" : "outlined"} size="small" onClick={() => setMode("percent")}>
                  Percentage
                </Button>
                <Button variant={mode === "points" ? "contained" : "outlined"} size="small" onClick={() => setMode("points")}>
                  Points
                </Button>
              </Box>

              <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>
                {assignments.length > 0
                  ? mode === "percent"
                    ? `Criteria are percentages; on apply they are scaled to each of the ${assignments.length} selected assignment${assignments.length === 1 ? "'s" : "s'"} point total (one scaled rubric per assignment, so different totals are handled).`
                    : `Will be associated with ${assignments.length} selected assignment${assignments.length === 1 ? "" : "s"} and used for grading.`
                  : mode === "percent"
                    ? "No assignments selected — a single out-of-100 rubric will be created to associate later."
                    : "No assignments selected — the rubric will be created and available to associate later."}
              </Typography>
            </>
          )}

          {criteria.map((c, ci) => (
            <Box key={c.key} style={{ border: "1px solid var(--card-border)", borderRadius: "var(--radius-sm)", padding: "var(--space-3)", display: "grid", gap: "var(--space-2)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
              <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
                <Box component="span" className={styles.ccCount}>Criterion {ci + 1}</Box>
                <Box component="span" style={{ minWidth: 0 }} />
                <Box component="span" className={styles.bulkField}>
                  <TextField
                    type="number"
                    size="small"
                    slotProps={{ input: { style: { width: 72 } } }}
                    value={c.points}
                    onChange={(e) => patchCrit(c.key, { points: Number(e.target.value) })}
                    onBlur={() => {
                      if (mode === "percent") rebalanceCriterion(c.key);
                    }}
                    aria-label={`Criterion ${ci + 1} ${mode === "percent" ? "percent" : "points"}`}
                  />
                  <Box component="span" className={styles.ccCount}>{unit}</Box>
                </Box>
                {criteria.length > 1 && (
                  <Button variant="outlined" size="small" color="error" onClick={() => removeCriterion(c.key)}>
                    Remove
                  </Button>
                )}
              </Box>
              <TextField
                type="text"
                size="small"
                fullWidth
                placeholder="What this criterion measures"
                value={c.description}
                onChange={(e) => patchCrit(c.key, { description: e.target.value })}
              />
              <Box component="span" className={styles.ccCount}>Rating tiers</Box>
              {c.ratings.map((r) => (
                <Box key={r.key} style={{ display: "grid", gap: "var(--space-1)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start", containerType: "inline-size" }}>
                  <Box sx={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridTemplateColumns: "minmax(0, 1fr)", justifyItems: "start", "& > .MuiTextField-root": { width: "100%" }, "@container (min-width: 340px)": { gridTemplateColumns: `minmax(0, 1fr) auto${c.ratings.length > 1 ? " auto" : ""}`, justifyItems: "stretch" } }}>
                    <TextField
                      type="text"
                      size="small"
                      style={{ minWidth: 150 }}
                      placeholder="Tier label (e.g. Excellent)"
                      value={r.description}
                      onChange={(e) => patchRating(c.key, r.key, { description: e.target.value })}
                    />
                    <Box component="span" className={styles.bulkField}>
                      <TextField
                        type="number"
                        size="small"
                        slotProps={{ input: { style: { width: 70 } } }}
                        value={r.points}
                        onChange={(e) => patchRating(c.key, r.key, { points: Number(e.target.value) })}
                        aria-label="Tier value"
                      />
                      <Box component="span" className={styles.ccCount}>{unit}</Box>
                    </Box>
                    {c.ratings.length > 1 && (
                      <IconButton size="small" title="Remove tier" aria-label="Remove tier" onClick={() => removeRating(c.key, r.key)}>
                        &times;
                      </IconButton>
                    )}
                  </Box>
                  <TextField
                    multiline
                    minRows={3}
                    fullWidth
                    size="small"
                    placeholder="Tier description (optional — the detail shown to students for this level)"
                    value={r.longDescription}
                    onChange={(e) => patchRating(c.key, r.key, { longDescription: e.target.value })}
                    aria-label="Tier description"
                  />
                </Box>
              ))}
              <Button variant="outlined" size="small" style={{ justifySelf: "start" }} onClick={() => addRating(c.key)}>
                Add tier
              </Button>
            </Box>
          ))}

          <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
            <Button variant="outlined" size="small" onClick={addCriterion}>
              Add criterion
            </Button>
            <Box component="span" className={styles.fieldHint} style={{ margin: 0 }}>
              Overall rubric: {total}{unit}{mode === "percent" ? " (aim for 100%)" : " (sum of criteria)"}
            </Box>
          </Box>

          <Box style={{ display: "grid", gap: "var(--space-3)", alignItems: "center", paddingTop: "var(--space-2)", borderTop: "1px solid var(--card-border)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
            <Button variant="contained" size="small" onClick={() => void handleCreate()} loading={saving} loadingPosition="start" disabled={saving || loading || !title.trim()}>
              {saving
                ? "Saving…"
                : editing
                  ? "Save changes"
                  : assignments.length > 0
                    ? "Create & associate"
                    : "Create rubric"}
            </Button>
          </Box>
          {note && <Typography component="p" variant="inherit" className={note.kind === "error" ? styles.error : styles.fieldHint}>{note.text}</Typography>}
        </Box>
    </ModalShell>
  );
}



// ── Module tree ────────────────────────────────────────────────────────────---

