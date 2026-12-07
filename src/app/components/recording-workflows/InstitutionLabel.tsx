"use client";

import Box from "@mui/material/Box";
import type { ManagedInstitution } from "@/lib/recorded-workflow-manager";
import { institutionLogoSrc } from "@/lib/institution-logo";
import InstitutionLogo from "../institution-directory/InstitutionLogo";

export default function InstitutionLabel({ institution, fallback = "Institution unavailable" }: { institution?: ManagedInstitution; fallback?: string }) {
  const source = institutionLogoSrc(institution?.logoSrc);
  return <Box component="span" sx={{ display: "inline-grid", gridAutoFlow: "column", gridAutoColumns: "auto", gap: source ? 1 : 0, alignItems: "center", minWidth: 0 }}>
    <InstitutionLogo src={source} label={institution?.label || fallback} size={24} />
    <Box component="span" sx={{ overflowWrap: "anywhere" }}>{institution?.label || fallback}</Box>
  </Box>;
}
