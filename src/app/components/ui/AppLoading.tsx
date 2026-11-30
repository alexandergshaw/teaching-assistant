import { Box, CircularProgress, LinearProgress, Skeleton } from "@mui/material";
import type { LinearProgressProps } from "@mui/material/LinearProgress";
import type { SxProps, Theme } from "@mui/material/styles";
import type { CSSProperties, ReactNode } from "react";

const reducedMotion = "@media (prefers-reduced-motion: reduce)";

type SpinnerProps = {
  size?: number;
  sx?: SxProps<Theme>;
};

/** Pair with visible status text or a button's accessible name. */
export function LoadingSpinner({ size = 18, sx = [] }: SpinnerProps) {
  return (
    <CircularProgress
      aria-hidden="true"
      color="inherit"
      size={size}
      sx={[
        {
          flexShrink: 0,
          verticalAlign: "middle",
          [reducedMotion]: {
            animation: "none",
            "& .MuiCircularProgress-circle": {
              animation: "none",
              strokeDasharray: "80px, 200px",
            },
          },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}

type StatusProps = {
  children: ReactNode;
  className?: string;
  component?: "div" | "p" | "span";
  id?: string;
  layout?: "inline" | "block";
  size?: number;
  style?: CSSProperties;
  sx?: SxProps<Theme>;
};

/** Keep the live text outside the region that is marked busy. */
export function LoadingStatus({
  children, className, component = "div", id, layout = "inline", size, style, sx = [],
}: StatusProps) {
  return (
    <Box
      component={component}
      id={id}
      className={className}
      role="status"
      aria-atomic="true"
      style={style}
      sx={[
        {
          display: layout === "block" ? "grid" : "inline-grid",
          gridTemplateColumns: "max-content minmax(0, max-content)",
          alignItems: "center",
          justifyContent: layout === "block" ? "center" : undefined,
          color: "text.secondary",
          gap: "var(--space-2)",
          ...(layout === "block" ? { py: "var(--space-4)" } : {}),
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <LoadingSpinner size={size} />
      <Box component="span">{children}</Box>
    </Box>
  );
}

type ProgressName =
  | { "aria-label": string }
  | { "aria-labelledby": string }
  | { "aria-hidden": true | "true" };

type ProgressProps = ProgressName & Pick<LinearProgressProps,
  "className" | "color" | "id" | "style" | "sx"
> & {
  value?: number | null;
  max?: number;
  "aria-valuetext"?: string;
};

/** A missing or invalid measurement is indeterminate. A measured zero is determinate. */
export function LoadingProgress({
  value, max = 100, "aria-valuetext": valueText, sx = [], ...props
}: ProgressProps) {
  const measured = typeof value === "number" && Number.isFinite(value) && Number.isFinite(max) && max > 0;
  return (
    <LinearProgress
      {...props}
      variant={measured ? "determinate" : "indeterminate"}
      value={measured ? Math.max(0, Math.min(value, max)) : undefined}
      max={measured ? max : undefined}
      aria-valuetext={measured ? valueText : undefined}
      sx={[
        {
          borderRadius: 1,
          [reducedMotion]: {
            "& .MuiLinearProgress-bar": { transition: "none", animation: "none" },
            "&.MuiLinearProgress-indeterminate .MuiLinearProgress-bar1": { width: "35%", left: 0 },
            "&.MuiLinearProgress-indeterminate .MuiLinearProgress-bar2": { display: "none" },
          },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}

/** Retains space for upcoming text. Keep its descriptive caption visible. */
export function LoadingTextPlaceholder() {
  return (
    <Box aria-hidden="true" sx={{ display: "grid", gap: "var(--space-1)", pb: "var(--space-1)" }}>
      {["92%", "78%", "55%"].map((width) => (
        <Skeleton key={width} variant="rounded" animation={false} width={width} height={10} />
      ))}
    </Box>
  );
}
