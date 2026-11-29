"use client";

import { Alert, Button, MenuItem, TextField } from "@mui/material";
import { useRecordingInstitutionLookup } from "./useLectureInstitutionDecks";

export default function RecordingInstitutionPicker({ account, active, disabled, value, onChange }: {
  account: string;
  active: boolean;
  disabled: boolean;
  value: string;
  onChange: (acronym: string) => void;
}) {
  const { rows, loading, error, refresh } = useRecordingInstitutionLookup("institutions", account, active);
  const options = rows ?? [];
  return <>
    <TextField select size="small" label="Institution" value={value} disabled={disabled || !rows}
      onChange={(event) => onChange(event.target.value)}
      slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
      <MenuItem value="">{loading && !rows ? "Loading institutions…" : "No institution"}</MenuItem>
      {value && !options.some(({ acronym }) => acronym === value) && <MenuItem value={value}>{value}</MenuItem>}
      {options.map(({ acronym, fullName }) => <MenuItem key={acronym} value={acronym}>{fullName || acronym}</MenuItem>)}
    </TextField>
    {error && <Alert severity="warning" action={<Button onClick={refresh}>Retry</Button>}>{error}</Alert>}
  </>;
}
