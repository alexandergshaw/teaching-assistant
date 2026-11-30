"use client";

// L4 of docs/live-lms-student-messaging-scope.md: the Success Tracking table.
// Mounts the pure L3 logic (applyTableView + paginate) over the aggregator's
// EnrollmentRow[]. Columns: Student, Course, Section, Term, Current Status,
// # of Missing Assignments - NO Institution column (institution is the
// switcher chrome). Per-column funnels, sort toggles, a search box and a
// "Showing N rows" pager. Row checkboxes feed the header "Message (N) Selected
// Students" button. Control state (search/funnels/sort/page size) persists
// under ta-live-messaging-table-view; the selection is owned by the shell and
// is per-institution.

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormLabel from "@mui/material/FormLabel";
import Typography from "@mui/material/Typography";
import { useEffect, useMemo, useState } from "react";
import { CURRENT_STATUS_LABELS, currentStatusFor, type CurrentStatus } from "@/lib/live-messaging/current-status";
import type { EnrollmentRow } from "@/lib/live-messaging/enrollment-aggregator";
import { paginate, showingLabel } from "@/lib/live-messaging/pager";
import { TABLE_COLUMNS, type TableColumn } from "@/lib/live-messaging/table-columns";
import {
  applyTableView,
  columnOptions,
  isColumnFilterActive,
  type FilterColumn,
} from "@/lib/live-messaging/table-filter-model";
import {
  DEFAULT_TABLE_CONTROLS,
  PAGE_SIZE_OPTIONS,
  TABLE_VIEW_KEY,
  nextSort,
  parseTableControls,
  serializeTableControls,
  toggleFilterToken,
  type TableControlState,
} from "@/lib/live-messaging/view-state";
import styles from "./SuccessTracking.module.css";
import { TableCell as MuiTableCell, Table as MuiTable, TableHead as MuiTableHead, TableRow as MuiTableRow, TableBody as MuiTableBody } from "@mui/material";
import { AppCheckbox, AppInput, AppSelect } from "@/app/components/ui/AppFormField";

const STATUS_BADGE: Record<CurrentStatus, string> = {
  "on-track": styles.badgeOk,
  "at-risk": styles.badgeAtRisk,
  failing: styles.badgeFailing,
  unknown: "",
};

export interface SuccessTrackingTableProps {
  rows: readonly EnrollmentRow[];
  /** True while courses are still loading (drives the empty-state wording). */
  loading: boolean;
  selectedKeys: readonly string[];
  onToggleRow: (key: string) => void;
  onSetRows: (keys: readonly string[], select: boolean) => void;
  /** Opens the messaging modal for the current selection. */
  onOpenMessaging: () => void;
}

export default function SuccessTrackingTable({
  rows,
  loading,
  selectedKeys,
  onToggleRow,
  onSetRows,
  onOpenMessaging,
}: SuccessTrackingTableProps) {
  const [controls, setControls] = useState<TableControlState>(DEFAULT_TABLE_CONTROLS);
  const [page, setPage] = useState(0);
  const [openFunnel, setOpenFunnel] = useState<FilterColumn | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      try {
        setControls(parseTableControls(localStorage.getItem(TABLE_VIEW_KEY)));
      } catch {
        // Storage unavailable: defaults apply for this session.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const change = (patch: Partial<TableControlState>) => {
    const next = { ...controls, ...patch };
    setControls(next);
    setPage(0);
    try {
      localStorage.setItem(TABLE_VIEW_KEY, serializeTableControls(next));
    } catch {
      // Storage unavailable: keep the in-memory controls.
    }
  };

  const viewRows = useMemo(
    () => applyTableView(rows, { search: controls.search, filters: controls.filters, sort: controls.sort }),
    [rows, controls.search, controls.filters, controls.sort]
  );
  const pageView = paginate(viewRows, page, controls.pageSize);
  const selected = new Set(selectedKeys);
  const pageKeys = pageView.items.map((r) => r.key);
  const allOnPage = pageKeys.length > 0 && pageKeys.every((k) => selected.has(k));

  const renderHeader = (col: TableColumn) => {
    const sortActive = controls.sort?.key === col.sortKey;
    const ariaSort = sortActive ? (controls.sort?.direction === "asc" ? "ascending" : "descending") : "none";
    const options = col.filter ? columnOptions(rows, col.filter) : [];
    const funnelActive = col.filter
      ? isColumnFilterActive(controls.filters[col.filter], options)
      : false;
    return (
      <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th" key={col.id} scope="col" aria-sort={ariaSort}>
        <Box component="span" className={styles.headCell}>
          <Button
            type="button"
            className={styles.sortButton}
            onClick={() => change({ sort: nextSort(controls.sort, col.sortKey) })}
            title={`Sort by ${col.label}`}
          >
            {col.label}
            {sortActive ? (controls.sort?.direction === "asc" ? " ^" : " v") : ""}
          </Button>
          {col.filter ? (
            <Button
              type="button"
              className={`${styles.funnelButton} ${funnelActive ? styles.funnelActive : ""}`}
              aria-label={`Filter ${col.label}`}
              aria-expanded={openFunnel === col.filter}
              onClick={() => setOpenFunnel(openFunnel === col.filter ? null : (col.filter as FilterColumn))}
            >
              Filter
            </Button>
          ) : null}
        </Box>
        {col.filter && openFunnel === col.filter ? (
          <Box className={styles.funnelPanel} role="group" aria-label={`${col.label} filter`}>
            {options.length === 0 ? <Box component="span" className={styles.hintMuted}>No values</Box> : null}
            {options.map((token) => {
              const checked = funnelActive ? (controls.filters[col.filter as FilterColumn] ?? []).includes(token) : true;
              return (
                <FormLabel key={token === "" ? "__blank__" : token} className={styles.funnelOption}>
                  <AppCheckbox
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      change({
                        filters: toggleFilterToken(controls.filters, col.filter as FilterColumn, token, options),
                      })
                    }
                  />
                  {token === "" ? "(blank)" : token}
                </FormLabel>
              );
            })}
            {funnelActive ? (
              <Button
                type="button"
                className={styles.button}
                onClick={() => {
                  const next = { ...controls.filters };
                  delete next[col.filter as FilterColumn];
                  change({ filters: next });
                }}
              >
                Clear filter
              </Button>
            ) : null}
          </Box>
        ) : null}
      </MuiTableCell>
    );
  };

  return (
    <Box className={styles.stack}>
      <Box className={styles.toolbar}>
        <FormLabel className={styles.field}>
          <Box component="span" className={styles.fieldLabel}>Search</Box>
          <AppInput
            type="search"
            className={styles.input}
            value={controls.search}
            placeholder="Student or course"
            onChange={(e) => change({ search: e.target.value })}
          />
        </FormLabel>
        <FormLabel className={styles.field}>
          <Box component="span" className={styles.fieldLabel}>Rows per page</Box>
          <AppSelect
            className={styles.select}
            value={controls.pageSize}
            onChange={(e) => change({ pageSize: Number(e.target.value) })}
          >
            {PAGE_SIZE_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </AppSelect>
        </FormLabel>
        <Box component="span" className={styles.toolbarSpacer} />
        <Button
          type="button"
          className={`${styles.button} ${styles.buttonPrimary}`}
          disabled={selectedKeys.length === 0}
          onClick={onOpenMessaging}
        >
          {`Message (${selectedKeys.length}) Selected Students`}
        </Button>
      </Box>

      <Box className={styles.tableWrap}>
        <MuiTable sx={{ borderCollapse: "separate", borderSpacing: "2px", width: "auto", font: "inherit" }} className={styles.table}>
          <MuiTableHead>
            <MuiTableRow>
              <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th" scope="col">
                <AppCheckbox
                  type="checkbox"
                  aria-label="Select all students on this page"
                  checked={allOnPage}
                  disabled={pageKeys.length === 0}
                  onChange={() => onSetRows(pageKeys, !allOnPage)}
                />
              </MuiTableCell>
              {TABLE_COLUMNS.map(renderHeader)}
            </MuiTableRow>
          </MuiTableHead>
          <MuiTableBody>
            {pageView.items.map((row) => {
              const isSelected = selected.has(row.key);
              const status = currentStatusFor(row.grade);
              return (
                <MuiTableRow key={row.key} className={isSelected ? styles.rowSelected : undefined}>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">
                    <AppCheckbox
                      type="checkbox"
                      aria-label={`Select ${row.name} in ${row.course}`}
                      checked={isSelected}
                      onChange={() => onToggleRow(row.key)}
                    />
                  </MuiTableCell>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{row.name}</MuiTableCell>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{row.course}</MuiTableCell>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{row.section}</MuiTableCell>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{row.term ?? ""}</MuiTableCell>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">
                    <Box component="span" className={`${styles.badge} ${STATUS_BADGE[status]}`}>{CURRENT_STATUS_LABELS[status]}</Box>
                  </MuiTableCell>
                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td">{row.missingCount === null ? "" : row.missingCount}</MuiTableCell>
                </MuiTableRow>
              );
            })}
          </MuiTableBody>
        </MuiTable>
      </Box>

      {pageView.total === 0 ? (
        <Typography component="p" variant="inherit" className={styles.hint} role="status">
          {loading
            ? "Loading students..."
            : rows.length === 0
              ? "No students found for this institution."
              : "No students match the current search and filters."}
        </Typography>
      ) : null}

      <Box className={styles.pager}>
        <Box component="span" role="status">{showingLabel(pageView.total)}</Box>
        <Button type="button" className={styles.button} disabled={!pageView.hasPrevious} onClick={() => setPage(pageView.page - 1)}>
          Previous
        </Button>
        <Box component="span">{`Page ${pageView.page + 1} of ${pageView.pageCount}`}</Box>
        <Button type="button" className={styles.button} disabled={!pageView.hasNext} onClick={() => setPage(pageView.page + 1)}>
          Next
        </Button>
      </Box>
    </Box>
  );
}
