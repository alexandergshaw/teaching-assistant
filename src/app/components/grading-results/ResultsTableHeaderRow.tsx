"use client";

// The results table's <thead> row - moved out of GradingResults.tsx
// (originally :559-593) alongside useResultsSort.ts, its state/logic
// counterpart in this same folder. Pure MOVE, not a rewrite: same five
// sortable columns (Student, Files, one per rubric area, Total, Feedback),
// same Button variant/size/sx, same sort-arrow glyphs (via the `sortLabel`
// prop, computed by useResultsSort.ts exactly as it was computed inline
// before).
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { TableRow, TableCell } from "@mui/material";
import { sortColumnKey, type SortColumn, type SortDirection } from "./gradingResultsHelpers";

export interface ResultsTableHeaderRowProps {
  rubricAreaNames: string[];
  sortState: { column: SortColumn; direction: SortDirection };
  onSort: (column: SortColumn) => void;
  sortLabel: (column: SortColumn) => string;
}

// Matches GradingTable.tsx's own sortAriaValue idiom (grading-recording
// folder): "active" (is this the column the table is currently sorted by)
// and "ascending" are resolved separately by the caller, so this stays a
// pure ternary with no knowledge of SortColumn/SortState shapes.
function sortAriaValue(active: boolean, ascending: boolean): "ascending" | "descending" | "none" {
  if (!active) return "none";
  return ascending ? "ascending" : "descending";
}

export function ResultsTableHeaderRow({ rubricAreaNames, sortState, onSort, sortLabel }: ResultsTableHeaderRowProps) {
  const ariaSortFor = (column: SortColumn) =>
    sortAriaValue(sortColumnKey(column) === sortColumnKey(sortState.column), sortState.direction === "asc");

  return (
    <TableRow>
      <TableCell component="th" scope="col" aria-sort={ariaSortFor({ kind: "student" })}>
        <Button
          variant="text"
          size="small"
          onClick={() => onSort({ kind: "student" })}
          sx={{ minWidth: 0, textTransform: "none", color: "inherit", fontWeight: 600, p: "var(--space-1) var(--space-1)" }}
        >
          Student <Box component="span">{sortLabel({ kind: "student" })}</Box>
        </Button>
      </TableCell>
      <TableCell component="th" scope="col" aria-sort={ariaSortFor({ kind: "files" })}>
        <Button
          variant="text"
          size="small"
          onClick={() => onSort({ kind: "files" })}
          sx={{ minWidth: 0, textTransform: "none", color: "inherit", fontWeight: 600, p: "var(--space-1) var(--space-1)" }}
        >
          Files <Box component="span">{sortLabel({ kind: "files" })}</Box>
        </Button>
      </TableCell>
      {rubricAreaNames.map((area) => (
        <TableCell component="th" scope="col" key={area} aria-sort={ariaSortFor({ kind: "rubric", area })}>
          <Button
            variant="text"
            size="small"
            onClick={() => onSort({ kind: "rubric", area })}
            sx={{ minWidth: 0, textTransform: "none", color: "inherit", fontWeight: 600, p: "var(--space-1) var(--space-1)" }}
          >
            {area} <Box component="span">{sortLabel({ kind: "rubric", area })}</Box>
          </Button>
        </TableCell>
      ))}
      <TableCell component="th" scope="col" aria-sort={ariaSortFor({ kind: "total" })}>
        <Button
          variant="text"
          size="small"
          onClick={() => onSort({ kind: "total" })}
          sx={{ minWidth: 0, textTransform: "none", color: "inherit", fontWeight: 600, p: "var(--space-1) var(--space-1)" }}
        >
          Total <Box component="span">{sortLabel({ kind: "total" })}</Box>
        </Button>
      </TableCell>
      <TableCell component="th" scope="col" aria-sort={ariaSortFor({ kind: "overall" })}>
        <Button
          variant="text"
          size="small"
          onClick={() => onSort({ kind: "overall" })}
          sx={{ minWidth: 0, textTransform: "none", color: "inherit", fontWeight: 600, p: "var(--space-1) var(--space-1)" }}
        >
          Feedback <Box component="span">{sortLabel({ kind: "overall" })}</Box>
        </Button>
      </TableCell>
    </TableRow>
  );
}

export default ResultsTableHeaderRow;
