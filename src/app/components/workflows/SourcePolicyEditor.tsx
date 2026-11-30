"use client";

// Composite editor for the "sourcePolicy" workflow value type: a checkbox
// list of the five material sources (checking one appends it to the order),
// up/down buttons to reorder the checked sources, and a strategy select.
// Shared by RuntimeFieldInput (run-time binding) and LiteralEditor (builder
// preset binding) - the lookahead/moduleOffset bespoke-editor precedent.
// Renders the default policy's state when `value` is empty; writes the
// user's edits as an encoded SourcePolicy string.

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { Button, Checkbox, FormControlLabel, MenuItem, TextField } from "@mui/material";
import {
  ALL_SOURCE_KINDS,
  ALL_SOURCE_STRATEGIES,
  SOURCE_KIND_LABELS,
  SOURCE_STRATEGY_LABELS,
  encodeSourcePolicy,
  resolveSourcePolicy,
  type SourceKind,
} from "@/lib/workflows/source-policy";

export default function SourcePolicyEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const policy = resolveSourcePolicy(value);
  const isDefaultShown = !value.trim();

  const commit = (order: SourceKind[], strategy: typeof policy.strategy) => {
    onChange(encodeSourcePolicy({ order, strategy }));
  };

  const toggle = (kind: SourceKind, checked: boolean) => {
    const order = checked
      ? [...policy.order.filter((k) => k !== kind), kind]
      : policy.order.filter((k) => k !== kind);
    commit(order, policy.strategy);
  };

  const move = (kind: SourceKind, direction: -1 | 1) => {
    const idx = policy.order.indexOf(kind);
    if (idx === -1) return;
    const target = idx + direction;
    if (target < 0 || target >= policy.order.length) return;
    const order = [...policy.order];
    [order[idx], order[target]] = [order[target], order[idx]];
    commit(order, policy.strategy);
  };

  return (
    <Box style={{ display: "grid", gap: "var(--space-1)", minWidth: 260, gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      {isDefaultShown && (
        <Typography component="p" variant="inherit" style={{ margin: 0, fontSize: "var(--font-size-xs)", opacity: 0.65 }}>
          Default: live LMS, then the course export, then tile topics/description - first source that yields material.
        </Typography>
      )}
      <Box style={{ display: "grid", gap: "var(--space-1)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
        {policy.order.map((kind, i) => (
          <Box key={kind} style={{ display: "grid", alignItems: "center", gap: "var(--space-1)", gridAutoFlow: "column", gridTemplateColumns: "minmax(0, 1fr) auto auto", justifyContent: "start" }}>
            <FormControlLabel
              control={<Checkbox size="small" checked onChange={() => toggle(kind, false)} />}
              label={SOURCE_KIND_LABELS[kind]}
              sx={{ minWidth: 0 }}
            />
            <Button size="small" disabled={i === 0} onClick={() => move(kind, -1)} sx={{ minWidth: 0, padding: "var(--space-1) var(--space-2)" }}>
              Up
            </Button>
            <Button
              size="small"
              disabled={i === policy.order.length - 1}
              onClick={() => move(kind, 1)}
              sx={{ minWidth: 0, padding: "var(--space-1) var(--space-2)" }}
            >
              Down
            </Button>
          </Box>
        ))}
        {ALL_SOURCE_KINDS.filter((kind) => !policy.order.includes(kind)).map((kind) => (
          <FormControlLabel
            key={kind}
            control={<Checkbox size="small" checked={false} onChange={() => toggle(kind, true)} />}
            label={SOURCE_KIND_LABELS[kind]}
          />
        ))}
      </Box>
      <TextField
        select
        size="small"
        label="Strategy"
        value={policy.strategy}
        onChange={(e) => commit(policy.order, e.target.value as (typeof ALL_SOURCE_STRATEGIES)[number])}
        sx={{ maxWidth: 320 }}
      >
        {ALL_SOURCE_STRATEGIES.map((s) => (
          <MenuItem key={s} value={s}>
            {SOURCE_STRATEGY_LABELS[s]}
          </MenuItem>
        ))}
      </TextField>
      {!isDefaultShown && (
        <Button
          type="button"
          onClick={() => onChange("")}
          style={{
            justifySelf: "start",
            background: "none",
            border: "none",
            padding: 0,
            font: "inherit",
            color: "var(--link-color)",
            cursor: "pointer",
            fontSize: "var(--font-size-xs)",
          }}
        >
          Reset to default
        </Button>
      )}
    </Box>
  );
}
