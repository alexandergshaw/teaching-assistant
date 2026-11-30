"use client";

import Checkbox from "@mui/material/Checkbox";
import { InputBase, type InputBaseComponentProps, styled } from "@mui/material";
import type { ComponentPropsWithRef, ReactNode } from "react";

function ControlContent({ children }: { children?: ReactNode }) {
  return children;
}

// Keep the Material input state and native field in one DOM element. The app's
// existing CSS controls spacing, focus, and direct-child grid placement.
const inputSlots = { root: ControlContent, input: "input" } as const;
const textareaSlots = { root: ControlContent, input: "textarea" } as const;
const selectSlots = { root: ControlContent, input: "select" } as const;
const VisibleFileInput = styled("input")(({ theme }) => {
  const palette = (theme.vars ?? theme).palette;
  return {
    maxWidth: "100%",
    "&::file-selector-button": {
      font: "inherit",
      fontWeight: theme.typography.fontWeightMedium,
      marginInlineEnd: theme.spacing(1),
      padding: theme.spacing(0.5, 1.25),
      border: `1px solid ${palette.divider}`,
      borderRadius: theme.shape.borderRadius,
      backgroundColor: palette.background.paper,
      color: palette.text.primary,
      cursor: "pointer",
    },
    "&:not(:disabled)::file-selector-button:hover": { backgroundColor: palette.action.hover },
    "&:disabled::file-selector-button": { color: palette.text.disabled, cursor: "default" },
  };
});
const fileSlots = { root: ControlContent, input: VisibleFileInput } as const;

export function AppInput({ ref, disabled, required, ...props }: ComponentPropsWithRef<"input">) {
  return (
    <InputBase
      slots={props.type === "file" ? fileSlots : inputSlots}
      inputRef={ref}
      inputProps={props}
      disabled={disabled ?? false}
      required={required ?? false}
      disableInjectingGlobalStyles
    />
  );
}

export function AppTextarea({ ref, disabled, required, ...props }: ComponentPropsWithRef<"textarea">) {
  return (
    <InputBase
      slots={textareaSlots}
      inputRef={ref}
      inputProps={{ ...props, type: undefined }}
      disabled={disabled ?? false}
      required={required ?? false}
      disableInjectingGlobalStyles
      inputComponent="textarea"
      multiline
    />
  );
}

export function AppSelect({ ref, disabled, required, ...props }: ComponentPropsWithRef<"select">) {
  // The native slot retains DOM options, native keyboard selection, and
  // form submission. This also keeps options inside their original scope.
  const inputProps = { ...props, type: undefined } as InputBaseComponentProps;
  return (
    <InputBase
      slots={selectSlots}
      inputRef={ref}
      inputProps={inputProps}
      disabled={disabled ?? false}
      required={required ?? false}
      disableInjectingGlobalStyles
    />
  );
}

export function AppCheckbox({
  ref, type = "checkbox", className, style, id, name, value, checked, defaultChecked, disabled,
  readOnly, required, onChange, ...props
}: Omit<ComponentPropsWithRef<"input">, "type"> & { type?: "checkbox" }) {
  return (
    <Checkbox
      id={id}
      name={name}
      value={value}
      checked={checked}
      defaultChecked={defaultChecked}
      disabled={disabled ?? false}
      readOnly={readOnly}
      required={required}
      onChange={onChange}
      className={className}
      style={style}
      disableRipple
      slotProps={{ input: { ...props, ref, type } }}
      sx={{
        padding: 0,
        "& .MuiSvgIcon-root": { fontSize: "1em" },
        "&:has(input:focus-visible)": { outline: "2px solid currentColor", outlineOffset: "2px" },
      }}
    />
  );
}
