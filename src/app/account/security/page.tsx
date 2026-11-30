"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import Button from "@mui/material/Button";
import FormLabel from "@mui/material/FormLabel";
import { useCallback, useEffect, useState } from "react";
import { useSupabase } from "@/context/SupabaseProvider";
import TopBar from "../../components/TopBar";
import styles from "./security.module.css";
import { AppInput } from "@/app/components/ui/AppFormField";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

type Factor = {
  id: string;
  friendly_name?: string | null;
  status: string;
  created_at?: string;
};

type Enrolling = { factorId: string; qrCode: string; secret: string };

export default function SecurityPage() {
  const { supabase } = useSupabase();
  const [factors, setFactors] = useState<Factor[]>([]);
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState<Enrolling | null>(null);
  const [friendlyName, setFriendlyName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadFactors = useCallback(async () => {
    const { data, error: listError } = await supabase.auth.mfa.listFactors();
    if (listError) {
      setError(listError.message);
    } else {
      setFactors((data?.totp ?? []) as Factor[]);
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    let active = true;
    supabase.auth.mfa.listFactors().then(({ data, error: listError }) => {
      if (!active) return;
      if (listError) setError(listError.message);
      else setFactors((data?.totp ?? []) as Factor[]);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [supabase]);

  const startEnroll = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    const { data, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: friendlyName.trim() || `Authenticator ${factors.length + 1}`,
    });
    setBusy(false);
    if (enrollError || !data) {
      setError(enrollError?.message ?? "Could not start enrollment.");
      return;
    }
    setEnrolling({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret });
    setCode("");
  };

  const activate = async () => {
    if (!enrolling) return;
    setError(null);
    setBusy(true);
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: enrolling.factorId,
      code: code.trim(),
    });
    setBusy(false);
    if (verifyError) {
      setError(verifyError.message);
      return;
    }
    setEnrolling(null);
    setFriendlyName("");
    setCode("");
    setNotice("Authenticator added.");
    await loadFactors();
  };

  const cancelEnroll = async () => {
    if (enrolling) {
      // Remove the unverified factor we just created.
      await supabase.auth.mfa.unenroll({ factorId: enrolling.factorId });
    }
    setEnrolling(null);
    setCode("");
    setError(null);
    await loadFactors();
  };

  const remove = async (factorId: string) => {
    if (!window.confirm("Remove this authenticator?")) return;
    setError(null);
    setNotice(null);
    const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId });
    if (unenrollError) {
      setError(unenrollError.message);
      return;
    }
    setNotice("Authenticator removed.");
    await loadFactors();
  };

  const verifiedCount = factors.filter((f) => f.status === "verified").length;

  return (
    <>
      <TopBar />
      <Box component="main" className={styles.page}>
        <Box component="section" className={styles.card}>
          <Typography component="h1" variant="h4" className={styles.title}>Two-factor authentication</Typography>
          <Typography component="p" variant="inherit" className={styles.subtitle}>
            Add an authenticator app to require a 6-digit code at sign-in.
          </Typography>

          {error && <Typography component="p" variant="inherit" role="alert" className={styles.error}>{error}</Typography>}
          {notice && <Typography component="p" variant="inherit" className={styles.notice}>{notice}</Typography>}

          <Box className={styles.section}>
            <Typography component="p" variant="inherit" className={styles.sectionTitle}>Your authenticators</Typography>
            {loading ? (
              <Box className={styles.loadingRow} role="status" aria-live="polite">
                <LoadingSpinner />
                <Box component="span">Loading verification methods…</Box>
              </Box>
            ) : factors.length === 0 ? (
              <Typography component="p" variant="inherit" className={styles.emptyState}>
                None yet. Add one below to turn on two-factor authentication.
              </Typography>
            ) : (
              <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.factorList}>
                {factors.map((f) => (
                  <ListItem disablePadding sx={{ display: "list-item" }} key={f.id} className={styles.factor}>
                    <Box className={styles.factorMain}>
                      <Box component="span" className={styles.factorName}>
                        {f.friendly_name || "Authenticator"}
                        <Box component="span"
                          className={`${styles.pill}${f.status !== "verified" ? ` ${styles.pillPending}` : ""}`}
                        >
                          {f.status === "verified" ? "Active" : f.status}
                        </Box>
                      </Box>
                      <Box className={styles.actions}>
                        <Button type="button" className={styles.remove} onClick={() => remove(f.id)}>
                          Remove
                        </Button>
                      </Box>
                    </Box>
                  </ListItem>
                ))}
              </List>
            )}
          </Box>

          {!enrolling ? (
            <Box className={styles.section}>
              <Typography component="p" variant="inherit" className={styles.sectionTitle}>Add an authenticator</Typography>
              <FormLabel className={styles.label} htmlFor="factor-name">
                Name (optional)
              </FormLabel>
              <AppInput
                id="factor-name"
                type="text"
                className={styles.input}
                placeholder="e.g. Phone, 1Password"
                value={friendlyName}
                onChange={(e) => setFriendlyName(e.target.value)}
              />
              <Box className={styles.row}>
                <Button type="button" className={styles.primary} onClick={startEnroll} disabled={busy}>
                  {busy ? "Starting…" : "Add authenticator"}
                </Button>
              </Box>
            </Box>
          ) : (
            <Box className={styles.section}>
              <Typography component="p" variant="inherit" className={styles.sectionTitle}>Scan and verify</Typography>
              <Typography component="p" variant="inherit" className={styles.help}>Scan this QR code in your authenticator app.</Typography>
              <Box className={styles.qrFrame}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={styles.qr} src={enrolling.qrCode} alt="TOTP QR code" />
              </Box>
              <Typography component="p" variant="inherit" className={styles.help}>
                Or enter this key manually: <Box component="span" className={styles.secret}>{enrolling.secret}</Box>
              </Typography>
              <FormLabel className={styles.label} htmlFor="activate-code">
                Enter the 6-digit code
              </FormLabel>
              <AppInput
                id="activate-code"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                className={styles.input}
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <Box className={styles.row}>
                <Button type="button" className={styles.primary} onClick={activate} disabled={busy}>
                  {busy ? "Activating…" : "Activate"}
                </Button>
                <Button type="button" className={styles.secondary} onClick={cancelEnroll} disabled={busy}>
                  Cancel
                </Button>
              </Box>
            </Box>
          )}

          {verifiedCount > 0 && verifiedCount < 2 && (
            <Typography component="p" variant="inherit" className={styles.tip}>
              Add a second authenticator as a backup. If you lose your only device,
              you would have to remove the factor from the Supabase dashboard to get
              back in.
            </Typography>
          )}
        </Box>
      </Box>
    </>
  );
}
