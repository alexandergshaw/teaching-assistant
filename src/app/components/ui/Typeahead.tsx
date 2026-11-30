"use client";

import { ListItem } from "@mui/material";
import Box from "@mui/material/Box";
import Autocomplete from "@mui/material/Autocomplete";
import TextField from "@mui/material/TextField";

export interface TypeaheadOption {
  value: string;
  label: string;
  /** Optional secondary line shown under the label in the dropdown. */
  hint?: string;
}

export interface TypeaheadProps {
  options: TypeaheadOption[];
  /** The currently selected option's value (or "" for none). */
  value: string;
  /** Called with the selected option's value, or "" when cleared. */
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  loading?: boolean;
  noOptionsText?: string;
  /** Optional id for the underlying text input, so an external `<label
   * htmlFor>` (or `aria-describedby`) can point at the actual control
   * instead of at whatever id MUI's Autocomplete generates internally.
   * Omitted by every pre-existing caller, which keeps MUI's own generated
   * id exactly as before. */
  id?: string;
  /** Optional aria-describedby for the underlying text input - see `id`. */
  "aria-describedby"?: string;
  /** Optional required flag for the underlying text input - see `id`. */
  required?: boolean;
}

/** Project-wide typeahead: filter a list by name, store the underlying value. */
export default function Typeahead({
  options,
  value,
  onChange,
  label,
  placeholder,
  disabled,
  loading,
  noOptionsText,
  id,
  "aria-describedby": ariaDescribedBy,
  required,
}: TypeaheadProps) {
  const selected = options.find((o) => o.value === value) ?? null;
  return (
    <Autocomplete<TypeaheadOption>
      id={id}
      options={options}
      value={selected}
      onChange={(_, opt) => onChange(opt ? opt.value : "")}
      getOptionLabel={(o) => o.label}
      isOptionEqualToValue={(a, b) => a.value === b.value}
      disabled={disabled}
      loading={loading}
      fullWidth
      size="small"
      noOptionsText={noOptionsText}
      slotProps={{
        paper: {
          sx: {
            // AM3: a floating light surface now needs a border, since
            // --shadow-md alone no longer separates from the flat page
            // background the way it did over the old gradient.
            borderRadius: "var(--radius-md)",
            boxShadow: "var(--shadow-md)",
            border: "1px solid var(--card-border)",
          },
        },
        listbox: {
          sx: {
            "& .MuiAutocomplete-option": { minHeight: "var(--control-height-md)" },
          },
        },
      }}
      renderOption={(props, o) => (
        <ListItem disablePadding sx={{ display: "list-item" }} {...(props as React.HTMLAttributes<HTMLLIElement>)} key={o.value}>
          <Box component="span" style={{ display: "grid", alignContent: "start", gridAutoFlow: "row" }}>
            <Box component="span">{o.label}</Box>
            {o.hint ? (
              <Box component="span" style={{ fontSize: "var(--font-size-xs)", color: "var(--text-secondary)" }}>{o.hint}</Box>
            ) : null}
          </Box>
        </ListItem>
      )}
      renderInput={(params) => (
        // Autocomplete supplies the same ID to the input, label and listbox.
        // Merge the description into its native input slot to retain that wiring.
        <TextField
          {...params}
          required={required}
          label={label}
          placeholder={placeholder}
          slotProps={{
            ...params.slotProps,
            htmlInput: { ...params.slotProps.htmlInput, "aria-describedby": ariaDescribedBy },
          }}
        />
      )}
    />
  );
}
