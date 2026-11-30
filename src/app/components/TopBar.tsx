"use client";

import Box from "@mui/material/Box";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { useEffect, useRef, useState } from "react";
import NextLink from "next/link";
import MuiLink from "@mui/material/Link";
import { guardRecordingRouteNavigation } from "@/lib/recording-route-guard";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import TextField from "@mui/material/TextField";
import ProviderToggle from "./ProviderToggle";
import InstitutionSwitcher from "./InstitutionSwitcher";
import InSessionBanner, { type InSessionBannerProps } from "./InSessionBanner";
import { useAccessibility } from "./AccessibilityProvider";
import { useSupabase } from "@/context/SupabaseProvider";
import {
  useInstitutions,
  writeInstitutions,
  useInstitutionSelection,
  validateNewInstitutionAcronym,
} from "@/lib/institutions";
import { confirmAndRemoveInstitution } from "@/lib/institution-removal";
import { useThemePreference } from "@/hooks/useThemePreference";
import { checkInstitutionsAction, getInstitutionDeletionImpactAction } from "../actions";
import { isOwnerDecision, type AccessDecision } from "@/lib/access";
import styles from "./TopBar.module.css";

type InstitutionStatus = { canvasConfigured: boolean; llmConfigured: boolean };

// Always allows the removal through - the default when a page renders TopBar
// without wiring page.tsx's Knowledge-tab guard (every route except the main
// tabbed page.tsx: /knowledge, /account/*). Those routes never mount
// KnowledgeTab.tsx, so there is no unsaved edit there to protect.
const ALWAYS_ALLOW = () => true;

/**
 * DISCOVERABILITY ONLY - this is NOT the access control. It decides whether
 * the owner-only "Accounts" entry (-> /account/people) is DRAWN in the
 * Settings menu, so an owner can actually find that page; it is what AC C4
 * calls "the nav entry renders from it". The boundary that keeps a
 * non-owner OUT of /account/people is requireAppOwner() on the server
 * (src/lib/supabase/auth.ts), enforced independently of whatever this
 * function returns. A future reader must not "simplify" that server guard
 * away on the theory that hiding this link is the real protection - it
 * never was, and a non-owner who navigates to /account/people directly (or
 * calls its server actions directly) is refused there regardless of this
 * function's answer.
 *
 * Pure and exported so it is testable without rendering anything - see
 * TopBar's own test file. Delegates to isOwnerDecision (src/lib/access.ts)
 * rather than comparing against "owner" directly, so this can never quietly
 * drift from the one place that rule is allowed to live. `null`/`undefined`
 * (a context value that has not resolved, or a consumer outside the
 * provider entirely) answers `false`, never `true` - matching the
 * fail-closed contract of the server-side resolution that feeds this value
 * (see src/app/layout.tsx's resolveViewerAccessDecision).
 */
export function shouldShowOwnerNavEntry(decision: AccessDecision | null | undefined): boolean {
  return decision != null && isOwnerDecision(decision);
}

function InstitutionsSection({
  open,
  guardKbUnsavedEdits,
}: {
  open: boolean;
  guardKbUnsavedEdits: (code: string) => boolean;
}) {
  const institutions = useInstitutions();
  const [newAcronym, setNewAcronym] = useState("");
  const [statuses, setStatuses] = useState<Record<string, InstitutionStatus>>({});
  const [removingCode, setRemovingCode] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  // Check env configuration when the menu is open (await-first: no sync setState).
  useEffect(() => {
    if (!open || institutions.length === 0) return;
    let cancelled = false;
    (async () => {
      const result = await checkInstitutionsAction(institutions);
      if (cancelled || "error" in result) return;
      const map: Record<string, InstitutionStatus> = {};
      for (const s of result.statuses) {
        map[s.acronym] = { canvasConfigured: s.canvasConfigured, llmConfigured: s.llmConfigured };
      }
      setStatuses(map);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, institutions]);

  const addInstitution = () => {
    const result = validateNewInstitutionAcronym(newAcronym, institutions);
    if (!result.ok) {
      setNewAcronym("");
      return;
    }
    writeInstitutions([...institutions, result.code]);
    setNewAcronym("");
  };

  // Remove an institution (AC1-AC6 of the "delete institutions" feature).
  // Goes through the same confirmAndRemoveInstitution flow KnowledgeTab.tsx's
  // own picker uses (AC4) - it states the real page/tile counts before
  // anything happens (AC1/AC2) and never deletes a database row (AC3). The
  // Knowledge-tab guard is page.tsx's, since TopBar has no view of that
  // tab's own unsaved-edit state (AC6).
  const removeInstitution = async (code: string) => {
    setRemoveError(null);
    setRemovingCode(code);
    const result = await confirmAndRemoveInstitution(code, institutions, {
      fetchImpact: getInstitutionDeletionImpactAction,
      guardUnsavedEdits: () => guardKbUnsavedEdits(code),
    });
    setRemovingCode(null);
    if (!result.removed && result.reason === "error") {
      setRemoveError(result.message);
    }
  };

  return (
    <Box className={styles.menuSection}>
      <Box component="span" className={styles.menuLabel}>Institutions</Box>
      <Box className={styles.instAddRow}>
        <TextField
          size="small"
          placeholder="Add acronym (e.g. MCC)"
          value={newAcronym}
          onChange={(e) => setNewAcronym(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addInstitution();
            }
          }}
          sx={{
            flex: 1,
            "& .MuiInputBase-root": {
              height: "var(--control-height-md)",
              borderRadius: "var(--radius-sm)",
              fontSize: "var(--font-size-md)",
            },
          }}
        />
        <Button
          variant="outlined"
          size="small"
          onClick={addInstitution}
          disabled={!newAcronym.trim()}
          sx={{
            height: "var(--control-height-md)",
            padding: "0 var(--space-3)",
            borderRadius: "var(--radius-sm)",
            fontSize: "var(--font-size-md)",
            fontWeight: 600,
            textTransform: "none",
          }}
        >
          Add
        </Button>
      </Box>
      {removeError && <Box component="span" className={styles.menuError}>{removeError}</Box>}
      {institutions.length === 0 ? (
        <Box component="span" className={styles.menuHint}>
          None yet. Add a school acronym to use the Live Feed and Communications tabs.
        </Box>
      ) : (
        <List component="ul" disablePadding sx={{ listStyle: "revert" }} className={styles.instList}>
          {institutions.map((code) => {
            const st = statuses[code];
            return (
              <ListItem disablePadding sx={{ display: "list-item" }} key={code} className={styles.instItem}>
                <Box component="span" className={styles.instCode}>{code}</Box>
                <Box component="span"
                  className={styles.instStatus}
                  title={
                    st
                      ? `Canvas ${st.canvasConfigured ? "configured" : "missing env"} · Grader ${st.llmConfigured ? "school" : "global"}`
                      : ""
                  }
                >
                  {st ? (st.canvasConfigured ? "Ready" : "Set env") : "…"}
                </Box>
                <IconButton
                  size="small"
                  aria-label={`Remove ${code}`}
                  title="Remove"
                  disabled={removingCode === code}
                  onClick={() => void removeInstitution(code)}
                >
                  ×
                </IconButton>
              </ListItem>
            );
          })}
        </List>
      )}
    </Box>
  );
}

// Universal-access glyph (head + arms-out body), tinted by severity.
function AccessIcon({ color }: { color: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" style={{ fill: color }} aria-hidden="true" focusable="false">
      <circle cx="12" cy="4.2" r="2.1" />
      <path d="M21 8.6a1 1 0 0 1-.72 1.18l-4.28 1.07V21a1 1 0 1 1-2 0v-5h-2v5a1 1 0 1 1-2 0V10.85L3.72 9.78A1 1 0 1 1 4.28 7.86l5.06 1.27c.43.1.88.16 1.32.16h2.68c.44 0 .89-.06 1.32-.16l5.06-1.27A1 1 0 0 1 21 8.6Z" />
    </svg>
  );
}

// Persistent accessibility status: shows the current course's error/warning
// tally on every tab and opens the Accessibility Center on click. Hidden until a
// course is selected.
function AccessibilityPill() {
  const a11y = useAccessibility();
  if (!a11y.hasCourse) return null;
  const issues = a11y.errorCount + a11y.warningCount;
  const scanning = a11y.status === "scanning";
  const color = a11y.errorCount > 0 ? "var(--danger)" : a11y.warningCount > 0 ? "var(--warning)" : "var(--success)";
  // Text needs 4.5:1, not the graphical object's 3:1 that `color` above (the
  // icon fill) is tuned for. --danger already clears 4.5:1 as text (it's
  // symmetric with --danger-fill's 4.83:1 white-on-danger measurement), but
  // --warning and --success measured 3.19:1 and 3.30:1 as text on this white
  // pill - use their -ink counterparts instead (accessibility pass
  // 2026-09-01).
  const textColor = a11y.errorCount > 0 ? "var(--danger)" : a11y.warningCount > 0 ? "var(--warning-ink)" : "var(--success-ink)";
  const label = scanning && issues === 0 ? "Scanning accessibility" : `${issues} accessibility issue${issues === 1 ? "" : "s"}`;
  return (
    <Button
      onClick={() => a11y.setCenterOpen(true)}
      title={label}
      aria-label={label}
      variant="outlined"
      size="small"
      sx={{
        display: "inline-grid", gridAutoFlow: "column", alignContent: "center",
        alignItems: "center",
        // AM11: icon-to-label gap is pinned to var(--space-2) everywhere.
        gap: "var(--space-2)",
        height: "var(--control-height-md)",
        padding: "0 var(--space-3)",
        borderRadius: "var(--radius-sm)",
        border: "1px solid var(--field-border)",
        background: "var(--field-background)",
        color: "var(--text-secondary)",
        fontSize: "var(--font-size-md)",
        fontWeight: 600,
        textTransform: "none",
        "&:hover": {
          backgroundColor: "var(--surface-subtle)",
        },
      }}
    >
      <AccessIcon color={color} />
      {scanning && issues === 0 ? (
        <Box component="span" style={{ color: "var(--text-secondary)" }}>…</Box>
      ) : issues > 0 ? (
        <Box component="span" style={{ color: textColor }}>{issues}</Box>
      ) : (
        <Box component="span" style={{ color: "var(--success-ink)" }}>OK</Box>
      )}
    </Button>
  );
}

function LogoMark() {
  return (
    <Box component="span" className={styles.mark} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path
          d="M12 3 1.5 8 12 13l8.5-4.05V14"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M6 10.5V15c0 1.1 2.7 2.5 6 2.5s6-1.4 6-2.5v-4.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </Box>
  );
}

function GearIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function AppearanceSection() {
  const { preference, setPreference } = useThemePreference();

  return (
    <Box className={styles.menuSection}>
      <Box component="span" className={styles.menuLabel}>Appearance</Box>
      <Box className={styles.themeRow}>
        <Button
          type="button"
          className={`${styles.themeOption} ${preference === "light" ? styles.themeOptionActive : ""}`}
          onClick={() => setPreference("light")}
          aria-pressed={preference === "light"}
        >
          Light
        </Button>
        <Button
          type="button"
          className={`${styles.themeOption} ${preference === "dark" ? styles.themeOptionActive : ""}`}
          onClick={() => setPreference("dark")}
          aria-pressed={preference === "dark"}
        >
          Dark
        </Button>
        <Button
          type="button"
          className={`${styles.themeOption} ${preference === "system" ? styles.themeOptionActive : ""}`}
          onClick={() => setPreference("system")}
          aria-pressed={preference === "system"}
        >
          System
        </Button>
      </Box>
    </Box>
  );
}

function SettingsMenu({ guardKbUnsavedEdits }: { guardKbUnsavedEdits: (code: string) => boolean }) {
  const { accessDecision } = useSupabase();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click or Escape while the menu is open. The effect only
  // wires/unwires listeners; state is updated from their callbacks, not the body.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <Box className={styles.settings} ref={ref}>
      <Button
        variant="outlined"
        size="small"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        // className restores this Button's link to .settingsButton (it was
        // dead - never referenced - before this pass). Which of sx/className
        // wins is actually decided by emotion's injection order, not by
        // specificity (both are single-class selectors) - this repo has no
        // StyledEngineProvider injectFirst, so sx currently wins, but that is
        // an order dependency, not a guarantee. To remove the dependency,
        // .settingsButton in TopBar.module.css was trimmed to only the
        // properties sx does not itself express (cursor, font: inherit, the
        // transition, and the child svg rule below sx's own specificity) so
        // the two sources no longer disagree on any single-authored
        // property regardless of which one the browser applies first.
        className={styles.settingsButton}
        sx={{
          display: "inline-grid", gridAutoFlow: "column", alignContent: "center",
          alignItems: "center",
          gap: "var(--space-2)",
          height: "var(--control-height-md)",
          padding: "0 var(--space-3)",
          borderRadius: "var(--radius-sm)",
          border: "1px solid var(--field-border)",
          background: "var(--field-background)",
          color: "var(--text-secondary)",
          fontSize: "var(--font-size-md)",
          fontWeight: 600,
          textTransform: "none",
          "&:hover, &[aria-expanded='true']": {
            borderColor: "var(--accent)",
            color: "var(--text-primary)",
            background: "var(--field-background)",
          },
        }}
      >
        <GearIcon />
        Settings
      </Button>
      {open && (
        <Box className={styles.menu} role="menu">
          <Box className={styles.menuSection}>
            <Box component="span" className={styles.menuLabel}>LLM provider</Box>
            <ProviderToggle />
          </Box>
          <AppearanceSection />
          <InstitutionsSection open={open} guardKbUnsavedEdits={guardKbUnsavedEdits} />
          <MuiLink component={NextLink} underline="none" href="/knowledge" onNavigate={(event) => guardRecordingRouteNavigation("/knowledge", event)}
            className={styles.menuItem}
            role="menuitem"
            onClick={() => setOpen(false)}
          >
            Knowledge review
          </MuiLink>
          <MuiLink component={NextLink} underline="none" href="/account/integrations" onNavigate={(event) => guardRecordingRouteNavigation("/account/integrations", event)}
            className={styles.menuItem}
            role="menuitem"
            onClick={() => setOpen(false)}
          >
            Integrations
          </MuiLink>
          <MuiLink component={NextLink} underline="none" href="/account/security" onNavigate={(event) => guardRecordingRouteNavigation("/account/security", event)}
            className={styles.menuItem}
            role="menuitem"
            onClick={() => setOpen(false)}
          >
            Security
          </MuiLink>
          <MuiLink component={NextLink} underline="none" href="/account/voice-style" onNavigate={(event) => guardRecordingRouteNavigation("/account/voice-style", event)}
            className={styles.menuItem}
            role="menuitem"
            onClick={() => setOpen(false)}
          >
            Voice & Style
          </MuiLink>
          <MuiLink component={NextLink} underline="none" href="/account/diagnostics" onNavigate={(event) => guardRecordingRouteNavigation("/account/diagnostics", event)}
            className={styles.menuItem}
            role="menuitem"
            onClick={() => setOpen(false)}
          >
            Diagnostics
          </MuiLink>
          {shouldShowOwnerNavEntry(accessDecision) && (
            <MuiLink component={NextLink} underline="none" href="/account/people" onNavigate={(event) => guardRecordingRouteNavigation("/account/people", event)}
              className={styles.menuItem}
              role="menuitem"
              onClick={() => setOpen(false)}
            >
              Accounts
            </MuiLink>
          )}
        </Box>
      )}
    </Box>
  );
}

export interface TopBarProps {
  /**
   * Called before removing an institution whose acronym matches the one
   * currently open in the Knowledge tab (AC5/AC6 of the "delete
   * institutions" feature) - lets page.tsx apply its own confirmDiscard()
   * guard for that tab's unsaved page edits, since TopBar has no view of
   * that state itself. Omitted (or on every route besides the main tabbed
   * page.tsx, which does not mount KnowledgeTab.tsx) removal always proceeds.
   */
  guardKbUnsavedEdits?: (code: string) => boolean;
  /**
   * Forwarded straight to InSessionBanner - see that component's own prop
   * doc for why only page.tsx passes this and every other TopBar-mounting
   * route leaves it out.
   */
  onSelectCourse?: InSessionBannerProps["onSelectCourse"];
}

export default function TopBar({ guardKbUnsavedEdits = ALWAYS_ALLOW, onSelectCourse }: TopBarProps = {}) {
  const { supabase, user } = useSupabase();
  const { institutions } = useInstitutionSelection();
  const headerRef = useRef<HTMLElement>(null);

  // Sticky siblings consume the actual height after responsive controls wrap.
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const root = document.documentElement;
    const previous = root.style.getPropertyValue("--topbar-height");
    let published = "";
    const sync = () => {
      const next = `${header.getBoundingClientRect().height}px`;
      if (next === published) return;
      published = next;
      root.style.setProperty("--topbar-height", next);
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(header);
    return () => {
      observer.disconnect();
      if (root.style.getPropertyValue("--topbar-height") === published) {
        if (previous) root.style.setProperty("--topbar-height", previous);
        else root.style.removeProperty("--topbar-height");
      }
    };
  }, []);

  // A FULL DOCUMENT LOAD, not router.refresh()/router.push(). Those are both
  // client-side Next navigations, which never tear down the JS module
  // registry - so every module-scope cache that setCacheOwner cannot reach
  // (any future one someone forgets to register with
  // run-form-options-cache.ts's registerOwnerScopedCache) would still be
  // sitting in memory for whoever signs in next in this tab. A full load is
  // the only thing that guarantees a completely clean slate regardless of
  // registration. The registrations themselves still matter for the SIGN-IN
  // direction, where there is no reload to fall back on.
  const handleSignOut = async () => {
    await supabase.auth.signOut();
    window.location.assign("/login");
  };

  return (
    <>
      <Box component="header" ref={headerRef} className={styles.bar}>
        <MuiLink component={NextLink} underline="none" href="/" onNavigate={(event) => guardRecordingRouteNavigation("/", event)} className={styles.brand}>
          <LogoMark />
          <Box component="span" className={styles.name}>Teaching Assistant</Box>
        </MuiLink>
        <Box component="nav" className={styles.actions}>
          {institutions.length > 0 && <InstitutionSwitcher metric="both" />}
          <AccessibilityPill />
          <SettingsMenu guardKbUnsavedEdits={guardKbUnsavedEdits} />
          {user && (
            <Button
              variant="outlined"
              size="small"
              onClick={handleSignOut}
              // Restores this Button's link to .signout (dead before this
              // pass) - see the Settings Button's own comment above for why
              // .signout was trimmed to only what sx does not itself
              // express, so the two sources never disagree.
              className={styles.signout}
              sx={{
                height: "var(--control-height-md)",
                padding: "0 var(--space-3)",
                borderRadius: "var(--radius-sm)",
                border: "1px solid var(--field-border)",
                background: "var(--field-background)",
                color: "var(--text-secondary)",
                fontSize: "var(--font-size-md)",
                fontWeight: 600,
                textTransform: "none",
                "&:hover": {
                  borderColor: "var(--accent)",
                  color: "var(--text-primary)",
                  background: "var(--field-background)",
                },
              }}
            >
              Sign out
            </Button>
          )}
        </Box>
      </Box>
      {/* Directly below the header on every route that renders TopBar, so it
          reads as part of the app's chrome rather than a per-page feature.
          Renders nothing of its own when there is nothing to say - see
          InSessionBanner's own doc comment. */}
      <InSessionBanner onSelectCourse={onSelectCourse} />
    </>
  );
}
