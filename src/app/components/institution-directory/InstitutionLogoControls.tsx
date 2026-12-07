"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Box, Button, SvgIcon, Typography } from "@mui/material";
import type { InstitutionDirectoryRecord } from "@/lib/institution-directory";
import { INSTITUTION_LOGO_INPUT_BYTES, institutionLogoSrc } from "@/lib/institution-logo";
import { recordInstitutionDirectoryDiagnostic } from "@/lib/institution-directory-diagnostics";

export default function InstitutionLogoControls({ account, record, disabled, onChanged }: {
  account: string; record: InstitutionDirectoryRecord; disabled: boolean; onChanged: () => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const latch = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const hintId = useId();
  useEffect(() => () => { sequence.current++; request.current?.abort(); }, [account, record.createdAt]);
  const save = async (file: File | null) => {
    if (latch.current || !record.createdAt) return;
    if (file && (file.size > INSTITUTION_LOGO_INPUT_BYTES || !["image/png", "image/jpeg", "image/webp"].includes(file.type))) {
      setError("Choose one PNG, JPEG or WebP image no larger than 1 MB."); return;
    }
    latch.current = true;
    const id = ++sequence.current;
    const controller = new AbortController(); request.current = controller;
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 12_000);
    setBusy(true); setError("");
    const operation = file ? "save-logo" : "remove-logo";
    const started = performance.now();
    try {
      const response = await fetch("/api/institution-logo", {
        method: file ? "PUT" : "DELETE", credentials: "same-origin", cache: "no-store", signal: controller.signal,
        headers: { "x-directory-owner": account, "x-institution-acronym": record.profile.acronym,
          "x-profile-created-at": record.createdAt, "x-logo-revision": String(record.logoRevision ?? 0),
          ...(file ? { "content-type": file.type } : {}) }, ...(file ? { body: file } : {}),
      });
      const result = await response.json();
      if (controller.signal.aborted || id !== sequence.current) return;
      if (!response.ok) throw new Error(result.error || "The logo could not be saved.");
      if (result.ownerId !== account || result.acronym !== record.profile.acronym || result.createdAt !== record.createdAt ||
          result.logoRevision !== (record.logoRevision ?? 0) + 1 || (result.logoSrc !== null && !institutionLogoSrc(result.logoSrc))) throw new Error("The logo response could not be verified. Refresh the directory.");
      recordInstitutionDirectoryDiagnostic(operation, "success", "logo", undefined, { durationMs: performance.now() - started });
      await onChanged();
    } catch (caught) {
      if ((!controller.signal.aborted || timedOut) && id === sequence.current) {
        setError(timedOut ? "Saving the logo took too long. Refresh the directory before trying again." : caught instanceof Error ? caught.message : "The logo could not be saved.");
        recordInstitutionDirectoryDiagnostic(operation, "failure", "logo", "storage", { durationMs: performance.now() - started });
      }
    } finally {
      clearTimeout(timeout);
      if (id === sequence.current) { latch.current = false; setBusy(false); }
    }
  };
  return <Box sx={{ display: "grid", gap: 0.5 }}>
    <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={event => {
      const file = event.target.files?.[0]; event.target.value = ""; if (file) void save(file);
    }} />
    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(7rem,max-content))", gap: 0.5 }}>
      <Button size="small" disabled={disabled || busy || !record.createdAt} aria-describedby={hintId} aria-label={`${record.logoSrc ? "Replace" : "Upload"} logo for ${record.profile.fullName || record.profile.acronym}`} onClick={() => input.current?.click()}
        startIcon={<SvgIcon><path d="M5 20h14v-2H5v2zm7-18L5 9h4v6h6V9h4l-7-7z" /></SvgIcon>}>{record.logoSrc ? "Replace logo" : "Upload logo"}</Button>
      {record.logoSrc && <Button size="small" disabled={disabled || busy} aria-label={`Remove logo for ${record.profile.fullName || record.profile.acronym}`} onClick={() => void save(null)}
        startIcon={<SvgIcon><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" /></SvgIcon>}>Remove logo</Button>}
    </Box>
    <Typography id={hintId} variant="caption">PNG, JPEG or WebP, up to 1 MB. Transparent logos are supported.</Typography>
    {busy && <Typography role="status" variant="caption">Saving logo...</Typography>}
    {error && <Typography role="alert" variant="caption" color="error">{error}</Typography>}
  </Box>;
}
