"use client";

// A39 incremental-fill W5 (docs/a39-fill-waves.md; docs/a39-incremental-fill-
// architecture.md section 10): extracted out of GradingTab.tsx to keep that
// file under its -le 620 bound after this wave's merged mount. A
// self-contained, pure render of one value (`generatedRubric`) with no other
// dependency on GradingTab's own state - named as the sanctioned cut rather
// than taken speculatively (the design's own words: "if it lands above 620,
// the extraction is named and it is not a judgement call").
import { List, ListItem } from "@mui/material";
import Box from "@mui/material/Box";
import { parseGeneratedRubric } from "../../utils/rubric";
import styles from "../../page.module.css";
import { Table as MuiTable, TableHead as MuiTableHead, TableRow as MuiTableRow, TableCell as MuiTableCell, TableBody as MuiTableBody } from "@mui/material";
import AppDisclosure from "@/app/components/ui/AppDisclosure";

export default function GeneratedRubricCard({ generatedRubric }: { generatedRubric: string }) {
  const rows = parseGeneratedRubric(generatedRubric);
  return (
    <AppDisclosure className={styles.generatedRubricCard} summary={<>Rubric was auto-generated from assignment instructions</>}>

      {rows ? (
        <MuiTable sx={{ borderCollapse: "separate", borderSpacing: "2px", width: "auto", font: "inherit" }} className={styles.generatedRubricTable}>
          <MuiTableHead>
            <MuiTableRow>
              <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Criterion</MuiTableCell>
              <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Weight</MuiTableCell>
              <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th">Performance Levels</MuiTableCell>
            </MuiTableRow>
          </MuiTableHead>
          <MuiTableBody>
            {rows.map((row) => (
              <MuiTableRow key={row.area}>
                <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{row.area}</MuiTableCell>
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
      ) : (
        <Box component="pre" className={styles.generatedRubricBody}>{generatedRubric}</Box>
      )}
    </AppDisclosure>
  );
}
