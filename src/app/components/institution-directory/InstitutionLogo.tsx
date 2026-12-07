"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import { institutionLogoSrc } from "@/lib/institution-logo";

/** Decorative next to the institution's visible name; text remains the fallback. */
export default function InstitutionLogo({ src, label, size = 28 }: { src?: string | null; label: string; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const safe = institutionLogoSrc(src);
  if (!safe || failed === safe) return null;
  return <Box component="img" src={safe} alt="" aria-hidden="true" title={`${label} logo`} width={size} height={size}
    onError={() => setFailed(safe)} sx={{ display: "block", objectFit: "contain", maxWidth: "100%", flexShrink: 0 }} />;
}
