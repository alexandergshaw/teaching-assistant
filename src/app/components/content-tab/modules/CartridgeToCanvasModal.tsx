"use client";

// The "Upload to Canvas" modal (docs/modules-cartridge-import-upload-
// acceptance-criteria.md AC15/AC16/AC18/AC19/AC20). Rendered from
// ModulesViewSecondaryModals.tsx, NEVER from ModulesHeaderBar / the sticky
// header (AC6/AC15) - see DownloadSelectionSection.tsx's and
// GeneratedPreviewModal.tsx's own header comments for exactly why: the
// sticky header is `position: sticky` with a `backdrop-filter`, which makes
// it BOTH a stacking context AND the containing block for `position: fixed`
// descendants, so a modal painted from inside it sizes to the header's own
// box instead of the viewport. ModalShell's backdrop is `position: fixed`,
// so this component must render at ModulesView's root (via
// ModulesViewSecondaryModals) and nowhere inside `styles.ccStickyHeader`.
//
// ALL STATE LIVES IN THE HOOK, NOT HERE (`cartridge` is
// `useCartridgeToCanvas`'s full return value, owned and instantiated by
// ModulesView.tsx per this feature's own file assignment). This component is
// deliberately pure presentation - every field it reads and every setter it
// calls belongs to `UseCartridgeToCanvasReturn`. One grouped prop rather than
// the ~20 flat props GeneratedPreviewModal.tsx takes for its own hook-backed
// state: that flat-prop shape is exactly what
// generatedPreviewModal.wiring.test.ts exists to police (a prop declared and
// then silently dropped at the render site), which is a cost worth paying
// there because that modal's props come from FIVE different call sites
// spread across ModulesView.tsx. This modal has exactly one call site
// (ModulesViewSecondaryModals.tsx) and one owner (the hook instance itself),
// so grouping the whole return value into one `cartridge` prop cannot drift
// the same way - there is nothing to bind field-by-field that the hook
// itself doesn't already guarantee.
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import { Button, Checkbox, FormControlLabel, MenuItem, TextField } from "@mui/material";
import { useRef, type RefObject } from "react";
import styles from "../../../page.module.css";
import { ModalShell } from "../../ui/ModalShell";
import type { CartridgeUploadSource, UseCartridgeToCanvasReturn } from "./useCartridgeToCanvas";
import { AppInput } from "@/app/components/ui/AppFormField";

// AC14's plain-language phase labels - the exact wording the AC specifies in
// parentheses next to each phase name.
const PHASE_LABEL: Record<string, string> = {
  idle: "",
  preparing: "Reading the cartridge file…",
  creating: "Asking Canvas to start the import…",
  uploading: "Uploading the cartridge to Canvas…",
  processing: "Canvas is unpacking the cartridge…",
  selecting: "Choose what to import…",
  done: "Done.",
  failed: "The import failed.",
};

export interface CartridgeToCanvasModalProps {
  cartridge: UseCartridgeToCanvasReturn;
  courseName?: string;
  onClose: () => void;
  /** The "Upload to Canvas" button that opened this modal - forwarded to
   * ModalShell for focus restoration. */
  restoreFocusRef?: RefObject<HTMLElement | null>;
  fallbackFocusRefs?: readonly RefObject<HTMLElement | null>[];
}

export function CartridgeToCanvasModal({ cartridge, courseName, onClose, restoreFocusRef, fallbackFocusRefs }: CartridgeToCanvasModalProps) {
  const deviceFileInputRef = useRef<HTMLInputElement | null>(null);
  const busy = cartridge.phase !== "idle" && cartridge.phase !== "done" && cartridge.phase !== "failed";
  const statusText = cartridge.timedOut
    ? "Canvas is still working on this import. It will finish on its own - you can close this window; the import continues in the background."
    : PHASE_LABEL[cartridge.phase];

  return (
    <ModalShell
      label="Upload a cartridge to Canvas"
      onDismiss={onClose}
      restoreFocusRef={restoreFocusRef}
      fallbackFocusRefs={fallbackFocusRefs}
      contentStyle={{ width: "min(560px, 94vw)", maxWidth: "none" }}
    >
      <Box className={styles.previewHeader}>
        <Typography component="h3" variant="h6">Upload a cartridge to Canvas</Typography>
        <Button type="button" className={styles.previewCloseButton} onClick={onClose}>
          Close
        </Button>
      </Box>

      <Box style={{ display: "grid", gap: "var(--space-3)", maxHeight: "72vh", overflowY: "auto", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
        <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>
          Starts a Canvas content migration in {courseName || "the live course"} and imports the cartridge into it -
          this is separate from importing a cartridge into this app (see the &quot;Import cartridge&quot; button).
        </Typography>

        {/* AC4/AC20: rendered unconditionally - null on the live source, so
            there is nothing to show there. */}
        {cartridge.exportNote && <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>{cartridge.exportNote}</Typography>}

        <Box className={styles.field}>
          <FormLabel htmlFor="cartridge-upload-source">Cartridge source</FormLabel>
          <TextField
            id="cartridge-upload-source"
            select
            size="small"
            fullWidth
            value={cartridge.source}
            onChange={(e) => cartridge.setSource(e.target.value as CartridgeUploadSource)}
            disabled={busy}
          >
            <MenuItem value="device">A file from your device</MenuItem>
            <MenuItem value="export" disabled={!cartridge.exportSourceAvailable}>
              This course&apos;s stored export{cartridge.exportFileName ? ` (${cartridge.exportFileName})` : ""}
            </MenuItem>
          </TextField>
          {/* AC16: say why the export option is unavailable rather than hiding it. */}
          {!cartridge.exportSourceAvailable && cartridge.exportSourceUnavailableReason && (
            <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>{cartridge.exportSourceUnavailableReason}</Typography>
          )}
        </Box>

        {cartridge.source === "device" && (
          <Box className={styles.field}>
            <FormLabel>Cartridge file (.imscc or .zip)</FormLabel>
            <AppInput
              ref={deviceFileInputRef}
              type="file"
              aria-label="Cartridge file (.imscc or .zip)"
              accept=".imscc,.zip,application/zip"
              disabled={busy}
              onChange={(e) => {
                const picked = e.target.files?.[0] ?? null;
                cartridge.setDeviceFile(picked);
              }}
            />
            {cartridge.deviceFile && (
              <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>
                {cartridge.deviceFile.name} ({(cartridge.deviceFile.size / (1024 * 1024)).toFixed(1)} MB)
              </Typography>
            )}
          </Box>
        )}

        {cartridge.preflightError && <Typography component="p" variant="inherit" className={styles.error}>{cartridge.preflightError}</Typography>}

        <FormControlLabel
          control={
            <Checkbox size="small" checked={cartridge.selective} onChange={(e) => cartridge.setSelective(e.target.checked)} disabled={busy} />
          }
          label="Choose what to import"
          style={{ margin: 0 }}
        />
        <FormControlLabel
          control={
            <Checkbox
              size="small"
              checked={cartridge.overwriteQuizzes}
              onChange={(e) => cartridge.setOverwriteQuizzes(e.target.checked)}
              disabled={busy}
            />
          }
          label={
            <Box component="span" className={styles.fieldHint} style={{ margin: 0 }}>
              Overwrite existing quizzes with matching identifiers - replaces quiz content already in the live course.
            </Box>
          }
          style={{ alignItems: "flex-start", margin: 0 }}
        />

        {cartridge.phase === "selecting" ? (
          <Box className={styles.field}>
            <FormLabel>Content types to import</FormLabel>
            <Box style={{ display: "grid", gap: "var(--space-2)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
              {cartridge.copyTypes.map((t) => (
                <FormControlLabel
                  key={t.key}
                  control={<Checkbox size="small" checked={cartridge.chosenTypes.has(t.key)} onChange={() => cartridge.toggleType(t.key)} />}
                  label={t.label}
                  style={{ margin: 0, width: "140px" }}
                />
              ))}
            </Box>
            <Button
              variant="contained"
              size="small"
              style={{ justifySelf: "start", marginTop: "var(--space-2)" }}
              onClick={cartridge.submitSelectedTypes}
              disabled={cartridge.chosenTypes.size === 0}
            >
              Submit selection
            </Button>
          </Box>
        ) : (
          <Box style={{ display: "grid", gap: "var(--space-3)", alignItems: "center", paddingTop: "var(--space-2)", borderTop: "1px solid var(--card-border)", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 144px), max-content))", justifyContent: "start" }}>
            <Button variant="contained" size="small" onClick={cartridge.start} disabled={!cartridge.canStart || busy}>
              {busy ? "Working…" : "Upload to Canvas"}
            </Button>
            {statusText && <Box component="span" className={styles.fieldHint} style={{ margin: 0 }}>{statusText}</Box>}
          </Box>
        )}

        {cartridge.error && <Typography component="p" variant="inherit" className={styles.error}>{cartridge.error}</Typography>}
        {cartridge.phase === "done" && <Typography component="p" variant="inherit" style={{ fontSize: "var(--font-size-md)", color: "var(--success-ink)", margin: 0 }}>Uploaded successfully.</Typography>}
      </Box>
    </ModalShell>
  );
}
