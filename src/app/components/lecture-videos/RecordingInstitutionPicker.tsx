"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Button, MenuItem, TextField } from "@mui/material";
import { listInstitutionDirectoryAction } from "@/app/actions/institution-directory";
import { directoryLoaderForAccount } from "../institution-directory/directory-loader";

export default function RecordingInstitutionPicker({ account, active, disabled, value, onChange }: {
  account: string;
  active: boolean;
  disabled: boolean;
  value: string;
  onChange: (acronym: string) => void;
}) {
  const [loader] = useState(() => directoryLoaderForAccount(account, listInstitutionDirectoryAction));
  const { data, error, loading } = useSyncExternalStore(loader.subscribe, loader.getSnapshot, loader.getSnapshot);
  useEffect(() => { if (active) void loader.load(); }, [active, loader]);
  const records = data?.records ?? [];
  return <>
    <TextField select size="small" label="Institution" value={value} disabled={disabled || !data}
      onChange={(event) => onChange(event.target.value)}
      slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
      <MenuItem value="">{loading && !data ? "Loading institutions…" : "No institution"}</MenuItem>
      {value && !records.some(({ profile }) => profile.acronym === value) && <MenuItem value={value}>{value}</MenuItem>}
      {records.map(({ profile }) => <MenuItem key={profile.acronym} value={profile.acronym}>{profile.fullName || profile.acronym}</MenuItem>)}
    </TextField>
    {error && <Alert severity="warning" action={<Button onClick={() => void loader.load(true)}>Retry</Button>}>{error}</Alert>}
  </>;
}
