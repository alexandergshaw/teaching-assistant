"use client";

import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import type { AssignmentPlan } from "../actions";
import {
  planHasEdits,
  isRegenerateConfirmArmed,
  regenerateButtonLabel,
  regenerateTooltip,
  type RegenerateArmed,
} from "./lecture-planning-decisions";

type Props = {
  plans: AssignmentPlan[];
  originalPlans: AssignmentPlan[];
  regeneratingIndex: number | null;
  regenerateArmed: RegenerateArmed;
  onSelect: (index: number, trigger: HTMLButtonElement) => void;
  onRegenerateClick: (index: number) => void;
};

// Extracted from LecturePlanningTab.tsx: keeps that file under this project's
// 1000-line cap, and fixes two audit findings that live entirely inside this
// list:
//
// A4 - each card used to be `<li role="button" tabIndex={0}>` wrapping a REAL
// `<button>` (invalid nesting - a button cannot contain a button), and the
// Space-key handler on the li never called preventDefault(), so pressing
// Space also scrolled the page. Now the `<li>` is a plain container with no
// role/tabIndex/onKeyDown; the clickable title area is a real `<button>`,
// and Regenerate is a SIBLING button, never nested inside it - so the
// stopPropagation() workarounds the old nesting needed are gone too.
//
// BLOCKER 2 - Regenerate used to overwrite the plan AND its reset-snapshot
// unconfirmed. Confirmation now only appears when the card actually HAS
// edits (planHasEdits) - an unedited card still regenerates on the first
// click, since there is nothing at risk to confirm.
export default function LecturePlanCardList({
  plans,
  originalPlans,
  regeneratingIndex,
  regenerateArmed,
  onSelect,
  onRegenerateClick,
}: Props) {
  return (
    <List component="ul" disablePadding sx={{ listStyle: "revert" }} style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", alignContent: "start", gridAutoFlow: "row", gap: "var(--space-2)" }}>
      {plans.map((plan, i) => {
        const badges: string[] = [];
        if (!plan.slidesFailed) {
          badges.push(`${plan.slides.length + 1} slide${plan.slides.length !== 0 ? "s" : ""}`);
        }
        if (plan.moduleIntroduction) badges.push("Module Intro");
        if (plan.assignmentInstructions) badges.push("Instructions");

        const original = originalPlans[i];
        const hasEdits = original ? planHasEdits(plan, original) : false;
        const confirmArmed = isRegenerateConfirmArmed(regenerateArmed, i, plan);

        return (
          <ListItem disablePadding sx={{ display: "list-item" }}
            key={plan.assignmentName}
            style={{
              background: "var(--field-background)",
              border: "1px solid var(--field-border)",
              borderRadius: "var(--radius-md)",
              padding: "var(--space-3) var(--space-4)",
              display: "grid", alignContent: "start",
              gridAutoFlow: "row",
              gap: "var(--space-1)",
            }}
          >
            <Button
              type="button"
              onClick={(event) => onSelect(i, event.currentTarget)}
              style={{
                border: 0,
                background: "transparent",
                cursor: "pointer",
                font: "inherit",
                textAlign: "start",
                padding: 0,
                display: "grid", alignContent: "start",
                gridAutoFlow: "row",
                gap: "var(--space-1)",
                width: "100%",
              }}
            >
              <Box component="span" style={{ fontWeight: 600, color: "var(--text-primary)" }}>
                {plan.presentationTitle}
              </Box>
              <Box component="span" style={{ fontSize: "var(--font-size-sm)", color: "var(--text-secondary)", fontWeight: 500 }}>
                {plan.assignmentName}
              </Box>
              <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-1)", alignContent: "start", marginTop: "var(--space-1)" }}>
                {plan.slidesFailed && (
                  <Box component="span"
                    style={{
                      fontSize: "var(--font-size-xs)",
                      fontWeight: 500,
                      padding: "var(--space-1) var(--space-2)",
                      borderRadius: "var(--radius-pill)",
                      background: "color-mix(in srgb, var(--warning) 14%, transparent 86%)",
                      color: "var(--warning-ink)",
                      border: "1px solid color-mix(in srgb, var(--warning) 35%, transparent 65%)",
                    }}
                  >
                    Slides failed
                  </Box>
                )}
                {badges.map((badge) => (
                  <Box component="span"
                    key={badge}
                    style={{
                      fontSize: "var(--font-size-xs)",
                      fontWeight: 500,
                      padding: "var(--space-1) var(--space-2)",
                      borderRadius: "var(--radius-pill)",
                      background: "color-mix(in srgb, var(--accent) 12%, transparent 88%)",
                      color: "var(--accent-ink)",
                      border: "1px solid color-mix(in srgb, var(--accent) 25%, transparent 75%)",
                    }}
                  >
                    {badge}
                  </Box>
                ))}
              </Box>
            </Button>
            <Button
              variant="outlined"
              size="small"
              onClick={() => onRegenerateClick(i)}
              disabled={regeneratingIndex !== null}
              title={regenerateTooltip({ hasEdits, confirmArmed })}
              sx={{
                alignSelf: "flex-start",
                marginTop: 1,
                opacity: regeneratingIndex !== null && regeneratingIndex !== i ? 0.5 : 1,
              }}
            >
              {regenerateButtonLabel({ regenerating: regeneratingIndex === i, confirmArmed })}
            </Button>
            {confirmArmed && (
              <Typography component="p" variant="inherit" role="alert" style={{ margin: 0, fontSize: "var(--font-size-xs)", color: "var(--danger)" }}>
                This module has unsaved edits. Click Regenerate again to discard them.
              </Typography>
            )}
          </ListItem>
        );
      })}
    </List>
  );
}
