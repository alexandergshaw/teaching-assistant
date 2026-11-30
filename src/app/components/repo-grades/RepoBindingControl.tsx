"use client";

// Repo Grades view - AC2 (docs/repo-grades-view-acceptance-criteria.md, items
// 5, 6, 10). One row's binding display + the explicit per-row action that
// moves a "suggested"/"ambiguous"/"unbound" row toward "confirmed". Split out
// of RepoGradesGrid.tsx so that file stays focused on table layout, and so
// this file's wiring (every acceptBinding call gated behind a real button
// click, never automatic) is easy to read and easy to guard - see
// repoGrades.wiring.test.ts, which reads this file as text.
//
// NOTHING here auto-applies (AC2 item 6): suggestRepoStudentBindings
// (src/lib/repo-student-bindings.ts) only classifies; every branch below
// requires the user to press a button naming exactly which student it will
// bind before onAcceptBinding is ever called.
import Box from "@mui/material/Box";
import { List, ListItem } from "@mui/material";
import { useState } from "react";
import { Button, Chip, NativeSelect } from "@mui/material";
import type { RepoBindingRosterEntry } from "@/lib/repo-student-bindings";
import type { RepoGradeRow } from "./repoGradesRows";
import { isConfirmableCandidate } from "./repoGradesBindingConfirm";
import styles from "./repo-grades.module.css";
import pageStyles from "../../page.module.css";

export interface RepoBindingControlProps {
  row: RepoGradeRow;
  roster: RepoBindingRosterEntry[];
  onAcceptBinding: (
    repo: string,
    canvasUserId: string,
    student: string,
    username: string | null
  ) => Promise<{ ok: true } | { error: string }>;
}

export default function RepoBindingControl({ row, roster, onAcceptBinding }: RepoBindingControlProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickedRosterId, setPickedRosterId] = useState("");

  const accept = async (canvasUserId: string, student: string) => {
    setBusy(true);
    setError(null);
    const result = await onAcceptBinding(row.repo, canvasUserId, student, null);
    setBusy(false);
    if ("error" in result) setError(result.error);
  };

  if (row.binding.state === "confirmed") {
    return (
      <Box className={styles.bindingCell}>
        <Chip size="small" color="success" variant="outlined" label="Confirmed" />
        <Box component="span" className={styles.bindingDetail}>
          {row.binding.student ?? "Unnamed student"} - Canvas id {row.binding.canvasUserId}
        </Box>
        {/* N3 item 10 (docs/repo-grades-name-columns-and-sorting-acceptance-
            criteria.md): this row's stored `student` was blank, so the name
            above came from the LIVE Canvas roster at render time rather than
            from anything actually saved on this repo's own row - a different
            provenance from every other confirmed row's typed name. Named
            here rather than let it silently pass as an ordinary stored
            name. */}
        {row.binding.studentFromLiveCanvasFallback && (
          <Box component="span" className={styles.postReason}>Name shown from the live Canvas roster - not saved on this row.</Box>
        )}
      </Box>
    );
  }

  // U9.36: see the isConfirmableCandidate import above and
  // repoGradesBindingConfirm.ts's header comment for why a candidate with no
  // confirmable Canvas user id must not get a "Confirm binding" button.
  if (row.binding.state === "suggested") {
    const candidate = row.binding.candidates[0];
    const candidateConfirmable = isConfirmableCandidate(candidate);
    return (
      <Box className={styles.bindingCell}>
        <Chip size="small" color="info" variant="outlined" label="Suggested" />
        <Box component="span" className={styles.bindingDetail}>{row.binding.student ?? "Unknown"}</Box>
        {candidate && candidateConfirmable && (
          <Button
            type="button"
            size="small" variant="text"
            disabled={busy}
            onClick={() => {
              void accept(candidate.canvasUserId, candidate.name);
            }}
          >
            {busy ? "Confirming…" : "Confirm binding"}
          </Button>
        )}
        {candidate && !candidateConfirmable && (
          <>
            <Box component="span" className={styles.postReason}>
              This match has no Canvas user id yet, so it cannot be confirmed directly - run
              &quot;Read a Canvas assignment&apos;s submissions&quot; in the panel above to get one, or bind this repo
              to a roster student by hand below.
            </Box>
            <Box className={styles.unboundPicker}>
              <NativeSelect
                inputProps={{ "aria-label": `Bind ${row.repo} to a roster student` }}
                value={pickedRosterId}
                onChange={(e) => setPickedRosterId(e.target.value)}
                disabled={busy || roster.length === 0}
              >
                <option value="">{roster.length === 0 ? "No roster loaded" : "Choose a student…"}</option>
                {roster.map((student) => (
                  <option key={student.id} value={student.id}>
                    {student.name}
                  </option>
                ))}
              </NativeSelect>
              <Button
                type="button"
                size="small" variant="text"
                disabled={busy || !pickedRosterId}
                onClick={() => {
                  const picked = roster.find((student) => student.id === pickedRosterId);
                  if (!picked) return;
                  void accept(picked.id, picked.name);
                }}
              >
                {busy ? "Binding…" : "Bind"}
              </Button>
            </Box>
          </>
        )}
        {error && <Box component="span" className={pageStyles.error}>{error}</Box>}
      </Box>
    );
  }

  if (row.binding.state === "ambiguous") {
    return (
      <Box className={styles.bindingCell}>
        <Chip size="small" color="warning" variant="outlined" label={`Ambiguous - ${row.binding.candidates.length} matches`} />
        <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.candidateList}>
          {row.binding.candidates.map((candidate) => {
            // Same guard as the "suggested" branch above (U9.36): a
            // candidate whose canvasUserId cannot round-trip as CONFIRMED
            // must not get a "Bind to this student" button, or the row loses
            // its suggestion and its confirm control in the same click.
            const candidateConfirmable = isConfirmableCandidate(candidate);
            return (
              <ListItem disablePadding sx={{ display: "list-item" }} key={candidate.canvasUserId} className={styles.candidateItem}>
                <Box component="span" className={styles.bindingDetail}>{candidate.name}</Box>
                {candidateConfirmable && (
                  <Button
                    type="button"
                    size="small" variant="text"
                    disabled={busy}
                    onClick={() => {
                      void accept(candidate.canvasUserId.trim(), candidate.name);
                    }}
                  >
                    Bind to this student
                  </Button>
                )}
                {!candidateConfirmable && (
                  <Box component="span" className={styles.postReason}>
                    This match has no Canvas user id yet, so it cannot be confirmed directly - run
                    &quot;Read a Canvas assignment&apos;s submissions&quot; in the panel above to get one, or bind this
                    repo to a roster student by hand below.
                  </Box>
                )}
              </ListItem>
            );
          })}
        </List>
        {error && <Box component="span" className={pageStyles.error}>{error}</Box>}
      </Box>
    );
  }

  // "unbound" - a manual picker over the full roster (AC2 item 5).
  return (
    <Box className={styles.bindingCell}>
      <Chip size="small" variant="outlined" label="Unbound" />
      {row.binding.student && <Box component="span" className={styles.bindingDetail}>Stored name: {row.binding.student}</Box>}
      <Box className={styles.unboundPicker}>
        <NativeSelect
          inputProps={{ "aria-label": `Bind ${row.repo} to a roster student` }}
          value={pickedRosterId}
          onChange={(e) => setPickedRosterId(e.target.value)}
          disabled={busy || roster.length === 0}
        >
          <option value="">{roster.length === 0 ? "No roster loaded" : "Choose a student…"}</option>
          {roster.map((student) => (
            <option key={student.id} value={student.id}>
              {student.name}
            </option>
          ))}
        </NativeSelect>
        <Button
          type="button"
          size="small" variant="text"
          disabled={busy || !pickedRosterId}
          onClick={() => {
            const picked = roster.find((student) => student.id === pickedRosterId);
            if (!picked) return;
            void accept(picked.id, picked.name);
          }}
        >
          {busy ? "Binding…" : "Bind"}
        </Button>
      </Box>
      {error && <Box component="span" className={pageStyles.error}>{error}</Box>}
    </Box>
  );
}
