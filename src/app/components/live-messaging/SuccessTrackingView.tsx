"use client";

// The Success Tracking view shell (LIVE-LMS-STUDENT-MESSAGING W3). A
// cross-course, cross-institution surface: it opens straight to the
// institution switcher and the table, with no course selection first.
//
// PLACEMENT is the orchestrator default (FORK A'): a new top-level tab, pending
// owner confirmation.
//
// Wiring: the switcher is useInstitutionSelection() narrowed to the
// LIVE-connected subset (filterConnectedInstitutions); the rows come from
// useLiveEnrollments, which drives the owner-only server actions that run
// buildLiveEnrollmentReaders -> aggregateEnrollments; the table and the modal
// are mounted here. Switching institution changes the roster and DROPS the
// selection (selectionFor keys it by institution) but KEEPS the draft
// (useMessagingDraft is not keyed by institution).

import Box from "@mui/material/Box";
import FormLabel from "@mui/material/FormLabel";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useEffect, useMemo, useState } from "react";
import { checkInstitutionsAction } from "@/app/actions";
import { useInstitutionSelection } from "@/lib/institutions";
import { connectionMapFromCheck } from "@/lib/live-messaging/connection-map";
import {
  filterConnectedInstitutions,
  resolveSwitcherSelection,
  type InstitutionConnectionMap,
} from "@/lib/live-messaging/connected-institutions";
import {
  NO_SELECTION,
  selectionFor,
  setKeys,
  toggleKey,
  type SelectionState,
} from "@/lib/live-messaging/selection-model";
import MessagingModal from "./MessagingModal";
import SuccessTrackingTable from "./SuccessTrackingTable";
import { useLiveEnrollments } from "./useLiveEnrollments";
import { useMessagingDraft } from "./useMessagingDraft";
import styles from "./SuccessTracking.module.css";
import { AppSelect } from "@/app/components/ui/AppFormField";
import { LoadingStatus } from "@/app/components/ui/AppLoading";

interface ConnectionCheck {
  key: string;
  map: InstitutionConnectionMap;
  // The caller resolves as the workspace owner (checkInstitutionsAction's
  // additive `owner` flag); null when the check errored, so no claim is made.
  owner: boolean | null;
}

// Says WHY the switcher is empty instead of one generic line. Only reached
// once the connection check has finished and no institution is connected.
function emptyStateMessage(institutions: string[], owner: boolean | null): string {
  const n = institutions.length;
  if (n === 0) {
    return "No institutions are registered yet. Add one in your account integrations to track students here.";
  }
  const registered = `${n} ${n === 1 ? "institution is" : "institutions are"} registered but none has a live Canvas connection.`;
  if (owner === false) {
    return `${registered} Your account is not resolving as the workspace owner, so institutions configured for the owner are hidden - sign in as the owner with a verified email.`;
  }
  return `${registered} Check that the Canvas credentials are configured (<CODE>_CANVAS_URL + <CODE>_CANVAS_API_TOKEN) or connect one in account integrations.`;
}

export default function SuccessTrackingView() {
  const { institutions, active, setActive } = useInstitutionSelection();
  const [check, setCheck] = useState<ConnectionCheck | null>(null);
  const [selection, setSelection] = useState<SelectionState>(NO_SELECTION);
  // The institution the modal was opened for; a switch therefore closes it.
  const [modalFor, setModalFor] = useState<string | null>(null);
  const { draft, setDraft } = useMessagingDraft();

  const instKey = institutions.join("|");
  useEffect(() => {
    if (!instKey) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      let map: InstitutionConnectionMap;
      let owner: boolean | null = null;
      try {
        const result = await checkInstitutionsAction(instKey.split("|"));
        map = connectionMapFromCheck(result);
        if ("owner" in result) owner = result.owner;
      } catch {
        map = {};
      }
      if (cancelled) return;
      setCheck({ key: instKey, map, owner });
    })();
    return () => {
      cancelled = true;
    };
  }, [instKey]);

  const checked = check !== null && check.key === instKey;
  const connected = useMemo(
    () => (checked && check ? filterConnectedInstitutions(institutions, check.map) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- instKey stands in for the institutions array
    [checked, check, instKey]
  );
  const institution = resolveSwitcherSelection(active, connected);

  const enrollments = useLiveEnrollments(institution);
  const selectedKeys = selectionFor(selection, institution);
  const selectedRows = useMemo(() => {
    const wanted = new Set(selectedKeys);
    return enrollments.rows.filter((r) => wanted.has(r.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- selectedKeys is rebuilt each render from `selection`
  }, [enrollments.rows, selection, institution]);

  return (
    <Box className={styles.stack}>
      <Box className={styles.toolbar}>
        <FormLabel className={styles.field}>
          <Box component="span" className={styles.fieldLabel}>Institution</Box>
          <AppSelect
            className={styles.select}
            value={institution}
            disabled={connected.length === 0}
            onChange={(e) => setActive(e.target.value)}
          >
            {connected.length === 0 ? <option value="">No live connection</option> : null}
            {connected.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </AppSelect>
        </FormLabel>
        {institution ? (
          <Button type="button" className={styles.button} onClick={enrollments.reload}>
            Refresh
          </Button>
        ) : null}
      </Box>

      {!checked && instKey ? (
        <LoadingStatus component="p" className={styles.hint}>
          Checking your Canvas connections…
        </LoadingStatus>
      ) : null}
      {(!instKey || checked) && connected.length === 0 ? (
        <Box className={styles.noticeBanner} role="status">
          {emptyStateMessage(institutions, check ? check.owner : null)}
        </Box>
      ) : null}

      {enrollments.listError ? (
        <Box className={styles.errorBanner} role="alert">
          {`Could not load courses: ${enrollments.listError}`}
        </Box>
      ) : null}
      {enrollments.failed > 0 ? (
        <Box className={styles.errorBanner} role="alert">
          {`${enrollments.failed} of ${enrollments.totalCourses} courses could not be loaded; the rest are shown.`}
        </Box>
      ) : null}
      {enrollments.partial > 0 ? (
        <Box className={styles.noticeBanner} role="status">
          {`${enrollments.partial} courses loaded with some columns unavailable (grades, missing work or sections).`}
        </Box>
      ) : null}
      {enrollments.status === "loading" ? (
        <Typography component="p" variant="inherit" className={styles.hintMuted} role="status">
          {`Loading courses... ${enrollments.totalCourses - enrollments.pending} of ${enrollments.totalCourses} done.`}
        </Typography>
      ) : null}

      {institution ? (
        <SuccessTrackingTable
          rows={enrollments.rows}
          loading={enrollments.status === "loading-courses" || enrollments.status === "loading"}
          selectedKeys={selectedKeys}
          onToggleRow={(key) => setSelection((prev) => toggleKey(prev, institution, key))}
          onSetRows={(keys, select) => setSelection((prev) => setKeys(prev, institution, keys, select))}
          onOpenMessaging={() => setModalFor(institution)}
        />
      ) : null}

      {modalFor !== null && modalFor === institution ? (
        <MessagingModal
          institution={institution}
          students={selectedRows}
          draft={draft}
          onDraftChange={setDraft}
          onClose={() => setModalFor(null)}
        />
      ) : null}
    </Box>
  );
}
