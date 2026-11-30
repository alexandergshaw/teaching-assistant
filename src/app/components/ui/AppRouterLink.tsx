"use client";

import Link from "@mui/material/Link";
import NextLink from "next/link";
import type { ComponentProps } from "react";

/** Keeps the polymorphic component inside the client boundary for server pages. */
export default function AppRouterLink(props: ComponentProps<typeof NextLink>) {
  return <Link component={NextLink} {...props} />;
}
