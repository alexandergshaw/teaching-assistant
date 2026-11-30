"use client";

// The whole-session diagnostic log download, on the Settings > Diagnostics
// screen - the owner's request: "there should be an option to download logs
// from the admin tools in the settings. and these logs should encompass
// everything that has happened on the app in that session".
//
// Every decision this file renders (the summary counts, which entries are
// "recent", the coverage sentence, the CSV text, the JSON text, the filename)
// was already made by the pure module src/lib/session-diagnostic-log.ts -
// vitest here is node-env and collects only src/**/*.test.ts, so nothing in
// this file is ever rendered by a test, and this component recomputes nothing
// of its own; it only calls those functions, hands the result to
// triggerFileDownload, and renders.
//
// Reuses the shared idioms rather than inventing any: triggerFileDownload
// (components/course-planning/utils.ts) instead of a hand-rolled
// createObjectURL/anchor/click/revoke dance, and RunLogRow
// (components/recording/RunLogRow.tsx) for the summary-line-plus-download-
// buttons row - the same two this page's sibling section
// (content-tab/ContentDiagnosticLogSection.tsx) uses.
//
// NOT HIDDEN WHEN EMPTY, and the copy never lets an empty result read as
// reassurance. Three things are stated unconditionally, because each one is a
// way this file could otherwise lie by omission:
//   1. that recording is active (the summary line says so even at zero);
//   2. WHAT IS AND IS NOT INSTRUMENTED (sessionDiagnosticCoverageLine plus
//      the coverage block inside every download) - "everything that happened"
//      is a promise no honest log keeps by itself;
//   3. that the log lives only as long as this page session, so a reload
//      explains an empty file that a reader would otherwise read as "nothing
//      went wrong".
//
// The recording-start TIMESTAMP is deliberately not rendered here, only
// written into the download: it is fixed when the store's module is first
// evaluated, which differs between the server prerender of this Client
// Component and the browser, and printing it would be a hydration mismatch
// for no benefit.
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { readManualRepoGradeDiagnostics, manualRepoGradeDropped } from "@/app/components/repo-grades/manualRepoGradeDiagnostics";
import { useLayoutEffect, useRef, useState } from "react";
import { useSupabase } from "@/context/SupabaseProvider";
import { readRepoGradeDiagnosticTargetsAction } from "@/app/actions/repo-grade-diagnostic-export";
import { formatRepoDiagnosticExportJson } from "./repo-diagnostic-json";
import { createDiagnosticExportAccountFence } from "./diagnostic-export-account";
import { triggerFileDownload } from "../../components/course-planning/utils";
import RunLogRow from "../../components/recording/RunLogRow";
import {
  SESSION_DIAGNOSTIC_COVERAGE,
  SESSION_DIAGNOSTIC_NOT_COVERED,
  SESSION_DIAGNOSTIC_SURFACE_LABELS,
  buildSessionDiagnosticLog,
  formatSessionDiagnosticLogCsv,
  readSessionDiagnosticLogState,
  recentSessionDiagnosticEntries,
  sessionDiagnosticCoverageLine,
  sessionDiagnosticRequiresReload,
  sessionDiagnosticLogFileName,
  sessionDiagnosticLogSummaryLine,
  summarizeSessionDiagnosticLog,
  type SessionDiagnosticEntry,
} from "@/lib/session-diagnostic-log";
import styles from "../security/security.module.css";
import AppDisclosure from "@/app/components/ui/AppDisclosure";

const RECENT_COUNT = 8;

export interface SessionLogSectionProps {
  /** The institution/course active RIGHT NOW, for the download's header block
   * (DEV_LOOP.md's "every setting in force for that run") - read fresh at
   * download time, never accumulated, since each entry already carries its
   * own institution and course at the moment it happened. */
  currentInstitution: string;
  currentCourse: string;
}

/** Renders an ISO timestamp in the reader's own locale, falling back to the
 * raw stored string if it will not parse - matches the identical guard in
 * ContentDiagnosticLogSection.tsx, so a thrown RangeError here can never take
 * this whole section down. */
function formatEntryTime(atIso: string): string {
  const parsed = new Date(atIso);
  if (Number.isNaN(parsed.getTime())) return atIso;
  return parsed.toLocaleString();
}

function describeEntryLine(entry: SessionDiagnosticEntry): string {
  const area = SESSION_DIAGNOSTIC_SURFACE_LABELS[entry.surface] ?? entry.surface;
  const target = [entry.institution, entry.course].filter((s) => s !== "").join(" - ");
  const suffix = target ? ` (${target})` : "";
  if (entry.outcome === "success") return `${area} - ${entry.label}${suffix}: ok`;
  return `${area} - ${entry.label}${suffix}: failed - ${entry.error}`;
}

export default function SessionLogSection({ currentInstitution, currentCourse }: SessionLogSectionProps) {
  const [announcement, setAnnouncement] = useState("");
  const { user, loading } = useSupabase();
  const account = loading ? null : user?.id ?? null;
  const accountFence = useRef(createDiagnosticExportAccountFence());
  useLayoutEffect(() => { const fence = accountFence.current; fence.commit(account); return () => { fence.commit(null); }; }, [account]);
  // Only the SETTER is used. The store is plain module state with no
  // subscription, so a re-render is what re-reads it: entries recorded by
  // this page's own loads already cause one (each is followed by the page's
  // own setState), and the Refresh button below covers anything recorded
  // without one. The counter's value is never rendered.
  const [, bumpRefresh] = useState(0);

  const state = readSessionDiagnosticLogState();
  const summary = summarizeSessionDiagnosticLog(state);
  const recent = recentSessionDiagnosticEntries(state.entries, RECENT_COUNT);

  const handleDownload = async (format: "csv" | "json") => {
    const identity = accountFence.current.snapshot();
    if (!identity.account) { setAnnouncement("Sign in to download repository diagnostics."); return; }
    // The one clock read in this feature's UI path - everything downstream
    // (the "Generated" field, the filename stamp) takes it as a parameter, so
    // the formatting itself stays pure and pinned by
    // session-diagnostic-log.test.ts.
    const now = new Date().toISOString();
    // Read the store FRESH rather than reusing the render-time snapshot: an
    // operation may have completed between this screen's last render and the
    // click, and a file offered as "everything that happened" must not be
    // one render behind.
    const fresh = readSessionDiagnosticLogState();
    const full = buildSessionDiagnosticLog(
      fresh,
      {
        currentInstitution,
        currentCourse,
        // PATH only, never the query string - a query string is exactly where
        // a credential would be.
        currentPage: typeof window === "undefined" ? "" : window.location.pathname,
        browser: typeof navigator === "undefined" ? "" : navigator.userAgent,
      },
      now
    );
    const repoTargets = await readRepoGradeDiagnosticTargetsAction(identity.account).catch(() => ({ status: "unavailable" as const, targets: [] }));
    if (!accountFence.current.current(identity)) { setAnnouncement("Account changed; the diagnostic export was cancelled."); return; }
    const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? "'" + value : value).replace(/"/g, '""')}"`;
    const sessionLogRequiresReload = sessionDiagnosticRequiresReload();
    const manualTargets = readManualRepoGradeDiagnostics(identity.account);
    const manualDropped = manualRepoGradeDropped(identity.account);
    const manualCsv = ["", cell("=== Manual repository grading attempts (current tab) ==="), ["Attempt", "Started", "Updated", "Repository", "URL", "Link status", "Mode", "Status", "Reason", "Dropped older attempts"].map(cell).join(","), ...manualTargets.map((item) => [item.attemptId, item.at, item.updatedAt, item.repo ?? "", item.url ?? "", item.urlStatus, item.mode, item.status, item.reason, String(manualDropped)].map(cell).join(",")), ...(manualTargets.length ? [] : [["", "", "", "", "", "", "", "", "", String(manualDropped)].map(cell).join(",")])].join("\r\n");
    const runCount = "runCount" in repoTargets ? String(repoTargets.runCount) : "";
    const runCap = "runLimitReached" in repoTargets ? String(repoTargets.runLimitReached) : "";
    const targetCap = "targetLimitReached" in repoTargets ? String(repoTargets.targetLimitReached) : "";
    const repoCsv = ["", cell("=== Recent automatic repository targets ==="), ["Coverage", "Run count", "Run limit reached", "Target limit reached", "Run started", "Run phase", "Discovery incomplete", "Repository", "URL", "Link status", "State", "Reason"].map(cell).join(","), ...repoTargets.targets.map((target) => [repoTargets.status, runCount, runCap, targetCap, target.runStartedAt, target.runPhase, String(target.discoveryIncomplete), target.repo, target.url, target.linkStatus, target.state, target.reason ?? ""].map(cell).join(",")), ...(repoTargets.targets.length ? [] : [[repoTargets.status, runCount, runCap, targetCap, "", "", "", "", "", "", "", ""].map(cell).join(",")])].join("\r\n");
    const text = format === "json" ? formatRepoDiagnosticExportJson(full, sessionLogRequiresReload, repoTargets, { scope: "current-tab", dropped: manualDropped, targets: manualTargets }) : formatSessionDiagnosticLogCsv(full) + `\r\n"Session log requires reload after account change","${sessionLogRequiresReload}"` + repoCsv + manualCsv;
    const filename = sessionDiagnosticLogFileName(format, now);
    const mimeType = format === "csv" ? "text/csv;charset=utf-8" : "application/json;charset=utf-8";
    triggerFileDownload(new Blob([text], { type: mimeType }), filename);
    setAnnouncement(
      `Downloaded ${fresh.entries.length} log entr${fresh.entries.length === 1 ? "y" : "ies"} as ${filename}.`
    );
  };

  return (
    <Box className={styles.section}>
      <Typography component="p" variant="inherit" className={styles.sectionTitle}>Session log</Typography>
      <Typography component="p" variant="inherit" className={styles.help}>
        A record of what this app tried to do since the page was loaded, and how each attempt turned out - including
        the real error message behind a failure, which the screen that reported it does not always keep. Download it
        and send it when something goes wrong.
      </Typography>
      <Typography component="p" variant="inherit" className={styles.help}>Exports include repository names, GitHub links, and statuses from the recent background runs and manual attempts in this tab. Manual entries are limited to the newest 2,000; dropped counts are included. Coverage is marked partial or unavailable when it cannot be proven complete.</Typography>

      <RunLogRow summary={sessionDiagnosticRequiresReload() ? "Session log paused after account change; reload to resume." : sessionDiagnosticLogSummaryLine(summary)} onDownload={handleDownload} />

      <Typography component="p" variant="inherit" className={styles.help}>{sessionDiagnosticRequiresReload() ? "The session log paused after an account change. Reload this page to resume recording; events in the meantime are not included." : sessionDiagnosticCoverageLine()}</Typography>

      <Typography component="p" variant="inherit" className={styles.tip}>
        This log is held in memory for this page session only and is never saved anywhere - not on this device and not
        on a server. Reloading the page, or opening the app in another tab, starts an empty one, so an empty file means
        &quot;nothing has been recorded since this page loaded&quot;, not &quot;nothing has ever gone wrong&quot;.
      </Typography>

      <Box className={styles.row}>
        <Button type="button" className={styles.secondary} onClick={() => bumpRefresh((v) => v + 1)}>
          Refresh log
        </Button>
      </Box>

      {recent.length > 0 ? (
        <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.factorList}>
          {recent.map((entry, index) => (
            // The key pairs the timestamp with the operation and the index
            // within this rendered slice: two entries CAN share a
            // millisecond, so `at` alone is not unique.
            <ListItem disablePadding sx={{ display: "list-item" }} key={`${entry.at}-${entry.surface}-${entry.operation}-${index}`} className={styles.rowDetail}>
              {formatEntryTime(entry.at)} - {describeEntryLine(entry)}
            </ListItem>
          ))}
        </List>
      ) : (
        <Typography component="p" variant="inherit" className={styles.emptyState}>
          Nothing recorded yet in this page session. The covered areas listed above are watching.
        </Typography>
      )}

      {state.entries.length > recent.length && (
        <Typography component="p" variant="inherit" className={styles.help}>
          Showing the {recent.length} most recent of {state.entries.length} - download the log for the full record.
        </Typography>
      )}

      <AppDisclosure summary={<>What this log does and does not cover</>} summaryClassName={styles.help}>

        <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.factorList}>
          {SESSION_DIAGNOSTIC_COVERAGE.map((row) => (
            <ListItem disablePadding sx={{ display: "list-item" }} key={row.surface} className={styles.rowDetail}>
              Covered - {SESSION_DIAGNOSTIC_SURFACE_LABELS[row.surface]}: {row.covers}
            </ListItem>
          ))}
          {SESSION_DIAGNOSTIC_NOT_COVERED.map((row) => (
            <ListItem disablePadding sx={{ display: "list-item" }} key={row} className={styles.rowDetail}>
              Not instrumented - {row}
            </ListItem>
          ))}
        </List>
      </AppDisclosure>

      {announcement && (
        <Typography component="p" variant="inherit" role="status" aria-live="polite" className={styles.help}>
          {announcement}
        </Typography>
      )}
    </Box>
  );
}
