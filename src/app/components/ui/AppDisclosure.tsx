"use client";

import { useId, type CSSProperties, type ReactNode } from "react";
import { Accordion, type AccordionProps, AccordionSummary, AccordionDetails, SvgIcon } from "@mui/material";

/** Uncontrolled MUI disclosure; collapsed content remains mounted. */
export default function AppDisclosure({
  summary,
  summaryClassName,
  summaryStyle,
  children,
  ...props
}: Omit<AccordionProps, "children"> & {
  summary: ReactNode;
  summaryClassName?: string;
  summaryStyle?: CSSProperties;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <Accordion
      disableGutters
      elevation={0}
      square
      {...props}
      slotProps={{ heading: { component: "div" }, transition: { unmountOnExit: false } }}
      sx={{ margin: 0, color: "inherit", background: "transparent", "&::before": { display: "none" } }}
    >
      <AccordionSummary
        id={`${id}-summary`}
        aria-controls={`${id}-content`}
        className={summaryClassName}
        style={summaryStyle}
        expandIcon={<SvgIcon fontSize="small"><path d="m7 10 5 5 5-5z" /></SvgIcon>}
        sx={{ minHeight: 0, padding: 0, font: "inherit", "& .MuiAccordionSummary-content": { margin: 0 } }}
      >
        {summary}
      </AccordionSummary>
      <AccordionDetails sx={{ padding: 0 }}>{children}</AccordionDetails>
    </Accordion>
  );
}
