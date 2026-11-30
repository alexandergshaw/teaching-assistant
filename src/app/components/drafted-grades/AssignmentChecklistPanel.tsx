"use client";

import Box from "@mui/material/Box";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { Button } from "@mui/material";
import styles from "../../page.module.css";
import { deriveAssignmentChecklistAction, fetchCanvasMetaAction } from "../../actions";
import type { GradingRunEntry } from "@/lib/grade";
import {
  hasRenderableChecklist,
  resolveFallbackChecklistInput,
  type AssignmentChecklistSection,
} from "@/lib/grading-draft-checklist";
import { timeGradingAction } from "../grading/gradingActionSeam";

type DeriveState = { status: "idle" } | { status: "loading" } | { status: "error"; error: string };

/**
 * Per-assignment full-credit checklist, rendered once per assignment group
 * (never once per student) inline in that group's header row alongside the
 * drafted grades table. The Canvas LLM grading path already derives and
 * persists this onto the run (synthesizeFullCreditChecklist in
 * src/lib/grade/rubric.ts) - this panel mostly just displays it, as a single
 * inline toggle so it never adds height to the group header unless the
 * instructor opens it. When open, the checklist body renders full-width
 * (gridColumn: 1 / -1) so it occupies its own row below the header's grid
 * row rather than squeezing the title and student-count chip.
 *
 * For drafts that predate the checklist field, or that came from a grading
 * path that never derives one (the zip upload and embedded engine paths),
 * an instructor can derive it here on demand via an explicit button -
 * nothing here calls the LLM automatically on render. A successful
 * derivation is reported back to the parent (onChecklistDerived), which
 * persists it onto the draft so reopening this page never re-derives it.
 */
export default function AssignmentChecklistPanel({
  section,
  entry,
  onChecklistDerived,
}: {
  section: AssignmentChecklistSection;
  entry: GradingRunEntry;
  onChecklistDerived: (items: string[]) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [state, setState] = useState<DeriveState>({ status: "idle" });

  const derive = async () => {
    setState({ status: "loading" });
    try {
      let instructions = "";
      let rubric = "";

      if (entry.canvasUrl) {
        const meta = await fetchCanvasMetaAction(entry.canvasUrl);
        if (!("error" in meta) && meta.description.trim()) {
          instructions = meta.description;
          rubric = meta.rubricText || entry.run.rubricAreaNames.join("\n");
        }
      }

      if (!instructions) {
        const fallback = resolveFallbackChecklistInput(entry);
        if (!fallback) {
          setState({
            status: "error",
            error: "Not enough information is saved with this draft to derive a checklist.",
          });
          return;
        }
        instructions = fallback.instructions;
        rubric = fallback.rubric;
      }

      const res = await timeGradingAction("derive_checklist", () => deriveAssignmentChecklistAction(instructions, rubric));
      if ("error" in res) {
        setState({ status: "error", error: res.error });
        return;
      }
      setState({ status: "idle" });
      setExpanded(true);
      onChecklistDerived(res.items);
    } catch (err) {
      setState({
        status: "error",
        error: err instanceof Error ? err.message : "Could not derive a checklist.",
      });
    }
  };

  if (!hasRenderableChecklist(section.checklist)) {
    return (
      <>
        <Button size="small" variant="text" onClick={() => void derive()} disabled={state.status === "loading"} style={{ minWidth: 0 }}>
          {state.status === "loading" ? "Deriving checklist…" : "Derive checklist"}
        </Button>
        {state.status === "error" && (
          <Box component="span" className={styles.fieldHint} style={{ margin: 0, color: "var(--danger)", gridColumn: "1 / -1" }}>
            {state.error}
          </Box>
        )}
      </>
    );
  }

  return (
    <>
      <Button size="small" variant="text" onClick={() => setExpanded((v) => !v)} style={{ minWidth: 0 }}>
        {expanded ? "Hide checklist" : `Checklist (${section.checklist.length})`}
      </Button>
      {expanded && (
        <Box className={styles.draftExpand} style={{ gridColumn: "1 / -1", marginTop: "var(--space-1)" }}>
          <Box className={styles.fieldHint} style={{ margin: 0 }}>
            For full credit, a submission should:
          </Box>
          <List component="ul" disablePadding sx={{ listStyle: "revert" }} style={{ margin: 0, paddingLeft: "var(--space-4)", display: "grid", gap: "var(--space-1)" }}>
            {section.checklist.map((item, idx) => (
              <ListItem disablePadding sx={{ display: "list-item" }} key={idx} className={styles.draftFeedback} style={{ margin: 0 }}>
                {item}
              </ListItem>
            ))}
          </List>
          {section.sampleAnswer && (
            <>
              <Box className={styles.fieldHint} style={{ margin: "var(--space-1) 0 0" }}>
                Sample full-credit answer
              </Box>
              <Typography component="p" variant="inherit" className={styles.draftFeedback}>{section.sampleAnswer}</Typography>
            </>
          )}
        </Box>
      )}
    </>
  );
}
