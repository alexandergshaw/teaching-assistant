"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import Button from "@mui/material/Button";
import { parseGeneratedRubric } from "../utils/rubric";
import type { LlmProvider } from "@/lib/llm";
import styles from "../page.module.css";
import { Table as MuiTable, TableHead as MuiTableHead, TableRow as MuiTableRow, TableCell as MuiTableCell, TableBody as MuiTableBody } from "@mui/material";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

type Props = {
  provider: LlmProvider;
  rubricStatus: "idle" | "loading" | "done" | "error";
  rubricError: string | null;
  generatedRubric: string | null;
  rubricCopied: boolean;
  onGenerate: () => void;
  onCopy: () => void;
  onDownloadCsv: () => void;
};

// Extracted from LecturePlanningTab.tsx to keep that file under this
// project's 1000-line cap. Also carries three audit fixes local to this
// block:
// - D3: the table could push the whole page sideways (two `nowrap` columns,
//   no scroll container). Now wrapped in the app's existing
//   `.courseScheduleWrap` (page.module.css), the same idiom the course
//   schedule table already uses elsewhere.
// - A3: header cells need `scope="col"`; the criterion cell is the row's
//   identity and needs `scope="row"`, not a plain `<td>`. The visual style
//   that used to come from `.generatedRubricTable td:first-child` now comes
//   from `.generatedRubricTable th[scope="row"]` (page.module.css) - added
//   alongside, not replacing, the old rule (which is now simply unused
//   rather than risking anything else that might reference it).
// - A6: the error paragraph needs `role="alert"` - `.error`'s only styling
//   is `color`, so colour alone was the sole signal something went wrong.
export default function LecturePlanningRubricSection({
  provider,
  rubricStatus,
  rubricError,
  generatedRubric,
  rubricCopied,
  onGenerate,
  onCopy,
  onDownloadCsv,
}: Props) {
  return (
    <Box style={{ borderTop: "1px solid var(--border-soft)", marginTop: "var(--space-8)", paddingTop: "var(--space-6)" }}>
      <Box style={{ marginBottom: "var(--space-4)" }}>
        <Typography component="h2" variant="h5" style={{ margin: "0 0 var(--space-1)", fontSize: "var(--font-size-xl)", fontWeight: 700, color: "var(--text-primary)" }}>
          Course-Wide Rubric
        </Typography>
        <Typography component="p" variant="inherit" style={{ margin: 0, fontSize: "var(--font-size-md)", color: "var(--text-secondary)" }}>
          {provider === "other"
            ? "The grading rubric is produced together with the lecture package above — generate it there and it will appear here. It can be copied and pasted into the Grading tab."
            : "Generate a universal grading rubric derived from all assignment instructions in the uploaded zip. This rubric can be copied and pasted into the Grading tab."}
        </Typography>
      </Box>

      {rubricError && (
        <Typography component="p" variant="inherit" className={styles.error} role="alert">
          {rubricError}
        </Typography>
      )}

      {provider !== "other" && (
        <>
          <Button
            variant="contained"
            size="small"
            onClick={onGenerate}
            loading={rubricStatus === "loading"}
            loadingPosition="start"
            disabled={rubricStatus === "loading"}
            sx={{ marginBottom: 2 }}
          >
            {rubricStatus === "loading" ? "Generating Rubric…" : "Generate Course Rubric"}
          </Button>
          {rubricStatus === "loading" && (
            <Box className={styles.loadingState} role="status" aria-live="polite">
              <LoadingSpinner />
              <Box>
                <Typography component="p" variant="inherit" className={styles.loadingTitle}>Generating Rubric…</Typography>
                <Typography component="p" variant="inherit" className={styles.loadingText}>
                  This can take a few minutes for a large course. Keep this tab open — closing it or navigating
                  away cancels the request.
                </Typography>
              </Box>
            </Box>
          )}
        </>
      )}

      {rubricStatus === "done" && generatedRubric && (() => {
        const rows = parseGeneratedRubric(generatedRubric);
        return (
          <Box style={{ display: "grid", alignContent: "start", gridAutoFlow: "row", gap: "var(--space-3)" }}>
            <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", alignItems: "center", justifyContent: "space-between", alignContent: "start", gap: "var(--space-2)" }}>
              <Box component="span" style={{ fontWeight: 600, fontSize: "var(--font-size-md)", color: "var(--text-primary)" }}>
                Generated rubric — applies to all assignments
              </Box>
              <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-2)" }}>
                <Button variant="outlined" size="small" onClick={onCopy}>
                  {rubricCopied ? "Copied!" : "Copy Rubric"}
                </Button>
                <Button variant="outlined" size="small" onClick={onDownloadCsv}>
                  Download CSV
                </Button>
              </Box>
            </Box>
            {rows ? (
              <Box className={styles.courseScheduleWrap}>
                <MuiTable sx={{ borderCollapse: "separate", borderSpacing: "2px", width: "auto", font: "inherit" }} className={styles.generatedRubricTable}>
                  <MuiTableHead>
                    <MuiTableRow>
                      <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th" scope="col">Criterion</MuiTableCell>
                      <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th" scope="col">Weight</MuiTableCell>
                      <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th" scope="col">Performance Levels</MuiTableCell>
                    </MuiTableRow>
                  </MuiTableHead>
                  <MuiTableBody>
                    {rows.map((row) => (
                      <MuiTableRow key={row.area}>
                        <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th" scope="row">{row.area}</MuiTableCell>
                        <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{row.weight.endsWith("%") ? row.weight : `${row.weight}%`}</MuiTableCell>
                        <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">
                          {row.subcategories.length > 0 ? (
                            <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.rubricSubcategoryList}>
                              {row.subcategories.map((sub) => (
                                <ListItem disablePadding sx={{ display: "list-item" }} key={sub.label}><strong>{sub.label}:</strong> {sub.description}</ListItem>
                              ))}
                            </List>
                          ) : row.description}
                        </MuiTableCell>
                      </MuiTableRow>
                    ))}
                  </MuiTableBody>
                </MuiTable>
              </Box>
            ) : (
              <Box component="pre" className={styles.generatedRubricBody}>{generatedRubric}</Box>
            )}
          </Box>
        );
      })()}
    </Box>
  );
}
