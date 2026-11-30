"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { List, ListItem } from "@mui/material";
import IconButton from "@mui/material/IconButton";
import ClassTrendsPanel from "../drafted-grades/ClassTrendsPanel";
import { hasTrendableResults, toClassTrendsEntry } from "./classTrendsEntry";
import { CopyIcon } from "./icons";
import type { GradingRun } from "./gradingResultsHelpers";
import styles from "../../page.module.css";
import layout from "./results-layout.module.css";
import AppDisclosure from "@/app/components/ui/AppDisclosure";

type Props = {
  run: GradingRun;
  assignmentName: string;
  canvasUrl: string;
  copiedKey: string | null;
  onCopy: (key: string, value: string) => Promise<void>;
  compactContext?: boolean;
};

export function GradingResultsContext({ run, assignmentName, canvasUrl, copiedKey, onCopy, compactContext }: Props) {
  const content = <>
      {run.fullCreditChecklist && run.fullCreditChecklist.length > 0 && (
        <Box component="section" className={styles.resultsChecklist}>
          <Typography component="h3" variant="h6">What earns full credit</Typography>
          <List component="ul" disablePadding sx={{ listStyle: "revert" }}>
            {run.fullCreditChecklist.map((item, index) => (
              <ListItem disablePadding sx={{ display: "list-item" }} key={`full-credit-${index + 1}`}>{item}</ListItem>
            ))}
          </List>
        </Box>
      )}

      {run.sampleAnswer && run.sampleAnswer.trim() && (
        <Box component="section" className={styles.resultsChecklist}>
          <Box className={layout.actions}>
            <Typography component="h3" variant="h6" style={{ margin: 0 }}>Sample correct answer</Typography>
            <IconButton
              size="small"
              title={copiedKey === "sample-answer" ? "Copied" : "Copy sample answer"}
              aria-label="Copy sample correct answer"
              onClick={() => onCopy("sample-answer", run.sampleAnswer ?? "")}
            >
              <CopyIcon />
            </IconButton>
          </Box>
          <Box style={{ whiteSpace: "pre-wrap", marginTop: "var(--space-2)" }}>{run.sampleAnswer}</Box>
        </Box>
      )}

      {(() => {
        // A16-1 (docs/a16-scope.md sections 4.1/4.6): the SAME ClassTrendsPanel
        // Drafted Grades already mounts, reached from every LMS Grading
        // surface through this one component. The adapter passes `run` by
        // REFERENCE (classTrendsEntry.ts's own header comment) - no
        // filtering, reordering or rewriting of any result - and the mount
        // is gated on hasTrendableResults so a run with nothing graded yet
        // renders nothing at all, never a "Trends (0)" button.
        const classTrendsEntry = toClassTrendsEntry(run, { courseName: "", assignmentName, canvasUrl });
        return (
          hasTrendableResults(classTrendsEntry) && (
            <Box style={{ margin: "0 0 var(--space-2)" }}>
              <ClassTrendsPanel entry={classTrendsEntry} defaultExpanded />
            </Box>
          )
        );
      })()}

  </>;
  return compactContext ? (
    <AppDisclosure className={layout.context} summary={<>Grading context</>}>

      {content}
    </AppDisclosure>
  ) : content;
}
