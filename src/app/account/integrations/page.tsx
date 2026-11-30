"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import Button from "@mui/material/Button";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { useCallback, useEffect, useState } from "react";
import TopBar from "../../components/TopBar";
import {
  getGoogleCalendarStatusAction,
  disconnectGoogleCalendarAction,
  getOutlookStatusAction,
  disconnectOutlookAction,
} from "../../actions";
import { useInstitutions } from "@/lib/institutions";
import LmsCredentialSection from "./LmsCredentialSection";
import styles from "../security/security.module.css";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

const ERROR_MESSAGES: Record<string, string> = {
  state_mismatch: "The sign-in attempt expired or didn't match. Please try connecting again.",
  exchange_failed: "The provider rejected the connection. Please try again.",
  access_denied: "Connection was cancelled.",
  admin_required:
    "This school's Microsoft tenant requires an administrator to approve the app before you can connect. Ask their IT admin to approve it, or use a school where user consent is allowed.",
  bad_institution: "That school code was not recognized.",
};

export default function IntegrationsPage() {
  const institutions = useInstitutions();

  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [outlookConnected, setOutlookConnected] = useState<string[]>([]);
  const [outlookCanSend, setOutlookCanSend] = useState<string[]>([]);
  const [outlookCanMarkRead, setOutlookCanMarkRead] = useState<string[]>([]);
  const [outlookBusy, setOutlookBusy] = useState<string | null>(null);

  const refreshOutlook = useCallback(async () => {
    const r = await getOutlookStatusAction();
    if (!("error" in r)) {
      setOutlookConnected(r.connected);
      setOutlookCanSend(r.canSend);
      setOutlookCanMarkRead(r.canMarkRead ?? []);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const [g, o] = await Promise.all([getGoogleCalendarStatusAction(), getOutlookStatusAction()]);
      if (!active) return;
      if ("error" in g) setError(g.error);
      else setConnected(g.connected);
      if (!("error" in o)) {
        setOutlookConnected(o.connected);
        setOutlookCanSend(o.canSend);
        setOutlookCanMarkRead(o.canMarkRead ?? []);
      }
      setLoading(false);

      const params = new URLSearchParams(window.location.search);
      const inst = params.get("institution");
      if (params.get("connected") === "1") {
        setNotice(inst ? `Outlook connected for ${inst}.` : "Google Calendar connected.");
      }
      const err = params.get("error");
      if (err) {
        const base = ERROR_MESSAGES[err] ?? "Could not connect.";
        const detail = params.get("detail");
        setError(detail ? `${base} - ${detail}` : base);
      }
      if (params.get("connected") || err) {
        window.history.replaceState(null, "", window.location.pathname);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const disconnect = async () => {
    if (!window.confirm("Disconnect Google Calendar? You can reconnect anytime.")) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await disconnectGoogleCalendarAction();
    setBusy(false);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setConnected(false);
    setNotice("Google Calendar disconnected.");
  };

  const disconnectSchool = async (code: string) => {
    if (!window.confirm(`Disconnect Outlook for ${code}?`)) return;
    setOutlookBusy(code);
    setError(null);
    setNotice(null);
    const result = await disconnectOutlookAction(code);
    setOutlookBusy(null);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setNotice(`Outlook disconnected for ${code}.`);
    await refreshOutlook();
  };

  return (
    <>
      <TopBar />
      <Box component="main" className={styles.page}>
        <Box component="section" className={styles.card}>
          <Typography component="h1" variant="h4" className={styles.title}>Integrations</Typography>
          <Typography component="p" variant="inherit" className={styles.subtitle}>
            Connect your own Canvas account for each school, Google Calendar for scheduling, and each
            school&apos;s Outlook mailbox to work with its inbox.
          </Typography>

          {error && <Typography component="p" variant="inherit" role="alert" className={styles.error}>{error}</Typography>}
          {notice && <Typography component="p" variant="inherit" className={styles.notice}>{notice}</Typography>}

          <LmsCredentialSection />

          <Box className={styles.section}>
            <Typography component="p" variant="inherit" className={styles.sectionTitle}>Google Calendar</Typography>
            {loading ? (
              <Box className={styles.loadingRow} role="status" aria-live="polite">
                <LoadingSpinner />
                <Box component="span">Checking Google Calendar connection…</Box>
              </Box>
            ) : connected ? (
              <Box className={styles.factor}>
                <Box className={styles.factorMain}>
                  <Box component="span" className={styles.factorName}>
                    Google Calendar
                    <Box component="span" className={styles.pill}>Active</Box>
                  </Box>
                  <Box className={styles.actions}>
                    <Link className={styles.secondary} href="/api/google/oauth/start">Reconnect</Link>
                    <Button type="button" className={styles.remove} onClick={disconnect} disabled={busy}>
                      Disconnect
                    </Button>
                  </Box>
                </Box>
              </Box>
            ) : (
              <Box className={styles.factor}>
                <Box className={styles.factorMain}>
                  <Box component="span" className={styles.factorName}>
                    Google Calendar
                    <Box component="span" className={`${styles.pill} ${styles.pillNeutral}`}>Not connected</Box>
                  </Box>
                  <Box className={styles.actions}>
                    <Link className={styles.primary} href="/api/google/oauth/start">Connect Google Calendar</Link>
                  </Box>
                </Box>
                <Typography component="p" variant="inherit" className={styles.rowDetail}>
                  Connecting lets the app read your free/busy and add Google Meet events on your behalf.
                </Typography>
              </Box>
            )}
          </Box>

          <Box className={styles.section}>
            <Typography component="p" variant="inherit" className={styles.sectionTitle}>Outlook (per school)</Typography>
            {loading ? (
              <Box className={styles.loadingRow} role="status" aria-live="polite">
                <LoadingSpinner />
                <Box component="span">Loading Outlook connections…</Box>
              </Box>
            ) : institutions.length === 0 ? (
              <Typography component="p" variant="inherit" className={styles.emptyState}>Add a school in the Settings menu first, then connect its Outlook mailbox here.</Typography>
            ) : (
              <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.factorList}>
                {institutions.map((code) => {
                  const isConnected = outlookConnected.includes(code);
                  const canSend = outlookCanSend.includes(code);
                  return (
                    <ListItem disablePadding sx={{ display: "list-item" }} key={code} className={styles.factor}>
                      <Box className={styles.factorMain}>
                        <Box component="span" className={styles.factorName}>
                          <Box component="span" className={styles.schoolCode}>{code}</Box>
                          {isConnected && <Box component="span" className={styles.pill}>Active</Box>}
                        </Box>
                        <Box className={styles.actions}>
                          {isConnected ? (
                            <>
                              <Link className={styles.secondary} href={`/api/microsoft/oauth/start?institution=${encodeURIComponent(code)}`}>
                                Reconnect
                              </Link>
                              <Button
                                type="button"
                                className={styles.remove}
                                onClick={() => disconnectSchool(code)}
                                disabled={outlookBusy === code}
                              >
                                Disconnect
                              </Button>
                            </>
                          ) : (
                            <Link className={styles.primary} href={`/api/microsoft/oauth/start?institution=${encodeURIComponent(code)}`}>
                              Connect Outlook
                            </Link>
                          )}
                        </Box>
                      </Box>
                      {isConnected && (
                        <Typography component="p" variant="inherit" className={styles.rowDetail}>
                          Email sending: {canSend ? (
                            "enabled"
                          ) : (
                            <>
                              not granted - <Link className={styles.secondary} href={`/api/microsoft/oauth/start?institution=${encodeURIComponent(code)}`}>
                                reconnect to enable
                              </Link>
                            </>
                          )}. Mailbox updates: {outlookCanMarkRead.includes(code) ? "enabled" : <>not granted - <Link className={styles.secondary} href={`/api/microsoft/oauth/start?institution=${encodeURIComponent(code)}`}>reconnect to enable</Link></>}.
                        </Typography>
                      )}
                    </ListItem>
                  );
                })}
              </List>
            )}
          </Box>

          <Typography component="p" variant="inherit" className={styles.tip}>
            Outlook uses only user-consentable permissions (read mail). A school whose tenant requires admin approval will
            say so when you try to connect.
          </Typography>
        </Box>
      </Box>
    </>
  );
}
